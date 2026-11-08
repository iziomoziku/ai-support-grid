import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { QueryResult } from "pg";
import { Ticket } from "./ticket-use-case.ts";
import type { CustomerRequest } from "./types.ts";

const request: CustomerRequest = {
  email: "customer@example.com",
  subject: "Refund",
  message: "Please refund order 1234",
  provider_message_id: "msg-001",
};

const TICKET_ID = "3f1c2a4e-8b7d-4c6e-9a1b-2d3e4f5a6b7c";

const unused = async (): Promise<never> => {
  throw new Error("not expected in this test");
};

const dbError = (code: string) =>
  Object.assign(new Error("db failure"), {
    code,
    detail: `Key (email)=(${request.email}) already exists.`,
  });

const rowsResult = (rows: unknown[], rowCount = rows.length) =>
  ({ rows, rowCount }) as QueryResult;

describe("Ticket.saveTicket", () => {
  it("inserts the ticket and returns its generated id", async () => {
    const saved: unknown[][] = [];
    const ticket = new Ticket({
      save: async (query, values) => {
        saved.push([query, values]);
        return rowsResult([]);
      },
      get: unused,
      update: unused,
    });

    const result = await ticket.saveTicket(request);

    assert.equal(result.result, "created");
    const ticketId = result.data?.ticketId ?? "";
    assert.match(ticketId, /^[0-9a-f-]{36}$/);
    assert.equal(saved.length, 1);
    assert.deepEqual(saved[0]?.[1], [
      request.email,
      request.subject,
      request.message,
      ticketId,
      request.provider_message_id,
    ]);
  });

  it("reports a duplicate when the provider_message_id already exists", async (t) => {
    const logError = t.mock.method(console, "error", () => {});
    const ticket = new Ticket({
      save: async () => {
        throw dbError("23505");
      },
      get: unused,
      update: unused,
    });

    const result = await ticket.saveTicket(request);

    assert.deepEqual(result, { result: "duplicate" });
    assert.equal(logError.mock.callCount(), 0);
  });

  it("reports failure and logs only the error code when the insert fails", async (t) => {
    const logError = t.mock.method(console, "error", () => {});
    const ticket = new Ticket({
      save: async () => {
        throw dbError("57P01");
      },
      get: unused,
      update: unused,
    });

    const result = await ticket.saveTicket(request);

    assert.deepEqual(result, { result: "failed" });
    assert.equal(logError.mock.callCount(), 1);
    const logged = JSON.stringify(logError.mock.calls[0]?.arguments);
    assert.match(logged, /57P01/);
    assert.doesNotMatch(logged, /customer@example\.com|refund order/);
  });
});

describe("Ticket.getTicket", () => {
  it("queries by id with a parameter and returns the ticket", async () => {
    const queries: unknown[][] = [];
    const row = { ticket_id: TICKET_ID, email: request.email };
    const ticket = new Ticket({
      save: unused,
      get: async (query, values) => {
        queries.push([query, values]);
        return rowsResult([row]);
      },
      update: unused,
    });

    const result = await ticket.getTicket(TICKET_ID);

    assert.deepEqual(result, { result: "found", data: row });
    assert.doesNotMatch(String(queries[0]?.[0]), new RegExp(TICKET_ID));
    assert.deepEqual(queries[0]?.[1], [TICKET_ID]);
  });

  it("reports not_found when no row matches", async () => {
    const ticket = new Ticket({
      save: unused,
      get: async () => rowsResult([]),
      update: unused,
    });

    const result = await ticket.getTicket(TICKET_ID);

    assert.deepEqual(result, { result: "not_found" });
  });

  it("reports failure and logs only the error code when the query fails", async (t) => {
    const logError = t.mock.method(console, "error", () => {});
    const ticket = new Ticket({
      save: unused,
      get: async () => {
        throw dbError("57P01");
      },
      update: unused,
    });

    const result = await ticket.getTicket(TICKET_ID);

    assert.deepEqual(result, { result: "failed" });
    const logged = JSON.stringify(logError.mock.calls[0]?.arguments);
    assert.match(logged, /57P01/);
    assert.doesNotMatch(logged, /customer@example\.com/);
  });
});

