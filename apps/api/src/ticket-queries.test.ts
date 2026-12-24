import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { TicketQueries } from "./ticket-queries.ts";
import { captureLogs } from "./log-capture.ts";

const ticketId = "3f1c8a52-7a55-4f0e-9b39-0a5b7c1d2e3f";

const ticketRow = {
  ticket_id: ticketId,
  email: "customer@example.com",
  subject: "Refund",
  message: "Please refund my order",
  status: "draft_ready",
  created_at: new Date("2026-12-20T10:00:00Z"),
  updated_at: new Date("2026-12-20T10:00:05Z"),
};

const draftRow = {
  draft_id: "8d2b6c1e-0f7a-4c55-9a3e-1b2c3d4e5f60",
  draft: "You can return it within 30 days.",
  missing_information: [],
  sources: ["refund-policy#2", "refund-policy#9", "refund-policy#1"],
  review_status: "pending",
  created_at: new Date("2026-12-20T10:00:04Z"),
};

// Answers each query by the table it reads, and records every query
const fakeDb = (tables: {
  tickets?: unknown[];
  ticket_events?: unknown[];
  drafts?: unknown[];
  kb_chunks?: unknown[];
}) => {
  const queries: { query: string; values: unknown[] }[] = [];
  const db = {
    get: async (query: string, values: unknown[] = []) => {
      queries.push({ query, values });
      const table = (["kb_chunks", "ticket_events", "drafts", "tickets"] as const).find(
        (name) => query.includes(`from ${name}`),
      );
      if (!table) throw new Error(`unexpected query: ${query}`);
      return { rows: tables[table] ?? [] } as never;
    },
  };
  return { db, queries };
};

describe("TicketQueries.getTicketDetail", () => {
  it("rejects an id that is not a uuid without querying", async () => {
    const { db, queries } = fakeDb({});

    const result = await new TicketQueries(db).getTicketDetail("not-a-uuid");

    assert.deepEqual(result, { result: "invalid_ticket_id" });
    assert.equal(queries.length, 0);
  });

  it("reports an unknown ticket", async () => {
    const { db } = fakeDb({ tickets: [] });

    const result = await new TicketQueries(db).getTicketDetail(ticketId);

    assert.deepEqual(result, { result: "not_found" });
  });

  it("returns a ticket without a draft", async () => {
    const { db, queries } = fakeDb({ tickets: [ticketRow] });

    const result = await new TicketQueries(db).getTicketDetail(ticketId);

    assert.equal(result.result, "found");
    assert.equal(result.data?.draft, null);
    assert.ok(!queries.some(({ query }) => query.includes("from kb_chunks")));
  });

  it("returns the cited sources in the draft's order, keeping labels it cannot find", async () => {
    const { db } = fakeDb({
      tickets: [ticketRow],
      drafts: [draftRow],
      kb_chunks: [
        { label: "refund-policy#1", title: "Refund & Return Policy", section: "Standard Return Window", content: "30 days." },
        { label: "refund-policy#2", title: "Refund & Return Policy", section: "Condition Requirements", content: "Original packaging." },
      ],
    });

    const result = await new TicketQueries(db).getTicketDetail(ticketId);

    assert.deepEqual(
      result.data?.draft?.sources.map((source) => [source.label, source.section]),
      [
        ["refund-policy#2", "Condition Requirements"],
        ["refund-policy#9", null],
        ["refund-policy#1", "Standard Return Window"],
      ],
    );
  });

  it("reports a database error", async (t) => {
    captureLogs(t);
    const db = {
      get: async () => {
        throw Object.assign(new Error("connection refused"), { code: "ECONNREFUSED" });
      },
    };

    const result = await new TicketQueries(db).getTicketDetail(ticketId);

    assert.deepEqual(result, { result: "failed" });
  });
});

describe("TicketQueries.listTickets", () => {
  it("returns the rows newest first, limited", async () => {
    const { db, queries } = fakeDb({ tickets: [ticketRow] });

    const result = await new TicketQueries(db).listTickets(10);

    assert.equal(result.result, "found");
    assert.equal(result.data?.length, 1);
    assert.match(queries[0]?.query ?? "", /order by created_at desc/);
    assert.equal(queries[0]?.values[0], 10);
  });
});
