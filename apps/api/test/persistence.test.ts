import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { runner } from "node-pg-migrate";
import { errorCode, requireEnv } from "../src/config.ts";
import type { CustomerRequest } from "../src/types.ts";

// Runs against a real Postgres. Each run drops and recreates a throwaway
// database, applies every migration to it, then points the app's db at it.
const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations", import.meta.url));
const TEST_DB = process.env.TEST_DB_NAME ?? `${requireEnv("DB_NAME")}_test`;

// The database is dropped on every run, so refuse anything that isn't clearly a test db
if (!TEST_DB.endsWith("_test")) {
  throw new Error(`refusing to use ${TEST_DB}: test database name must end with _test`);
}

const connection = {
  user: requireEnv("DB_USER"),
  host: requireEnv("DB_HOST"),
  password: requireEnv("DB_PASSWORD"),
  port: Number(requireEnv("DB_PORT")),
};

const admin = new pg.Client({ ...connection, database: requireEnv("DB_NAME") });
await admin.connect();
const testDbIdent = admin.escapeIdentifier(TEST_DB);
await admin.query(`drop database if exists ${testDbIdent} with (force)`);
await admin.query(`create database ${testDbIdent}`);
await admin.end();

await runner({
  databaseUrl: { ...connection, database: TEST_DB },
  dir: MIGRATIONS_DIR,
  direction: "up",
  migrationsTable: "pgmigrations",
  log: () => {},
});

// db.ts reads DB_NAME when it is imported, so import the app only after switching it
process.env.DB_NAME = TEST_DB;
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
  assert.equal(result.outcome, "created");
  return result.outcome === "created" ? result.ticketId : "";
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
      ["drafts", "pgmigrations", "ticket_events", "tickets", "users"],
    );
  });

  it("index the ticket_id foreign key columns", async () => {
    const { rows } = await db.get(
      "select tablename from pg_indexes where tablename in ('drafts', 'ticket_events') and indexdef like '%(ticket_id)%' order by tablename",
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
    assert.equal(saved.outcome, "created");
    const ticketId = saved.outcome === "created" ? saved.ticketId : "";

    const found = await ticket.getTicket(ticketId);
    assert.equal(found.outcome, "found");
    const row = found.outcome === "found" ? found.ticket : undefined;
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

    assert.deepEqual(result, { outcome: "not_found" });
  });

  it("does not create a second ticket for a duplicate provider_message_id", async () => {
    const ticket = new Ticket(db);
    const request = newRequest();

    assert.equal((await ticket.saveTicket(request)).outcome, "created");
    assert.deepEqual(
      await ticket.saveTicket({ ...request, subject: "different content" }),
      { outcome: "duplicate" },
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

    const outcomes = results.map((result) => result.outcome).sort();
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

    assert.deepEqual(result, { outcome: "failed" });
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

    const saved = await draft.saveDraft("Your refund is on its way.", ticketId);
    assert.equal(saved.result, "created");

    const found = await draft.getDraft(saved.data ?? "");
    assert.deepEqual(found, { result: "found", data: "Your refund is on its way." });

    const { rows } = await db.get(
      "select ticket_id, review_status from drafts where draft_id = $1",
      [saved.data],
    );
    assert.deepEqual(rows, [{ ticket_id: ticketId, review_status: "pending" }]);
  });

  it("are not stored for a ticket that does not exist", async () => {
    const draft = new Draft(db);

    const result = await draft.saveDraft("orphan", "00000000-0000-4000-8000-000000000000");

    assert.deepEqual(result, { result: "foreign_key_violation" });
    const { rows } = await db.get("select count(*)::int as count from drafts");
    assert.equal(rows[0].count, 0);
  });

  it("report not_found for a draft that does not exist", async () => {
    const draft = new Draft(db);

    const result = await draft.getDraft("00000000-0000-4000-8000-000000000000");

    assert.deepEqual(result, { result: "not_found" });
  });
});
