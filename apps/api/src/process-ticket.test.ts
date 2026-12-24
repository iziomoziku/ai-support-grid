import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { UnrecoverableError, type Job } from "bullmq";
import {
  createFailureHandler,
  createTicketProcessor,
  GenerateDraft,
  isFinalFailure,
  type GeneratedDraft,
} from "./process-ticket.ts";
import type { TicketJobData } from "./queue.ts";
import type {
  DraftService,
  Result,
  TicketRecord,
  TicketService,
  TicketStatus,
} from "./types.ts";
import { captureLogs, entriesAt } from "./log-capture.ts";

const TICKET_ID = "3f1c2a4e-8b7d-4c6e-9a1b-2d3e4f5a6b7c";
const AI_URL = "http://ai-service.test";
const GENERATED: GeneratedDraft = {
  draft: "Your refund is on its way.",
  missingInformation: ["order 1234 delivery date"],
  sources: ["refund-policy#1"],
};

const unused = async (): Promise<never> => {
  throw new Error("not expected in this test");
};

const fakeJob = ({
  ticketId = TICKET_ID,
  attemptsMade = 1,
  attempts = 5,
} = {}) =>
  ({
    id: ticketId,
    data: { ticketId },
    attemptsMade,
    opts: { attempts },
  }) as Job<TicketJobData>;

// Fake services that record every call in order; each result can be overridden
const setup = ({
  status = "queued" as TicketStatus,
  get,
  updates = {},
  saveDraft = { result: "created", data: "draft-1" },
  existingDraft = { result: "not_found" },
  generateDraft = async () => GENERATED,
}: {
  status?: TicketStatus;
  get?: Result<TicketRecord>;
  updates?: Partial<Record<TicketStatus, Result<never>>>;
  saveDraft?: Result<string>;
  existingDraft?: Result<string>;
  generateDraft?: (ticket: TicketRecord) => Promise<GeneratedDraft>;
} = {}) => {
  const calls: unknown[][] = [];
  const row = { ticket_id: TICKET_ID, status } as TicketRecord;
  const ticket: TicketService = {
    saveTicket: unused,
    getTicket: async () => {
      calls.push(["get"]);
      return get ?? { result: "found", data: row };
    },
    updateTicket: async (to) => {
      calls.push(["update", to]);
      return updates[to] ?? { result: "updated" };
    },
    saveTicketEvent: unused,
  };
  const draft: DraftService = {
    saveDraft: async (text, ticketId, jobId, missingInformation, sources) => {
      calls.push(["saveDraft", text, ticketId, jobId, missingInformation, sources]);
      return saveDraft;
    },
    getDraft: unused,
    findDraftForJob: async (ticketId, jobId) => {
      calls.push(["findDraft", ticketId, jobId]);
      return existingDraft;
    },
  };
  const process = createTicketProcessor({
    ticket,
    draft,
    generateDraft: async (record, aiServicePath) => {
      calls.push(["generate", record.ticket_id, aiServicePath]);
      return generateDraft(record);
    },
    aiServicePath: AI_URL,
  });
  return { calls, process };
};

const isUnrecoverable = (error: unknown) => error instanceof UnrecoverableError;
const isRetryable = (error: unknown) =>
  error instanceof Error && !(error instanceof UnrecoverableError);

