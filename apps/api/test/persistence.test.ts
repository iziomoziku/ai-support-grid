import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { errorCode, requireEnv } from "../src/config.ts";
import type { CustomerRequest } from "../src/types.ts";
import { createTestDatabase, MIGRATIONS_DIR } from "./setup-db.ts";

// Runs against a real Postgres. Each run drops and recreates a throwaway
// database and applies every migration to it.
await createTestDatabase(process.env.TEST_DB_NAME ?? `${requireEnv("DB_NAME")}_test`);

const { db } = await import("../src/db.ts");
const { Ticket } = await import("../src/ticket-use-case.ts");
const { Draft } = await import("../src/draft-use-case.ts");

after(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.save("truncate ticket_events, drafts, tickets, users cascade", []);
});

let messageCounter = 0;
const newRequest = (overrides: Partial<CustomerRequest> = {}): CustomerRequest => ({
  email: "customer@example.com",
  subject: "Refund",
  message: "Please refund order 1234",
  provider_message_id: `msg-${++messageCounter}`,
  ...overrides,
});

const createTicket = async (ticket: InstanceType<typeof Ticket>) => {
  const result = await ticket.saveTicket(newRequest());
  assert.equal(result.result, "created");
  return result.data?.ticketId ?? "";
};

const ticketRow = async (ticketId: string) =>
  (await db.get("select * from tickets where ticket_id = $1", [ticketId])).rows[0];

const eventsFor = async (ticketId: string) =>
  (
    await db.get(
      "select event_type, from_status, to_status, details from ticket_events where ticket_id = $1 order by created_at",
      [ticketId],
    )
  ).rows;

describe("migrations", () => {
  it("apply every migration file to a clean database", async () => {
    const files = readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith(".sql"));
    const { rows: applied } = await db.get("select name from pgmigrations order by id");
    assert.deepEqual(
      applied.map((row) => row.name),
      files.map((file) => file.replace(/\.sql$/, "")).sort(),
    );

    const { rows: tables } = await db.get(
      "select table_name from information_schema.tables where table_schema = 'public' order by table_name",
    );
    assert.deepEqual(
      tables.map((row) => row.table_name),
      ["drafts", "kb_chunks", "kb_documents", "pgmigrations", "ticket_events", "tickets", "users"],
    );
  });

  it("index the ticket_id foreign key columns", async () => {
    const { rows } = await db.get(
      "select tablename from pg_indexes where tablename in ('drafts', 'ticket_events') and indexdef like '%(ticket_id%' order by tablename",
    );
    assert.deepEqual(
      rows.map((row) => row.tablename),
      ["drafts", "ticket_events"],
    );
  });
});

