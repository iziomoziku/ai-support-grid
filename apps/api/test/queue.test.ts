import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { QueueEvents, Worker, type Job } from "bullmq";
import { requireEnv } from "../src/config.ts";
import type { GenerateDraft } from "../src/process-ticket.ts";
import type { TicketJobData } from "../src/queue.ts";
import type { CustomerRequest, TicketService } from "../src/types.ts";
import { createTestDatabase } from "./setup-db.ts";
import { captureLogs } from "../src/log-capture.ts";

// Runs the whole queue lifecycle against real Redis and Postgres:
// API → SubmitTicket → BullMQ → worker → Postgres.
// Uses its own database and a queue name unique to this run, so it never
// touches development data or jobs.
await createTestDatabase(`${requireEnv("DB_NAME")}_queue_test`);

const { db } = await import("../src/db.ts");
const { Ticket } = await import("../src/ticket-use-case.ts");
const { Draft } = await import("../src/draft-use-case.ts");
const { SubmitTicket } = await import("../src/submit-ticket-use-case.ts");
const { TicketQueries } = await import("../src/ticket-queries.ts");
const { createApp } = await import("../src/app.ts");
const { createQueue } = await import("../src/queue.ts");
const { createRedisClient } = await import("../src/redis.ts");
const { createFailureHandler, createTicketProcessor } = await import(
  "../src/process-ticket.ts"
);

const REDIS_URL = requireEnv("REDIS_URL");
const QUEUE_NAME = `support-email-test-${process.pid}-${Date.now()}`;
const ATTEMPTS = 3;

const producer = createRedisClient(REDIS_URL, 3);
const workerConnection = createRedisClient(REDIS_URL, null);
const eventsConnection = createRedisClient(REDIS_URL, null);

// Same retry policy shape as production, with tiny delays so tests stay fast
const queue = createQueue(producer, QUEUE_NAME, {
  attempts: ATTEMPTS,
  backoff: { type: "exponential", delay: 10 },
});
const queueEvents = new QueueEvents(QUEUE_NAME, { connection: eventsConnection });

const ticket = new Ticket(db);
const draft = new Draft(db);

// Each test decides how the "AI" step and the draft_ready update behave
let generateDraft: GenerateDraft;
let generateCalls = 0;
let failDraftReadyUpdates = 0;

const generated = (
  draft = "Your refund is on its way.",
  missingInformation: string[] = [],
  sources: string[] = [],
) => ({
  draft,
  missingInformation,
  sources,
});

const workerTicket: TicketService = {
  saveTicket: ticket.saveTicket.bind(ticket),
  getTicket: ticket.getTicket.bind(ticket),
  updateTicket: async (status, ticketId, details) => {
    if (status === "draft_ready" && failDraftReadyUpdates > 0) {
      failDraftReadyUpdates--;
      return { result: "failed" };
    }
    return ticket.updateTicket(status, ticketId, details);
  },
  saveTicketEvent: ticket.saveTicketEvent.bind(ticket),
};

const worker = new Worker<TicketJobData>(
  QUEUE_NAME,
  createTicketProcessor({
    ticket: workerTicket,
    draft,
    generateDraft: (record, aiServicePath) => {
      generateCalls++;
      return generateDraft(record, aiServicePath);
    },
    aiServicePath: "http://ai-service.test",
  }),
  { connection: workerConnection, concurrency: 2 },
);
// One entry per failed attempt, resolved once the handler has written to Postgres
const failureHandled = new Map<string, Promise<void>>();
const onFailed = createFailureHandler(ticket);
worker.on("failed", (job, error) => {
  if (job) {
    failureHandled.set(`${job.id}:${job.attemptsMade}`, onFailed(job, error));
  }
});

let server: Server;
let baseUrl: string;

before(async () => {
  await Promise.all([worker.waitUntilReady(), queueEvents.waitUntilReady()]);
  server = createApp({
    ticket,
    draft,
    submit: new SubmitTicket(ticket, queue),
    queries: new TicketQueries(db),
  }).listen(0);
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.closeAllConnections();
  server.close();
  await worker.close();
  await queueEvents.close();
  await queue.obliterate({ force: true });
  await queue.close();
  await Promise.allSettled([
    producer.quit(),
    workerConnection.quit(),
    eventsConnection.quit(),
    db.close(),
  ]);
});

beforeEach(async () => {
  generateDraft = async () => generated();
  generateCalls = 0;
  failDraftReadyUpdates = 0;
  await db.save("truncate ticket_events, drafts, tickets, users cascade", []);
});

