import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SubmitTicket } from "./submit-ticket-use-case.ts";
import type { CustomerRequest, Result, TicketService } from "./types.ts";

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

// Records every call, in order, across the ticket service and the queue
const setup = ({
  save = { result: "created", data: { ticketId: TICKET_ID } },
  update = () => ({ result: "updated" }),
  add = async () => ({}),
}: {
  save?: Result<{ ticketId: string }>;
  update?: (status: string) => Result<never>;
  add?: () => Promise<unknown>;
} = {}) => {
  const calls: unknown[][] = [];
  const ticket: TicketService = {
    saveTicket: async () => {
      calls.push(["save"]);
      return save;
    },
    getTicket: unused,
    updateTicket: async (status, ticketId, details) => {
      calls.push(["update", status, ticketId, details]);
      return update(status);
    },
  };
  const queue = {
    add: async (name: string, data: unknown, opts: unknown) => {
      calls.push(["add", name, data, opts]);
      return add();
    },
  };
  return { calls, submit: new SubmitTicket(ticket, queue as never) };
};

describe("SubmitTicket.submit", () => {
  it("saves the ticket, marks it queued, then adds a job keyed by the ticket id", async () => {
    const { calls, submit } = setup();

    const result = await submit.execute(request);

    assert.deepEqual(result, { result: "created", data: { ticketId: TICKET_ID } });
    assert.deepEqual(calls, [
      ["save"],
      ["update", "queued", TICKET_ID, undefined],
      ["add", `ticket-id-${TICKET_ID}`, { ticketId: TICKET_ID }, { jobId: TICKET_ID }],
    ]);
  });

  for (const outcome of ["duplicate", "failed"] as const) {
    it(`returns ${outcome} without queueing when the ticket is not saved`, async () => {
      const { calls, submit } = setup({ save: { result: outcome } });

      const result = await submit.execute(request);

      assert.deepEqual(result, { result: outcome });
      assert.deepEqual(calls, [["save"]]);
    });
  }

  it("fails without queueing when the ticket cannot be marked queued", async (t) => {
    t.mock.method(console, "error", () => {});
    const { calls, submit } = setup({ update: () => ({ result: "failed" }) });

    const result = await submit.execute(request);

    assert.deepEqual(result, { result: "failed" });
    assert.equal(calls.some(([name]) => name === "add"), false);
  });

  it("puts the ticket back to received with the reason when the job cannot be added", async (t) => {
    const logError = t.mock.method(console, "error", () => {});
    const { calls, submit } = setup({
      add: async () => {
        throw new Error("Connection is closed.");
      },
    });

    const result = await submit.execute(request);

    assert.deepEqual(result, { result: "queue_error", data: { ticketId: TICKET_ID } });
    assert.deepEqual(calls.at(-1), [
      "update",
      "received",
      TICKET_ID,
      { reason: "enqueue_failed", errorMessage: "Connection is closed." },
    ]);
    const logged = JSON.stringify(logError.mock.calls.map((call) => call.arguments));
    assert.doesNotMatch(logged, /customer@example\.com|refund order/);
  });
});