describe("ticket processor", () => {
  it("moves a queued ticket to processing, saves the draft, then marks it draft_ready", async () => {
    const { calls, process } = setup();

    await process(fakeJob());

    assert.deepEqual(calls, [
      ["get"],
      ["update", "processing"],
      ["generate", TICKET_ID, AI_URL],
      [
        "saveDraft",
        "Your refund is on its way.",
        TICKET_ID,
        TICKET_ID,
        ["order 1234 delivery date"],
        ["refund-policy#1"],
      ],
      ["update", "draft_ready"],
    ]);
  });

  it("continues a ticket left processing by an earlier attempt", async () => {
    const { calls, process } = setup({ status: "processing" });

    await process(fakeJob({ attemptsMade: 2 }));

    assert.deepEqual(calls.map(([name, to]) => (to && name === "update" ? `update ${to}` : name)), [
      "get",
      "findDraft",
      "generate",
      "saveDraft",
      "update draft_ready",
    ]);
    assert.deepEqual(calls[1], ["findDraft", TICKET_ID, TICKET_ID]);
  });

  it("skips the AI call when an earlier attempt already saved this job's draft", async () => {
    const { calls, process } = setup({
      status: "processing",
      existingDraft: { result: "found", data: "draft-1" },
    });

    await process(fakeJob({ attemptsMade: 2 }));

    assert.deepEqual(calls, [
      ["get"],
      ["findDraft", TICKET_ID, TICKET_ID],
      ["update", "draft_ready"],
    ]);
  });

  it("retries without calling the AI service when the saved draft cannot be checked", async () => {
    const { calls, process } = setup({
      status: "processing",
      existingDraft: { result: "failed" },
    });

    await assert.rejects(process(fakeJob({ attemptsMade: 2 })), isRetryable);
    assert.equal(calls.some(([name]) => name === "generate"), false);
  });

  it("does not look for a saved draft on the first attempt", async () => {
    const { calls, process } = setup({ status: "queued" });

    await process(fakeJob());

    assert.equal(calls.some(([name]) => name === "findDraft"), false);
  });

  it("does nothing for a ticket that is already draft_ready", async () => {
    const { calls, process } = setup({ status: "draft_ready" });

    await process(fakeJob());

    assert.deepEqual(calls, [["get"]]);
  });

  it("finishes the job when an earlier attempt already saved its draft", async () => {
    const { calls, process } = setup({
      status: "processing",
      saveDraft: { result: "duplicate" },
    });

    await process(fakeJob({ attemptsMade: 2 }));

    assert.deepEqual(calls.at(-1), ["update", "draft_ready"]);
  });

  for (const status of ["received", "failed"] as const) {
    it(`fails without retrying for a ticket that is ${status}`, async () => {
      const { calls, process } = setup({ status });

      await assert.rejects(process(fakeJob()), isUnrecoverable);
      assert.deepEqual(calls, [["get"]]);
    });
  }

  it("fails without retrying or touching the db for a ticket id that is not a uuid", async () => {
    const { calls, process } = setup();

    await assert.rejects(process(fakeJob({ ticketId: "not-a-uuid" })), isUnrecoverable);
    assert.deepEqual(calls, []);
  });

  it("fails without retrying when the ticket does not exist", async () => {
    const { process } = setup({ get: { result: "not_found" } });

    await assert.rejects(process(fakeJob()), (error: Error) =>
      isUnrecoverable(error) && /Ticket not found/.test(error.message),
    );
  });

  it("retries when the ticket cannot be read", async () => {
    const { process } = setup({ get: { result: "failed" } });

    await assert.rejects(process(fakeJob()), isRetryable);
  });

  it("retries when another writer changed the status first", async () => {
    const { calls, process } = setup({ updates: { processing: { result: "conflict" } } });

    await assert.rejects(process(fakeJob()), isRetryable);
    assert.equal(calls.some(([name]) => name === "generate"), false);
  });

  it("retries without saving a draft when generating the draft fails", async () => {
    const { calls, process } = setup({
      generateDraft: async () => {
        throw new Error("AI service unavailable");
      },
    });

    await assert.rejects(process(fakeJob()), /AI service unavailable/);
    assert.equal(calls.some(([name]) => name === "saveDraft"), false);
    assert.deepEqual(calls.at(-1), ["generate", TICKET_ID, AI_URL]);
  });

  it("retries without marking draft_ready when the draft cannot be saved", async () => {
    const { calls, process } = setup({ saveDraft: { result: "failed" } });

    await assert.rejects(process(fakeJob()), isRetryable);
    assert.deepEqual(calls.at(-1)?.[0], "saveDraft");
  });

  it("fails without retrying when the ticket was deleted before the draft was saved", async () => {
    const { process } = setup({ saveDraft: { result: "foreign_key_violation" } });

    await assert.rejects(process(fakeJob()), isUnrecoverable);
  });

  it("retries when the ticket cannot be marked draft_ready", async () => {
    const { process } = setup({ updates: { draft_ready: { result: "failed" } } });

    await assert.rejects(process(fakeJob()), isRetryable);
  });
});

