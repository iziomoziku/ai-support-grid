import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { QueryResult } from "pg";
import { Draft } from "./draft-use-case.ts";

const TICKET_ID = "3f1c2a4e-8b7d-4c6e-9a1b-2d3e4f5a6b7c";
const DRAFT_ID = "9b2e7c1d-4a5f-4e3b-8c6d-1f2a3b4c5d6e";
const JOB_ID = "job-1";
const DRAFT_TEXT = "Hi, your refund for order 1234 is on its way.";

const unused = async (): Promise<never> => {
  throw new Error("not expected in this test");
};

const dbError = (code: string) =>
  Object.assign(new Error("db failure"), { code });

const rowsResult = (rows: unknown[]) =>
  ({ rows, rowCount: rows.length }) as QueryResult;

describe("Draft.saveDraft", () => {
  it("inserts the draft for the ticket and returns the new draft id", async () => {
    const saved: unknown[][] = [];
    const draft = new Draft({
      save: async (query, values) => {
        saved.push([query, values]);
        return rowsResult([{ draft_id: DRAFT_ID }]);
      },
      get: unused,
      update: unused,
    });

    const result = await draft.saveDraft(DRAFT_TEXT, TICKET_ID, JOB_ID);

    assert.deepEqual(result, { result: "created", data: DRAFT_ID });
    assert.equal(saved.length, 1);
    assert.match(String(saved[0]?.[0]), /returning draft_id/);
    assert.match(String(saved[0]?.[0]), /on conflict \(ticket_id, job_id\) do nothing/);
    assert.deepEqual(saved[0]?.[1], [TICKET_ID, DRAFT_TEXT, JOB_ID, [], []]);
  });

  it("saves what the knowledge base did not cover alongside the draft", async () => {
    const saved: unknown[][] = [];
    const draft = new Draft({
      save: async (query, values) => {
        saved.push([query, values]);
        return rowsResult([{ draft_id: DRAFT_ID }]);
      },
      get: unused,
      update: unused,
    });

    await draft.saveDraft(DRAFT_TEXT, TICKET_ID, JOB_ID, ["international shipping"]);

    assert.match(String(saved[0]?.[0]), /missing_information/);
    assert.deepEqual(saved[0]?.[1], [TICKET_ID, DRAFT_TEXT, JOB_ID, ["international shipping"], []]);
  });

  it("saves the knowledge base sources the draft relied on", async () => {
    const saved: unknown[][] = [];
    const draft = new Draft({
      save: async (query, values) => {
        saved.push([query, values]);
        return rowsResult([{ draft_id: DRAFT_ID }]);
      },
      get: unused,
      update: unused,
    });

    await draft.saveDraft(DRAFT_TEXT, TICKET_ID, JOB_ID, [], ["refund-policy#1", "refund-policy#2"]);

    assert.match(String(saved[0]?.[0]), /sources/);
    assert.deepEqual(saved[0]?.[1], [TICKET_ID, DRAFT_TEXT, JOB_ID, [], ["refund-policy#1", "refund-policy#2"]]);
  });

  it("reports a duplicate when this job already saved a draft for the ticket", async () => {
    const draft = new Draft({
      save: async () => rowsResult([]),
      get: unused,
      update: unused,
    });

    const result = await draft.saveDraft(DRAFT_TEXT, TICKET_ID, JOB_ID);

    assert.deepEqual(result, { result: "duplicate" });
  });

  it("rejects a ticket id that is not a uuid without touching the db", async () => {
    const draft = new Draft({ save: unused, get: unused, update: unused });

    const result = await draft.saveDraft(DRAFT_TEXT, "not-a-uuid", JOB_ID);

    assert.deepEqual(result, { result: "invalid_ticket_id" });
  });

  it("reports a foreign key violation when the ticket does not exist", async (t) => {
    const logError = t.mock.method(console, "error", () => {});
    const draft = new Draft({
      save: async () => {
        throw dbError("23503");
      },
      get: unused,
      update: unused,
    });

    const result = await draft.saveDraft(DRAFT_TEXT, TICKET_ID, JOB_ID);

    assert.deepEqual(result, { result: "foreign_key_violation" });
    assert.equal(logError.mock.callCount(), 0);
  });

  it("reports failure and logs only the error code when the insert fails", async (t) => {
    const logError = t.mock.method(console, "error", () => {});
    const draft = new Draft({
      save: async () => {
        throw dbError("57P01");
      },
      get: unused,
      update: unused,
    });

    const result = await draft.saveDraft(DRAFT_TEXT, TICKET_ID, JOB_ID);

    assert.deepEqual(result, { result: "failed" });
    const logged = JSON.stringify(logError.mock.calls[0]?.arguments);
    assert.match(logged, /57P01/);
    assert.doesNotMatch(logged, /refund for order/);
  });
});