let messageCounter = 0;
const newRequest = (): CustomerRequest => ({
  email: "customer@example.com",
  subject: "Refund",
  message: "Please refund order 1234",
  provider_message_id: `queue-msg-${++messageCounter}`,
});

const postTicket = async () => {
  const res = await fetch(`${baseUrl}/tickets`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(newRequest()),
  });
  return { status: res.status, body: await res.json() };
};

// Waits for the job to finish (either way), then for its failure handler.
// QueueEvents can report the failure before the worker's own "failed" handler runs.
const settle = async (job: Job | undefined) => {
  assert.ok(job, "job should exist");
  await job.waitUntilFinished(queueEvents, 10_000).catch(() => {});
  const done = (await queue.getJob(job.id ?? ""))!;
  if ((await done.getState()) === "failed") {
    const key = `${done.id}:${done.attemptsMade}`;
    const deadline = Date.now() + 5_000;
    while (!failureHandled.has(key) && Date.now() < deadline) {
      await sleep(10);
    }
    await failureHandled.get(key);
  }
  return done;
};

const ticketStatus = async (ticketId: string) =>
  (await db.get("select status from tickets where ticket_id = $1", [ticketId])).rows[0]?.status;

const draftsFor = async (ticketId: string) =>
  (await db.get("select draft, job_id from drafts where ticket_id = $1", [ticketId])).rows;

const transitions = async (ticketId: string) =>
  (
    await db.get(
      "select from_status, to_status, details from ticket_events where ticket_id = $1 order by created_at",
      [ticketId],
    )
  ).rows;

describe("queue lifecycle", () => {
  it("enqueues a valid ticket and returns before the worker finishes", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    generateDraft = async () => {
      await gate;
      return generated("Your refund is on its way.", ["order 1234 delivery date"], ["refund-policy#1"]);
    };

    const { status, body } = await postTicket();

    assert.equal(status, 201);
    const { ticketId } = body;
    const job = await queue.getJob(ticketId);
    assert.deepEqual(job?.data, { ticketId });
    // The API has answered while the draft is still being generated
    assert.notEqual(await ticketStatus(ticketId), "draft_ready");

    release();
    const done = await settle(job);

    assert.equal(await done.getState(), "completed");
    assert.equal(await ticketStatus(ticketId), "draft_ready");
    assert.deepEqual(await draftsFor(ticketId), [
      { draft: "Your refund is on its way.", job_id: ticketId },
    ]);
    const { rows } = await db.get(
      "select missing_information, sources from drafts where ticket_id = $1",
      [ticketId],
    );
    assert.deepEqual(rows, [
      { missing_information: ["order 1234 delivery date"], sources: ["refund-policy#1"] },
    ]);
    assert.deepEqual(
      (await transitions(ticketId)).map((e) => `${e.from_status}->${e.to_status}`),
      ["received->queued", "queued->processing", "processing->draft_ready"],
    );
  });

  it("retries with backoff when the AI step is unavailable, then succeeds", async () => {
    let calls = 0;
    generateDraft = async () => {
      calls++;
      if (calls < 3) throw new Error("AI service unavailable");
      return generated();
    };

    const { body } = await postTicket();
    const done = await settle(await queue.getJob(body.ticketId));

    assert.equal(await done.getState(), "completed");
    assert.equal(done.attemptsMade, 3);
    assert.equal(await ticketStatus(body.ticketId), "draft_ready");
    assert.equal((await draftsFor(body.ticketId)).length, 1);
    // Failed attempts in between do not mark the ticket failed; each one
    // adds a retry event, which has no status change
    assert.deepEqual(
      (await transitions(body.ticketId)).map((e) => e.to_status),
      ["queued", "processing", null, null, "draft_ready"],
    );
    // Both failed attempts are recorded, in order, with their error
    const retries = (await transitions(body.ticketId)).filter((e) => e.to_status === null);
    assert.deepEqual(
      retries.map((e) => e.details),
      [1, 2].map((attempt) => ({
        attempt,
        errorName: "Error",
        errorMessage: "AI service unavailable",
      })),
    );
  });

  it("marks the ticket failed with the error after the last attempt", async () => {
    generateDraft = async () => {
      throw new Error("AI service unavailable");
    };

    const { body } = await postTicket();
    const done = await settle(await queue.getJob(body.ticketId));

    assert.equal(await done.getState(), "failed");
    assert.equal(done.attemptsMade, ATTEMPTS);
    assert.equal(done.failedReason, "AI service unavailable");
    assert.equal(await ticketStatus(body.ticketId), "failed");
    assert.deepEqual(await draftsFor(body.ticketId), []);
    const last = (await transitions(body.ticketId)).at(-1);
    assert.deepEqual(last, {
      from_status: "processing",
      to_status: "failed",
      details: { attempt: ATTEMPTS, errorName: "Error", errorMessage: "AI service unavailable" },
    });
  });

  it("does not retry a job whose ticket does not exist", async () => {
    const missing = "00000000-0000-4000-8000-000000000000";
    const done = await settle(await queue.add("missing", { ticketId: missing }, { jobId: missing }));

    assert.equal(await done.getState(), "failed");
    assert.equal(done.attemptsMade, 1);
    assert.match(done.failedReason, /Ticket not found/);
  });

  it("does not retry a job whose ticket is not queued or processing, and marks it failed", async () => {
    const saved = await ticket.saveTicket(newRequest());
    const ticketId = saved.data!.ticketId;

    const done = await settle(await queue.add("received", { ticketId }, { jobId: ticketId }));

    assert.equal(await done.getState(), "failed");
    assert.equal(done.attemptsMade, 1);
    assert.equal(await ticketStatus(ticketId), "failed");
  });

  it("does not create a second draft when a retry finds the draft already saved", async () => {
    // Attempt 1 saves the draft, then cannot mark the ticket draft_ready
    failDraftReadyUpdates = 1;

    const { body } = await postTicket();
    const done = await settle(await queue.getJob(body.ticketId));

    assert.equal(await done.getState(), "completed");
    assert.equal(done.attemptsMade, 2);
    assert.equal(await ticketStatus(body.ticketId), "draft_ready");
    assert.equal((await draftsFor(body.ticketId)).length, 1);
    // Attempt 2 found the saved draft, so the AI service was only called once
    assert.equal(generateCalls, 1);
  });

  it("does not create a second draft when a finished job runs again", async () => {
    const { body } = await postTicket();
    const first = await settle(await queue.getJob(body.ticketId));
    assert.equal(await first.getState(), "completed");

    // Same job id again, e.g. a stalled job picked up a second time
    await first.remove();
    const again = await settle(
      await queue.add("again", { ticketId: body.ticketId }, { jobId: body.ticketId }),
    );
    // A different job for a ticket that is already done
    const other = await settle(
      await queue.add("other", { ticketId: body.ticketId }, { jobId: `${body.ticketId}-again` }),
    );

    assert.equal(await again.getState(), "completed");
    assert.equal(await other.getState(), "completed");
    assert.equal((await draftsFor(body.ticketId)).length, 1);
    assert.equal((await transitions(body.ticketId)).length, 3);
  });

  it("ignores a second job for the same ticket while the first one exists", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    generateDraft = async () => {
      await gate;
      return generated("draft");
    };

    const { body } = await postTicket();
    await queue.add("duplicate", { ticketId: body.ticketId }, { jobId: body.ticketId });
    const counts = await queue.getJobCounts("waiting", "active", "delayed");
    release();
    await settle(await queue.getJob(body.ticketId));

    assert.equal(counts.waiting + counts.active + counts.delayed, 1);
    assert.equal((await draftsFor(body.ticketId)).length, 1);
  });
});