describe("tickets", () => {
  it("can be created and retrieved", async () => {
    const ticket = new Ticket(db);
    const request = newRequest();

    const saved = await ticket.saveTicket(request);
    assert.equal(saved.result, "created");
    const ticketId = saved.data?.ticketId ?? "";

    const found = await ticket.getTicket(ticketId);
    assert.equal(found.result, "found");
    const row = found.data;
    assert.equal(row?.ticket_id, ticketId);
    assert.equal(row?.email, request.email);
    assert.equal(row?.subject, request.subject);
    assert.equal(row?.message, request.message);
    assert.equal(row?.provider_message_id, request.provider_message_id);
    assert.equal(row?.status, "received");
    assert.ok(row?.created_at instanceof Date);
    assert.ok(row?.updated_at instanceof Date);
  });

  it("reports not_found for a ticket that does not exist", async () => {
    const ticket = new Ticket(db);

    const result = await ticket.getTicket("00000000-0000-4000-8000-000000000000");

    assert.deepEqual(result, { result: "not_found" });
  });

  it("does not create a second ticket for a duplicate provider_message_id", async () => {
    const ticket = new Ticket(db);
    const request = newRequest();

    assert.equal((await ticket.saveTicket(request)).result, "created");
    assert.deepEqual(
      await ticket.saveTicket({ ...request, subject: "different content" }),
      { result: "duplicate" },
    );

    const { rows } = await db.get(
      "select count(*)::int as count from tickets where provider_message_id = $1",
      [request.provider_message_id],
    );
    assert.equal(rows[0].count, 1);
  });

  it("creates exactly one ticket when the same delivery arrives concurrently", async () => {
    const ticket = new Ticket(db);
    const request = newRequest();

    const results = await Promise.all(
      Array.from({ length: 5 }, () => ticket.saveTicket(request)),
    );

    const outcomes = results.map((result) => result.result).sort();
    assert.deepEqual(outcomes, ["created", "duplicate", "duplicate", "duplicate", "duplicate"]);
    const { rows } = await db.get("select count(*)::int as count from tickets");
    assert.equal(rows[0].count, 1);
  });

  it("allows several tickets from the same sender", async () => {
    const ticket = new Ticket(db);

    await ticket.saveTicket(newRequest({ email: "same@example.com" }));
    await ticket.saveTicket(newRequest({ email: "same@example.com" }));

    const { rows } = await db.get("select count(*)::int as count from tickets");
    assert.equal(rows[0].count, 2);
  });

  it("reports failure and logs only the error code when Postgres rejects the insert", async (t) => {
    const logError = t.mock.method(console, "error", () => {});
    const ticket = new Ticket(db);

    const result = await ticket.saveTicket(newRequest({ subject: "s".repeat(300) }));

    assert.deepEqual(result, { result: "failed" });
    const logged = JSON.stringify(logError.mock.calls[0]?.arguments);
    assert.match(logged, /22001/);
    assert.doesNotMatch(logged, /customer@example\.com|refund order/);
    const { rows } = await db.get("select count(*)::int as count from tickets");
    assert.equal(rows[0].count, 0);
  });

  it("rejects an unknown status at the database level", async () => {
    const ticketId = await createTicket(new Ticket(db));

    await assert.rejects(
      db.update("update tickets set status = 'bogus' where ticket_id = $1", [ticketId]),
      (error) => errorCode(error) === "23514",
    );
  });
});

describe("ticket status changes", () => {
  it("persist and record each transition in ticket_events", async () => {
    const ticket = new Ticket(db);
    const ticketId = await createTicket(ticket);
    const createdAt = (await ticketRow(ticketId)).updated_at as Date;

    const path = ["queued", "processing", "failed", "queued", "processing", "draft_ready"] as const;
    for (const status of path) {
      assert.deepEqual(await ticket.updateTicket(status, ticketId), { result: "updated" });
      assert.equal((await ticketRow(ticketId)).status, status);
    }

    const row = await ticketRow(ticketId);
    assert.ok((row.updated_at as Date) > createdAt);
    assert.deepEqual(await eventsFor(ticketId), [
      { event_type: "status_changed", from_status: "received", to_status: "queued", details: null },
      { event_type: "status_changed", from_status: "queued", to_status: "processing", details: null },
      { event_type: "status_changed", from_status: "processing", to_status: "failed", details: null },
      { event_type: "status_changed", from_status: "failed", to_status: "queued", details: null },
      { event_type: "status_changed", from_status: "queued", to_status: "processing", details: null },
      { event_type: "status_changed", from_status: "processing", to_status: "draft_ready", details: null },
    ]);
  });

  it("leave the ticket and its history unchanged for a transition that is not allowed", async () => {
    const ticket = new Ticket(db);
    const ticketId = await createTicket(ticket);

    const result = await ticket.updateTicket("processing", ticketId);

    assert.equal(result.result, "invalid_status");
    assert.equal((await ticketRow(ticketId)).status, "received");
    assert.deepEqual(await eventsFor(ticketId), []);
  });

  it("report a conflict and record nothing when another writer changed the status first", async () => {
    const ticketId = await createTicket(new Ticket(db));
    await new Ticket(db).updateTicket("queued", ticketId);

    // Another worker moves the ticket on between this worker's read and its update
    const racingTicket = new Ticket({
      save: db.save.bind(db),
      update: db.update.bind(db),
      get: async (query: string, values?: unknown[]) => {
        const result = await db.get(query, values);
        await db.update("update tickets set status = 'processing' where ticket_id = $1", [ticketId]);
        return result;
      },
    });

    const result = await racingTicket.updateTicket("processing", ticketId);

    assert.deepEqual(result, { result: "conflict", message: "ticket is no longer queued" });
    assert.equal((await ticketRow(ticketId)).status, "processing");
    assert.deepEqual(
      (await eventsFor(ticketId)).map((event) => [event.from_status, event.to_status]),
      [["received", "queued"]],
    );
  });
});