describe("Draft.getDraft", () => {
  it("queries by id with a parameter and returns the draft text", async () => {
    const queries: unknown[][] = [];
    const draft = new Draft({
      save: unused,
      get: async (query, values) => {
        queries.push([query, values]);
        return rowsResult([{ draft: DRAFT_TEXT }]);
      },
      update: unused,
    });

    const result = await draft.getDraft(DRAFT_ID);

    assert.deepEqual(result, { result: "found", data: DRAFT_TEXT });
    assert.doesNotMatch(String(queries[0]?.[0]), new RegExp(DRAFT_ID));
    assert.deepEqual(queries[0]?.[1], [DRAFT_ID]);
  });

  it("rejects a draft id that is not a uuid without touching the db", async () => {
    const draft = new Draft({ save: unused, get: unused, update: unused });

    const result = await draft.getDraft("not-a-uuid");

    assert.deepEqual(result, { result: "invalid_draft_id" });
  });

  it("reports not_found when no row matches", async () => {
    const draft = new Draft({
      save: unused,
      get: async () => rowsResult([]),
      update: unused,
    });

    const result = await draft.getDraft(DRAFT_ID);

    assert.deepEqual(result, { result: "not_found" });
  });

  it("reports failure and logs only the error code when the query fails", async (t) => {
    const logError = t.mock.method(console, "error", () => {});
    const draft = new Draft({
      save: unused,
      get: async () => {
        throw dbError("57P01");
      },
      update: unused,
    });

    const result = await draft.getDraft(DRAFT_ID);

    assert.deepEqual(result, { result: "failed" });
    assert.match(JSON.stringify(logError.mock.calls[0]?.arguments), /57P01/);
  });
});

describe("Draft.findDraftForJob", () => {
  it("looks up the draft by ticket and job with parameters", async () => {
    const queries: unknown[][] = [];
    const draft = new Draft({
      save: unused,
      get: async (query, values) => {
        queries.push([query, values]);
        return rowsResult([{ draft_id: DRAFT_ID }]);
      },
      update: unused,
    });

    const result = await draft.findDraftForJob(TICKET_ID, JOB_ID);

    assert.deepEqual(result, { result: "found", data: DRAFT_ID });
    assert.match(String(queries[0]?.[0]), /where ticket_id = \$1 and job_id = \$2/);
    assert.deepEqual(queries[0]?.[1], [TICKET_ID, JOB_ID]);
  });

  it("reports not_found when the job has not saved a draft", async () => {
    const draft = new Draft({
      save: unused,
      get: async () => rowsResult([]),
      update: unused,
    });

    assert.deepEqual(await draft.findDraftForJob(TICKET_ID, JOB_ID), { result: "not_found" });
  });

  it("rejects a ticket id that is not a uuid without touching the db", async () => {
    const draft = new Draft({ save: unused, get: unused, update: unused });

    assert.deepEqual(await draft.findDraftForJob("not-a-uuid", JOB_ID), {
      result: "invalid_ticket_id",
    });
  });

  it("reports failure and logs only the error code when the query fails", async (t) => {
    const logError = t.mock.method(console, "error", () => {});
    const draft = new Draft({
      save: unused,
      get: async () => {
        throw dbError("57P01");
      },
      update: unused,
    });

    assert.deepEqual(await draft.findDraftForJob(TICKET_ID, JOB_ID), { result: "failed" });
    assert.match(JSON.stringify(logError.mock.calls[0]?.arguments), /57P01/);
  });
});