describe("isFinalFailure", () => {
  it("is false while attempts remain", () => {
    assert.equal(isFinalFailure(fakeJob({ attemptsMade: 4, attempts: 5 }), new Error("x")), false);
  });

  it("is true on the last attempt", () => {
    assert.equal(isFinalFailure(fakeJob({ attemptsMade: 5, attempts: 5 }), new Error("x")), true);
  });

  it("is true for an unrecoverable error on the first attempt", () => {
    assert.equal(
      isFinalFailure(fakeJob({ attemptsMade: 1, attempts: 5 }), new UnrecoverableError("x")),
      true,
    );
  });
});

describe("failure handler", () => {
  const recordingTicket = (result: Result<never> = { result: "updated" }) => {
    const updates: unknown[][] = [];
    const events: unknown[] = [];
    const ticket: Pick<TicketService, "updateTicket" | "saveTicketEvent"> = {
      updateTicket: async (status, ticketId, details) => {
        updates.push([status, ticketId, details]);
        return result;
      },
      saveTicketEvent: async (event) => {
        events.push(event);
        return { result: "created" };
      },
    };
    return { updates, events, onFailed: createFailureHandler(ticket) };
  };

  it("leaves the ticket alone when the job will be retried", async (t) => {
    const logs = captureLogs(t);
    const { updates, onFailed } = recordingTicket();

    await onFailed(fakeJob({ attemptsMade: 2 }), new Error("Database error"));

    assert.deepEqual(updates, []);
    const warnings = entriesAt(logs, "warn");
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0]?.ticketId, TICKET_ID);
    assert.equal(warnings[0]?.attempt, 2);
    assert.equal(warnings[0]?.errorMessage, "Database error");
  });

  it("marks the ticket failed with the error after the last attempt", async (t) => {
    captureLogs(t);
    const { updates, onFailed } = recordingTicket();

    await onFailed(fakeJob({ attemptsMade: 5 }), new Error("AI service unavailable"));

    assert.deepEqual(updates, [
      [
        "failed",
        TICKET_ID,
        { attempt: 5, errorName: "Error", errorMessage: "AI service unavailable" },
      ],
    ]);
  });

  it("marks the ticket failed straight away for an unrecoverable error", async (t) => {
    captureLogs(t);
    const { updates, onFailed } = recordingTicket();

    await onFailed(fakeJob({ attemptsMade: 1 }), new UnrecoverableError("Ticket not found"));

    assert.equal(updates.length, 1);
    assert.equal(updates[0]?.[0], "failed");
  });

  it("logs when the ticket cannot be marked failed", async (t) => {
    const logs = captureLogs(t);
    const { onFailed } = recordingTicket({ result: "invalid_status" });

    await onFailed(fakeJob({ attemptsMade: 5 }), new Error("x"));

    const entry = entriesAt(logs, "error").find(
      (line) => line.message === "could not mark ticket failed",
    );
    assert.equal(entry?.result, "invalid_status");
  });

  it("ignores a failure event without a job", async () => {
    const { updates, onFailed } = recordingTicket();

    await onFailed(undefined, new Error("x"));

    assert.deepEqual(updates, []);
  });
});