describe("drafts", () => {
  it("can be stored and retrieved by the returned draft id", async () => {
    const ticketId = await createTicket(new Ticket(db));
    const draft = new Draft(db);

    const saved = await draft.saveDraft("Your refund is on its way.", ticketId, "job-1");
    assert.equal(saved.result, "created");

    const found = await draft.getDraft(saved.data ?? "");
    assert.deepEqual(found, { result: "found", data: "Your refund is on its way." });

    const { rows } = await db.get(
      "select ticket_id, review_status from drafts where draft_id = $1",
      [saved.data],
    );
    assert.deepEqual(rows, [{ ticket_id: ticketId, review_status: "pending" }]);
  });

  it("are stored once per job, but a ticket can have drafts from several jobs", async () => {
    const ticketId = await createTicket(new Ticket(db));
    const draft = new Draft(db);

    assert.equal((await draft.saveDraft("first", ticketId, "job-1")).result, "created");
    assert.deepEqual(await draft.saveDraft("retry", ticketId, "job-1"), { result: "duplicate" });
    assert.equal((await draft.saveDraft("regenerated", ticketId, "job-2")).result, "created");

    const { rows } = await db.get(
      "select draft, job_id from drafts where ticket_id = $1 order by created_at, job_id",
      [ticketId],
    );
    assert.deepEqual(rows, [
      { draft: "first", job_id: "job-1" },
      { draft: "regenerated", job_id: "job-2" },
    ]);
  });

  it("require a job id", async () => {
    const ticketId = await createTicket(new Ticket(db));

    await assert.rejects(
      db.save("insert into drafts (ticket_id, draft) values ($1, 'no job')", [ticketId]),
      (error) => errorCode(error) === "23502",
    );
  });

  it("are not stored for a ticket that does not exist", async () => {
    const draft = new Draft(db);

    const result = await draft.saveDraft("orphan", "00000000-0000-4000-8000-000000000000", "job-1");

    assert.deepEqual(result, { result: "foreign_key_violation" });
    const { rows } = await db.get("select count(*)::int as count from drafts");
    assert.equal(rows[0].count, 0);
  });

  it("report not_found for a draft that does not exist", async () => {
    const draft = new Draft(db);

    const result = await draft.getDraft("00000000-0000-4000-8000-000000000000");

    assert.deepEqual(result, { result: "not_found" });
  });

  it("store what the knowledge base did not cover, defaulting to an empty list", async () => {
    const ticketId = await createTicket(new Ticket(db));
    const draft = new Draft(db);

    await draft.saveDraft("We will check.", ticketId, "job-1", ["shipping to Canada", "gift wrap"]);
    await draft.saveDraft("All covered.", ticketId, "job-2");
    await db.save("insert into drafts (ticket_id, draft, job_id) values ($1, 'raw insert', 'job-3')", [ticketId]);

    const { rows } = await db.get(
      "select job_id, missing_information from drafts where ticket_id = $1 order by job_id",
      [ticketId],
    );
    assert.deepEqual(rows, [
      { job_id: "job-1", missing_information: ["shipping to Canada", "gift wrap"] },
      { job_id: "job-2", missing_information: [] },
      { job_id: "job-3", missing_information: [] },
    ]);
  });

  it("can be found by ticket and job, so a retry can skip regenerating", async () => {
    const ticketId = await createTicket(new Ticket(db));
    const draft = new Draft(db);
    const saved = await draft.saveDraft("first", ticketId, "job-1");

    assert.deepEqual(await draft.findDraftForJob(ticketId, "job-1"), {
      result: "found",
      data: saved.data,
    });
    assert.deepEqual(await draft.findDraftForJob(ticketId, "job-2"), { result: "not_found" });
  });
});
