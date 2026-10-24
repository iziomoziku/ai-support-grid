import type { Draft } from "./draft-use-case.ts";
import type { Ticket } from "./ticket-use-case.ts";

export interface CustomerRequest {
  email: string;
  subject: string;
  message: string;
  provider_message_id: string;
}

export const TICKET_STATUSES_VALUES = {
  received: "received",
  processing: "processing",
  draft_ready: "draft_ready",
  queued: "queued",
  failed: "failed",
} as const;

export const validTicketsStatuses = Object.values(TICKET_STATUSES_VALUES);

export type TicketStatus =
  (typeof TICKET_STATUSES_VALUES)[keyof typeof TICKET_STATUSES_VALUES];

export const Allowed_Transitions = {
  received: [TICKET_STATUSES_VALUES.queued] as TicketStatus[],
  queued: [TICKET_STATUSES_VALUES.processing] as TicketStatus[],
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

export type SaveTicketResult =
  | { outcome: "created"; ticketId: string }
  | { outcome: "duplicate" }
  | { outcome: "failed" };

export type GetTicketResult =
  | { outcome: "found"; ticket: TicketRecord }
  | { outcome: "not_found" }
  | { outcome: "failed" };

export type UpdateTicketResult =
  | "updated"
  | "not_found"
  | "invalid_status"
  | "failed"
  | "conflict"
  | "found"
  | "invalid_ticket_id";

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
  | "invalid_ticket_id";

export interface Result<T> {
  result: ResultType;
  message?: string;
  data?: T;
}

export type TicketService = Pick<
  Ticket,
  "saveTicket" | "getTicket" | "updateTicket"
>;

export type DraftService = Pick<Draft, "saveDraft" | "getDraft">;

export type EventType =
  | "status_changed"
  | "processing_failed"
  | "draft_created";
