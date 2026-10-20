import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Ticket } from "./ticket-use-case.ts";
import type { CustomerRequest } from "./types.ts";

const request: CustomerRequest = {
  email: "customer@example.com",
  subject: "Refund",
  message: "Please refund order 1234",
};

describe("Ticket.saveTicket", () => {
  it("inserts the ticket and returns its generated id", async () => {
    const saved: unknown[][] = [];
    const ticket = new Ticket({
      save: async (query, values) => {
        saved.push([query, values]);
      },
    });

    const ticketId = await ticket.saveTicket(request);

    assert.match(ticketId ?? "", /^[0-9a-f-]{36}$/);
    assert.equal(saved.length, 1);
    assert.deepEqual(saved[0]?.[1], [
      request.email,
      request.subject,
      request.message,
      ticketId,
    ]);
  });

  it("returns undefined and logs only the error code when the insert fails", async (t) => {
    const logError = t.mock.method(console, "error", () => {});
    const ticket = new Ticket({
      save: async () => {
        throw Object.assign(new Error("duplicate key"), {
          code: "23505",
          detail: `Key (email)=(${request.email}) already exists.`,
        });
      },
    });

    const ticketId = await ticket.saveTicket(request);

    assert.equal(ticketId, undefined);
    assert.equal(logError.mock.callCount(), 1);
    const logged = JSON.stringify(logError.mock.calls[0]?.arguments);
    assert.match(logged, /23505/);
    assert.doesNotMatch(logged, /customer@example\.com|refund order/);
  });
});