describe("GenerateDraft", () => {
  // Stub AI service; each test sets how it answers
  let respond: (res: ServerResponse) => void;
  let received: { method?: string; url?: string; body: unknown }[];
  const server = createServer(async (req: IncomingMessage, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    received.push({ method: req.method, url: req.url, body: JSON.parse(raw) });
    respond(res);
  });
  let baseUrl: string;

  const reply = (status: number, body: unknown) => (res: ServerResponse) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };

  const record = {
    ticket_id: TICKET_ID,
    subject: "Refund",
    message: "Please refund order 1234",
  } as TicketRecord;

  before(async () => {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(() => {
    server.closeAllConnections();
    server.close();
  });

  beforeEach(() => {
    received = [];
    respond = reply(200, {
      result: "success",
      data: "Your refund is on its way.",
      missing_information: [],
      sources: ["refund-policy#1"],
      message: null,
    });
  });

  it("posts the ticket to the AI service and returns the draft", async () => {
    assert.deepEqual(await GenerateDraft(record, baseUrl), {
      draft: "Your refund is on its way.",
      missingInformation: [],
      sources: ["refund-policy#1"],
    });
    assert.deepEqual(received, [
      {
        method: "POST",
        url: "/ai-service",
        body: { ticketId: TICKET_ID, subject: "Refund", message: "Please refund order 1234" },
      },
    ]);
  });

  it("returns what the knowledge base did not cover", async () => {
    respond = reply(200, {
      result: "success",
      data: "We will check and get back to you.",
      missing_information: ["international shipping to Canada"],
    });

    assert.deepEqual(await GenerateDraft(record, baseUrl), {
      draft: "We will check and get back to you.",
      missingInformation: ["international shipping to Canada"],
      sources: [],
    });
  });

  it("treats a response without sources as no sources (ai-service that predates sources)", async () => {
    respond = reply(200, {
      result: "success",
      data: "Your refund is on its way.",
      missing_information: [],
      message: null,
    });

    assert.deepEqual(await GenerateDraft(record, baseUrl), {
      draft: "Your refund is on its way.",
      missingInformation: [],
      sources: [],
    });
  });

  it("retries when the AI service asks for a retry", async () => {
    respond = reply(200, { result: "retry", data: null, missing_information: [], message: "Gemini rate limit (429)" });

    await assert.rejects(GenerateDraft(record, baseUrl), (error) =>
      isRetryable(error) && /asked to retry: Gemini rate limit \(429\)/.test((error as Error).message),
    );
  });

  for (const [name, body] of [
    ["an error result", { result: "error", data: null, missing_information: [] }],
    ["an error result that still has text", { result: "error", data: "Sorry, try later", missing_information: [] }],
    ["a success result without data", { result: "success", data: null, missing_information: [] }],
    ["an empty draft", { result: "success", data: "", missing_information: [] }],
    ["a blank draft", { result: "success", data: "   ", missing_information: [] }],
    ["a draft that is not a string", { result: "success", data: 42, missing_information: [] }],
    ["a body without a result", { draft: "hi" }],
    ["an unknown result", { result: "result", data: "hi", missing_information: [] }],
    ["a draft without missing_information", { result: "success", data: "hi" }],
    ["missing_information that is not a list", { result: "success", data: "hi", missing_information: "Canada" }],
    ["missing_information with a non-string item", { result: "success", data: "hi", missing_information: [42] }],
    ["sources that is not a list", { result: "success", data: "hi", missing_information: [], sources: "refund-policy#1" }],
    ["sources with a non-string item", { result: "success", data: "hi", missing_information: [], sources: [1] }],
    ["a null body", null],
  ] as const) {
    it(`fails without retrying for ${name}`, async () => {
      respond = reply(200, body);
      await assert.rejects(GenerateDraft(record, baseUrl), isUnrecoverable);
    });
  }

  it("fails without retrying for a body that is not JSON", async () => {
    respond = (res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<html>proxy error</html>");
    };
    await assert.rejects(GenerateDraft(record, baseUrl), isUnrecoverable);
  });

  for (const status of [400, 404, 422]) {
    it(`fails without retrying for status ${status}`, async () => {
      respond = reply(status, { detail: "rejected" });
      await assert.rejects(GenerateDraft(record, baseUrl), (error) =>
        isUnrecoverable(error) && (error as Error).message.includes(String(status)),
      );
    });
  }

  for (const status of [429, 500, 503]) {
    it(`retries for status ${status}`, async () => {
      respond = reply(status, { detail: "busy" });
      await assert.rejects(GenerateDraft(record, baseUrl), (error) =>
        isRetryable(error) && (error as Error).message === `AI service error ${status}`,
      );
    });
  }

  it("gives up after the given timeout and retries", async () => {
    respond = () => {}; // never answers

    const started = Date.now();
    await assert.rejects(GenerateDraft(record, baseUrl, 200), (error) =>
      isRetryable(error) && /AI service unreachable: ECONNABORTED/.test((error as Error).message),
    );
    assert.ok(Date.now() - started < 2_000);
  });

  it("retries when the AI service cannot be reached", async () => {
    // Nothing listens on port 1
    await assert.rejects(GenerateDraft(record, "http://127.0.0.1:1"), (error) =>
      isRetryable(error) && /AI service unreachable: ECONNREFUSED/.test((error as Error).message),
    );
  });
});
