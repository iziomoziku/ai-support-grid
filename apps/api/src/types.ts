import type { Draft } from "./draft-use-case.ts";
import type { SubmitTicket } from "./submit-ticket-use-case.ts";
import type { Ticket as TicketUseCase } from "./ticket-use-case.ts";
import type { TicketQueries } from "./ticket-queries.ts";

export interface CustomerRequest {
  email: string;
  subject: string;
  message: string;
  provider_message_id: string;
}

export const TICKET_STATUSES_VALUES = {
  received: "received",
  queued: "queued",
  processing: "processing",
  draft_ready: "draft_ready",
  failed: "failed",
} as const;

export const validTicketsStatuses = Object.values(TICKET_STATUSES_VALUES);

export type TicketStatus =
  (typeof TICKET_STATUSES_VALUES)[keyof typeof TICKET_STATUSES_VALUES];

export const Allowed_Transitions = {
  received: [
    TICKET_STATUSES_VALUES.queued,
    TICKET_STATUSES_VALUES.failed,
  ] as TicketStatus[],
  queued: [
    TICKET_STATUSES_VALUES.processing,
    TICKET_STATUSES_VALUES.received,
    TICKET_STATUSES_VALUES.failed,
  ] as TicketStatus[],
  processing: [
    TICKET_STATUSES_VALUES.draft_ready,
    TICKET_STATUSES_VALUES.failed,
  ] as TicketStatus[],
  failed: [TICKET_STATUSES_VALUES.queued] as TicketStatus[],
  draft_ready: [] as TicketStatus[],
};

export interface TicketRecord {
  ticket_id: string;
  provider_message_id: string;
  email: string;
  subject: string;
  message: string;
  status: TicketStatus;
  created_at: Date;
  updated_at: Date;
}

export interface TicketEventRecord {
  ticket_id: string;
  event_type: string;
  from_status: string | null;
  to_status: string | null;
  details: Record<string, unknown>;
}

export type ResultType =
  | "updated"
  | "not_found"
  | "invalid_status"
  | "failed"
  | "conflict"
  | "found"
  | "created"
  | "foreign_key_violation"
  | "invalid_draft_id"
  | "duplicate"
  | "success"
  | "queue_error"
  | "invalid_ticket_id";

export interface Result<T> {
  result: ResultType;
  message?: string;
  data?: T;
}

export type TicketService = Pick<
  TicketUseCase,
  "saveTicket" | "getTicket" | "updateTicket" | "saveTicketEvent"
>;

export type DraftService = Pick<
  Draft,
  "saveDraft" | "getDraft" | "findDraftForJob"
>;

export type SubmitTicketService = Pick<SubmitTicket, "execute">;

export type TicketQueryService = Pick<
  TicketQueries,
  "listTickets" | "getTicketDetail"
>;

export type EventType =
  | "status_changed"
  | "processing_failed"
  | "draft_created";