describe("Ticket.updateTicket", () => {
  // Fake db whose stored ticket is in `status`; records every update query
  const ticketIn = (status: string, updateRowCount = 1) => {
    const updates: unknown[][] = [];
    const ticket = new Ticket({
      save: unused,
      get: async () => rowsResult([{ ticket_id: TICKET_ID, status }]),
      update: async (query, values) => {
        updates.push([query, values]);
        return rowsResult([], updateRowCount);
      },
    });
    return { ticket, updates };
  };

  it("updates an allowed transition, guarded on the current status", async () => {
    const { ticket, updates } = ticketIn("queued");

    const result = await ticket.updateTicket("processing", TICKET_ID);

    assert.deepEqual(result, { result: "updated" });
    assert.equal(updates.length, 1);
    assert.match(String(updates[0]?.[0]), /where ticket_id = \$2 and status = \$3/);
    assert.deepEqual(updates[0]?.[1], ["processing", TICKET_ID, "queued", null]);
  });

  it("records details with the status change", async () => {
    const { ticket, updates } = ticketIn("processing");

    await ticket.updateTicket("failed", TICKET_ID, { attempt: 5 });

    assert.match(String(updates[0]?.[0]), /details/);
    assert.deepEqual(updates[0]?.[1], ["failed", TICKET_ID, "processing", { attempt: 5 }]);
  });

  it("reports a conflict when the status changed before the update", async () => {
    const { ticket } = ticketIn("queued", 0);

    const result = await ticket.updateTicket("processing", TICKET_ID);

    assert.equal(result.result, "conflict");
  });

  it("rejects a transition that is not allowed without updating", async () => {
    const { ticket, updates } = ticketIn("draft_ready");

    const result = await ticket.updateTicket("queued", TICKET_ID);

    assert.equal(result.result, "invalid_status");
    assert.equal(updates.length, 0);
  });

  it("rejects an unknown status without touching the db", async () => {
    const ticket = new Ticket({ save: unused, get: unused, update: unused });

    const result = await ticket.updateTicket("bogus" as never, TICKET_ID);

    assert.equal(result.result, "invalid_status");
  });

  it("rejects a ticket id that is not a uuid without touching the db", async () => {
    const ticket = new Ticket({ save: unused, get: unused, update: unused });

    const result = await ticket.updateTicket("queued", "not-a-uuid");

    assert.deepEqual(result, { result: "invalid_ticket_id" });
  });

  it("reports not_found when the ticket does not exist", async () => {
    const ticket = new Ticket({
      save: unused,
      get: async () => rowsResult([]),
      update: unused,
    });

    const result = await ticket.updateTicket("queued", TICKET_ID);

    assert.equal(result.result, "not_found");
  });

  it("reports failure without updating when the ticket cannot be read", async (t) => {
    t.mock.method(console, "error", () => {});
    const ticket = new Ticket({
      save: unused,
      get: async () => {
        throw dbError("57P01");
      },
      update: unused,
    });

    const result = await ticket.updateTicket("queued", TICKET_ID);

    assert.equal(result.result, "failed");
  });

  it("reports failure and logs only the error code when the update fails", async (t) => {
    const logError = t.mock.method(console, "error", () => {});
    const ticket = new Ticket({
      save: unused,
      get: async () => rowsResult([{ ticket_id: TICKET_ID, status: "queued" }]),
      update: async () => {
        throw dbError("23514");
      },
    });

    const result = await ticket.updateTicket("processing", TICKET_ID);

    assert.deepEqual(result, { result: "failed" });
    assert.match(JSON.stringify(logError.mock.calls[0]?.arguments), /23514/);
  });
});
