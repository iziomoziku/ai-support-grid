import type { TicketDetail, TicketStatus } from "./api.ts";

// What each part of the system does, in the order a ticket passes through it.
export const STAGES = [
  { id: "api", name: "API", tech: "Express", description: "Checks the email and turns away duplicates." },
  { id: "database", name: "Database", tech: "PostgreSQL", description: "Saves the ticket before anything else happens." },
  { id: "queue", name: "Queue", tech: "BullMQ · Redis", description: "Holds the job until a worker is free." },
  { id: "worker", name: "Worker", tech: "Node.js", description: "Runs the job and retries it with backoff." },
  { id: "ai", name: "AI service", tech: "FastAPI · pgvector · Gemini", description: "Finds matching policies and writes a reply that cites them." },
  { id: "draft", name: "Saved draft", tech: "PostgreSQL", description: "Stored with its sources. Nothing is sent to the customer." },
] as const;

export type StageId = (typeof STAGES)[number]["id"];
export type StageState = "done" | "active" | "waiting" | "failed";

const ORDER: StageId[] = STAGES.map((stage) => stage.id);

// The stages working on a ticket in each unfinished status
const ACTIVE: Record<Exclude<TicketStatus, "draft_ready" | "failed">, StageId[]> = {
  received: ["database"],
  queued: ["queue"],
  processing: ["worker", "ai"],
};

const lastEventTo = (detail: TicketDetail, status: TicketStatus) =>
  detail.events.findLast((event) => event.to_status === status);

export interface Failure {
  stage: StageId;
  message: string | null;
  attempts: number | null;
}

// Where a failed ticket stopped, based on the status it failed from
export const findFailure = (detail: TicketDetail): Failure | null => {
  if (detail.ticket.status !== "failed") return null;
  const event = lastEventTo(detail, "failed");
  const message = typeof event?.details?.errorMessage === "string" ? event.details.errorMessage : null;
  const attempts = typeof event?.details?.attempt === "number" ? event.details.attempt : null;
  const stage: StageId =
    event?.from_status === "received"
      ? "database"
      : event?.from_status === "queued"
        ? "queue"
        : message?.startsWith("AI service")
          ? "ai"
          : "worker";
  return { stage, message, attempts };
};

export const stageStates = (detail: TicketDetail): Record<StageId, StageState> => {
  const { status } = detail.ticket;
  const states = {} as Record<StageId, StageState>;

  if (status === "draft_ready") {
    for (const id of ORDER) states[id] = "done";
    return states;
  }

  const failure = findFailure(detail);
  const current = failure ? [failure.stage] : ACTIVE[status as keyof typeof ACTIVE];
  const first = ORDER.indexOf(current[0] ?? "api");
  ORDER.forEach((id, index) => {
    if (current.includes(id)) states[id] = failure ? "failed" : "active";
    else states[id] = index < first ? "done" : "waiting";
  });
  return states;
};

export interface Timing {
  label: string;
  ms: number | null;
  live: boolean;
}

// How long each part of the trip took. A part still in progress counts up to now.
export const timings = (detail: TicketDetail, now: number): Timing[] => {
  const { status } = detail.ticket;
  const at = (to: TicketStatus) => {
    const event = lastEventTo(detail, to);
    return event ? Date.parse(event.created_at) : null;
  };
  const span = (from: number | null, to: number | null) =>
    from === null || to === null ? null : Math.max(0, to - from);

  const created = Date.parse(detail.ticket.created_at);
  const queued = at("queued");
  const processing = at("processing");
  const end = at("draft_ready") ?? at("failed");
  const finished = status === "draft_ready" || status === "failed";

  return [
    { label: "Saved and queued", ms: span(created, queued), live: false },
    {
      label: "Waited in queue",
      ms: span(queued, processing ?? (status === "queued" ? now : null)),
      live: status === "queued",
    },
    {
      label: status === "failed" ? "Worker and AI, until failure" : "Retrieved and drafted",
      ms: span(processing, end ?? (status === "processing" ? now : null)),
      live: status === "processing",
    },
    { label: "Total", ms: span(created, finished ? end : now), live: !finished },
  ];
};