describe("when Redis is unavailable", () => {
  it("returns 500 quickly and puts the ticket back to received with the reason", async (t) => {
    captureLogs(t);
    // Nothing listens on port 1, so every Redis command fails
    const deadRedis = createRedisClient("redis://127.0.0.1:1", 3);
    const deadQueue = createQueue(deadRedis, QUEUE_NAME);
    deadQueue.on("error", () => {});
    const app = createApp({
      ticket,
      draft,
      submit: new SubmitTicket(ticket, deadQueue),
      queries: new TicketQueries(db),
    });
    const deadServer = app.listen(0);
    await once(deadServer, "listening");
    t.after(async () => {
      deadServer.closeAllConnections();
      deadServer.close();
      await deadQueue.close().catch(() => {});
      deadRedis.disconnect();
    });

    const request = newRequest();
    const started = Date.now();
    const res = await fetch(
      `http://127.0.0.1:${(deadServer.address() as AddressInfo).port}/tickets`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(request),
      },
    );
    const elapsed = Date.now() - started;

    assert.equal(res.status, 500);
    assert.ok(elapsed < 5_000, `took ${elapsed}ms`);
    const { rows } = await db.get(
      "select ticket_id, status from tickets where provider_message_id = $1",
      [request.provider_message_id],
    );
    assert.equal(rows[0].status, "received");
    const last = (await transitions(rows[0].ticket_id)).at(-1);
    assert.equal(last.to_status, "received");
    assert.equal(last.details.reason, "enqueue_failed");
  });
});
