import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { TicketDetail, TicketEvent, TicketStatus } from "./api.ts";
import { findFailure, stageStates, timings } from "./pipeline.ts";

const start = Date.parse("2026-12-20T10:00:00.000Z");
const at = (ms: number) => new Date(start + ms).toISOString();

const event = (from: TicketStatus, to: TicketStatus, ms: number, details: TicketEvent["details"] = null): TicketEvent => ({
  event_type: "status_changed",
  from_status: from,
  to_status: to,
  details,
  created_at: at(ms),
});

const ticket = (status: TicketStatus, events: TicketEvent[]): TicketDetail => ({
  ticket: {
    ticket_id: "3f1c8a52-7a55-4f0e-9b39-0a5b7c1d2e3f",
    email: "dana@example.com",
    subject: "Refund",
    message: "Please refund my lamp",
    status,
    created_at: at(0),
    updated_at: at(0),
  },
  events,
  draft: null,
});

describe("stageStates", () => {
  it("marks the queue active while a ticket waits", () => {
    const states = stageStates(ticket("queued", [event("received", "queued", 20)]));
    assert.deepEqual(states, {
      api: "done",
      database: "done",
      queue: "active",
      worker: "waiting",
      ai: "waiting",
      draft: "waiting",
    });
  });

  it("marks the worker and AI service active while drafting", () => {
    const states = stageStates(ticket("processing", []));
    assert.equal(states.queue, "done");
    assert.equal(states.worker, "active");
    assert.equal(states.ai, "active");
    assert.equal(states.draft, "waiting");
  });

  it("marks every stage done when the draft is ready", () => {
    const states = stageStates(ticket("draft_ready", []));
    assert.ok(Object.values(states).every((state) => state === "done"));
  });

  it("marks the AI service failed when the worker could not reach it", () => {
    const detail = ticket("failed", [
      event("received", "queued", 20),
      event("queued", "processing", 40),
      event("processing", "failed", 9000, { attempt: 5, errorMessage: "AI service unreachable: ECONNREFUSED" }),
    ]);
    assert.deepEqual(findFailure(detail), {
      stage: "ai",
      message: "AI service unreachable: ECONNREFUSED",
      attempts: 5,
    });
    const states = stageStates(detail);
    assert.equal(states.worker, "done");
    assert.equal(states.ai, "failed");
    assert.equal(states.draft, "waiting");
  });

  it("blames the worker for other processing failures", () => {
    const detail = ticket("failed", [
      event("processing", "failed", 100, { errorMessage: "Database error processing ticket" }),
    ]);
    assert.equal(findFailure(detail)?.stage, "worker");
  });
});

describe("timings", () => {
  it("measures each part of a finished trip", () => {
    const detail = ticket("draft_ready", [
      event("received", "queued", 20),
      event("queued", "processing", 1220),
      event("processing", "draft_ready", 7220),
    ]);
    assert.deepEqual(
      timings(detail, start + 60_000).map(({ ms, live }) => [ms, live]),
      [
        [20, false],
        [1200, false],
        [6000, false],
        [7220, false],
      ],
    );
  });

  it("counts the current part up to now", () => {
    const detail = ticket("processing", [
      event("received", "queued", 20),
      event("queued", "processing", 520),
    ]);
    assert.deepEqual(
      timings(detail, start + 3520).map(({ ms, live }) => [ms, live]),
      [
        [20, false],
        [500, false],
        [3000, true],
        [3520, true],
      ],
    );
  });

  it("leaves parts that have not started empty", () => {
    const detail = ticket("received", []);
    assert.deepEqual(
      timings(detail, start + 100).map(({ ms }) => ms),
      [null, null, null, 100],
    );
  });
});
