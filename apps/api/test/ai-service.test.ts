import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { QueueEvents, UnrecoverableError, Worker } from "bullmq";
import { requireEnv } from "../src/config.ts";
import type { TicketJobData } from "../src/queue.ts";
import type { TicketRecord } from "../src/types.ts";
import { createTestDatabase } from "./setup-db.ts";

// Node.js → Python: starts the real FastAPI service (apps/ai-service) on a free
// port and calls it with the worker's HTTP client, then runs one job through
// BullMQ and the worker against it. Needs `uv`, Redis and Postgres.
// Python runs through tests/fake_app.py, which swaps Gemini for a fixed
// answer, so no key or quota is needed.
await createTestDatabase(`${requireEnv("DB_NAME")}_ai_service_test`);

const { db } = await import("../src/db.ts");
const { Ticket } = await import("../src/ticket-use-case.ts");
const { Draft } = await import("../src/draft-use-case.ts");
const { SubmitTicket } = await import("../src/submit-ticket-use-case.ts");
const { createQueue } = await import("../src/queue.ts");
const { createRedisClient } = await import("../src/redis.ts");
const { createTicketProcessor, GenerateDraft } = await import(
  "../src/process-ticket.ts"
);

const AI_SERVICE_DIR = fileURLToPath(new URL("../../ai-service", import.meta.url));
// Matches apps/ai-service/tests/fake_app.py
const FAKE_DRAFT = "this is a test";
const FAKE_MISSING_INFORMATION = ["international shipping"];
const FAKE_SOURCES = ["refund-policy#0"];

const freePort = async () => {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  probe.close();
  return port;
};

const waitForHealth = async (url: string, timeoutMs: number) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/health`);
      if (res.ok) return;
    } catch {}
    await sleep(100);
  }
  throw new Error(`AI service did not become healthy at ${url}`);
};

const record = {
  ticket_id: "3f1c2a4e-8b7d-4c6e-9a1b-2d3e4f5a6b7c",
  subject: "Refund",
  message: "Please refund order 1234",
} as TicketRecord;

let python: ChildProcess;
let aiUrl: string;

before(async () => {
  const port = await freePort();
  aiUrl = `http://127.0.0.1:${port}`;
  // Own process group, so `uv` and the Python process it starts stop together
  python = spawn(
    "uv",
    ["run", "fastapi", "run", "tests/fake_app.py", "--host", "127.0.0.1", "--port", String(port)],
    { cwd: AI_SERVICE_DIR, detached: true, stdio: "ignore" },
  );
  await waitForHealth(aiUrl, 30_000);
});

after(async () => {
  if (python.pid) process.kill(-python.pid, "SIGTERM");
  await db.close();
});

describe("Node.js to Python AI service", () => {
  it("returns the draft, what the knowledge base did not cover, and the sources", async () => {
    assert.deepEqual(await GenerateDraft(record, aiUrl), {
      draft: FAKE_DRAFT,
      missingInformation: FAKE_MISSING_INFORMATION,
      sources: FAKE_SOURCES,
    });
  });

  it("fails without retrying when Python rejects the ticket id", async () => {
    await assert.rejects(
      GenerateDraft({ ...record, ticket_id: "not-a-uuid" }, aiUrl),
      (error) => error instanceof UnrecoverableError && /\(422\)/.test(error.message),
    );
  });

  it("fails without retrying when Python rejects a blank subject", async () => {
    await assert.rejects(
      GenerateDraft({ ...record, subject: "   " }, aiUrl),
      (error) => error instanceof UnrecoverableError && /\(422\)/.test(error.message),
    );
  });

  it("fails without retrying when the endpoint does not exist", async () => {
    await assert.rejects(
      GenerateDraft(record, `${aiUrl}/missing`),
      (error) => error instanceof UnrecoverableError && /returned 404/.test(error.message),
    );
  });

  it("retries when the AI service is not running", async () => {
    const port = await freePort();
    await assert.rejects(
      GenerateDraft(record, `http://127.0.0.1:${port}`),
      (error) =>
        error instanceof Error &&
        !(error instanceof UnrecoverableError) &&
        /unreachable: ECONNREFUSED/.test(error.message),
    );
  });

  it("gives up after the timeout and retries when the AI service hangs", async (t) => {
    const hanging: Server = createServer(() => {}).listen(0, "127.0.0.1");
    await once(hanging, "listening");
    t.after(() => {
      hanging.closeAllConnections();
      hanging.close();
    });
    const url = `http://127.0.0.1:${(hanging.address() as AddressInfo).port}`;

    const started = Date.now();
    await assert.rejects(GenerateDraft(record, url, 5_000), (error) =>
      error instanceof Error &&
      !(error instanceof UnrecoverableError) &&
      /unreachable: ECONNABORTED/.test(error.message),
    );
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 4_900 && elapsed < 6_000, `took ${elapsed}ms`);
  });
});

describe("worker with the Python AI service", () => {
  it("processes a queued ticket into a draft from the AI service", async (t) => {
    const REDIS_URL = requireEnv("REDIS_URL");
    const queueName = `support-email-ai-test-${process.pid}-${Date.now()}`;
    const producer = createRedisClient(REDIS_URL, 3);
    const workerConnection = createRedisClient(REDIS_URL, null);
    const eventsConnection = createRedisClient(REDIS_URL, null);
    const queue = createQueue(producer, queueName, { attempts: 1 });
    const queueEvents = new QueueEvents(queueName, { connection: eventsConnection });
    const ticket = new Ticket(db);
    const worker = new Worker<TicketJobData>(
      queueName,
      createTicketProcessor({
        ticket,
        draft: new Draft(db),
        generateDraft: GenerateDraft,
        aiServicePath: aiUrl,
      }),
      { connection: workerConnection },
    );
    t.after(async () => {
      await worker.close();
      await queueEvents.close();
      await queue.obliterate({ force: true });
      await queue.close();
      await Promise.allSettled([
        producer.quit(),
        workerConnection.quit(),
        eventsConnection.quit(),
      ]);
    });
    await Promise.all([worker.waitUntilReady(), queueEvents.waitUntilReady()]);

    const submitted = await new SubmitTicket(ticket, queue).execute({
      email: "customer@example.com",
      subject: "Refund",
      message: "Please refund order 1234",
      provider_message_id: `ai-service-msg-${Date.now()}`,
    });
    const ticketId = submitted.data!.ticketId;
    const job = (await queue.getJob(ticketId))!;
    await job.waitUntilFinished(queueEvents, 10_000);

    const { rows: tickets } = await db.get(
      "select status from tickets where ticket_id = $1",
      [ticketId],
    );
    const { rows: drafts } = await db.get(
      "select draft, job_id, missing_information, sources from drafts where ticket_id = $1",
      [ticketId],
    );
    assert.equal(tickets[0].status, "draft_ready");
    assert.deepEqual(drafts, [
      {
        draft: FAKE_DRAFT,
        job_id: ticketId,
        missing_information: FAKE_MISSING_INFORMATION,
        sources: FAKE_SOURCES,
      },
    ]);
  });
});
