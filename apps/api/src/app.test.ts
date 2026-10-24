import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "./app.ts";
import type {
  CustomerRequest,
  DraftService,
  GetTicketResult,
  SaveTicketResult,
  TicketService,
} from "./types.ts";

const validRequest: CustomerRequest = {
  email: "customer@example.com",
  subject: "Where is my order?",
  message: "I ordered a lamp last week and it has not arrived.",
  provider_message_id: "msg-001",
};

let server: Server | undefined;

const unused = async (): Promise<never> => {
  throw new Error("not expected in this test");
};

const unusedDrafts: DraftService = { saveDraft: unused, getDraft: unused };

// Starts the real app on a random free port with the given service fakes
const start = async (ticket: TicketService, draft = unusedDrafts) => {
  server = createApp({ ticket, draft }).listen(0);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
};

afterEach(async () => {
  if (!server) return;
  server.closeAllConnections();
  server.close();
  await once(server, "close");
  server = undefined;
});

const postTicket = (baseUrl: string, body: string) =>
  fetch(`${baseUrl}/tickets`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });

// Records every save so tests can check whether the database layer was reached
const recordingTickets = ({
  save = { outcome: "created", ticketId: "ticket-123" },
  get = { outcome: "not_found" },
}: { save?: SaveTicketResult; get?: GetTicketResult } = {}) => {
  const calls: CustomerRequest[] = [];
  const ticket: TicketService = {
    saveTicket: async (request) => {
      calls.push(request);
      return save;
    },
    getTicket: async () => get,
    updateTicket: unused,
  };
  return { calls, ticket };
};

describe("GET /health", () => {
  it("returns 200 with status ok", async () => {
    const baseUrl = await start(recordingTickets().ticket);

    const res = await fetch(`${baseUrl}/health`);

    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: "ok" });
  });
});

describe("unknown routes", () => {
  it("return a JSON 404", async () => {
    const baseUrl = await start(recordingTickets().ticket);

    const res = await fetch(`${baseUrl}/does-not-exist`);

    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), {
      error: "Not Found",
      message: "route not found",
    });
  });
});

describe("POST /tickets", () => {
  it("saves a valid request and returns 201 with the ticket id", async () => {
    const { calls, ticket } = recordingTickets();
    const baseUrl = await start(ticket);

    const res = await postTicket(baseUrl, JSON.stringify(validRequest));

    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), {
      message: "email received",
      ticketId: "ticket-123",
    });
    assert.deepEqual(calls, [validRequest]);
  });

  const invalidBodies: { name: string; body: unknown; message: string }[] = [
    {
      name: "missing email",
      body: { subject: "s", message: "m" },
      message: "invalid email",
    },
    {
      name: "non-string email",
      body: { ...validRequest, email: 42 },
      message: "invalid email",
    },
    {
      name: "malformed email",
      body: { ...validRequest, email: "not-an-email" },
      message: "email must be a valid email address",
    },
    {
      name: "email too long",
      body: { ...validRequest, email: `${"a".repeat(250)}@example.com` },
      message: "email must be a valid email address",
    },
    {
      name: "blank subject",
      body: { ...validRequest, subject: "   " },
      message: "invalid subject",
    },
    {
      name: "subject too long",
      body: { ...validRequest, subject: "s".repeat(256) },
      message: "subject must be at most 255 characters",
    },
    {
      name: "missing message",
      body: { email: validRequest.email, subject: validRequest.subject },
      message: "invalid message",
    },
    {
      name: "message too long",
      body: { ...validRequest, message: "m".repeat(50_001) },
      message: "message must be at most 50000 characters",
    },
    {
      name: "missing provider_message_id",
      body: { ...validRequest, provider_message_id: undefined },
      message: "invalid provider_message_id",
    },
    {
      name: "blank provider_message_id",
      body: { ...validRequest, provider_message_id: "  " },
      message: "invalid provider_message_id",
    },
    {
      name: "provider_message_id too long",
      body: { ...validRequest, provider_message_id: "p".repeat(256) },
      message: "provider_message_id must be at most 255 characters",
    },
    {
      name: "array instead of object",
      body: [],
      message: "invalid email",
    },
  ];

  for (const { name, body, message } of invalidBodies) {
    it(`rejects ${name} with 400`, async () => {
      const { calls, ticket } = recordingTickets();
      const baseUrl = await start(ticket);

      const res = await postTicket(baseUrl, JSON.stringify(body));

      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), { error: "Bad Request", message });
      assert.equal(calls.length, 0);
    });
  }

  it("accepts a long message within the limit", async () => {
    const { ticket } = recordingTickets();
    const baseUrl = await start(ticket);

    const res = await postTicket(
      baseUrl,
      JSON.stringify({ ...validRequest, message: "m".repeat(1_000) }),
    );

    assert.equal(res.status, 201);
  });

  it("rejects malformed JSON with 400", async () => {
    const { calls, ticket } = recordingTickets();
    const baseUrl = await start(ticket);

    const res = await postTicket(baseUrl, "{bad json");

    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), {
      error: "Bad Request",
      message: "request body must be valid JSON",
    });
    assert.equal(calls.length, 0);
  });

  it("rejects a request with no JSON body with 400", async () => {
    const { calls, ticket } = recordingTickets();
    const baseUrl = await start(ticket);

    const res = await fetch(`${baseUrl}/tickets`, { method: "POST" });

    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), {
      error: "Bad Request",
      message: "invalid info",
    });
    assert.equal(calls.length, 0);
  });

  it("returns 409 when the provider_message_id already exists", async () => {
    const baseUrl = await start(
      recordingTickets({ save: { outcome: "duplicate" } }).ticket,
    );

    const res = await postTicket(baseUrl, JSON.stringify(validRequest));

    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), {
      error: "Conflict",
      message: "a ticket already exists for this provider_message_id",
    });
  });

  it("returns 500 when the ticket cannot be saved", async () => {
    const baseUrl = await start(
      recordingTickets({ save: { outcome: "failed" } }).ticket,
    );

    const res = await postTicket(baseUrl, JSON.stringify(validRequest));

    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), {
      message: "could not save ticket, please try again",
    });
  });

  it("returns a generic 500 without internal details when saving throws", async (t) => {
    t.mock.method(console, "error", () => {});
    const baseUrl = await start({
      ...recordingTickets().ticket,
      saveTicket: async () => {
        throw new Error("connect ECONNREFUSED 10.0.0.5:5432");
      },
    });

    const res = await postTicket(baseUrl, JSON.stringify(validRequest));
    const text = await res.text();

    assert.equal(res.status, 500);
    assert.deepEqual(JSON.parse(text), {
      error: "Internal Server Error",
      message: "something went wrong",
    });
    assert.doesNotMatch(text, /ECONNREFUSED|10\.0\.0\.5|at /);
  });
});
