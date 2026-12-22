// Types and calls for the Express API. The shapes match apps/api/src/ticket-queries.ts.

export type TicketStatus = "received" | "queued" | "processing" | "draft_ready" | "failed";

export interface TicketSummary {
  ticket_id: string;
  email: string;
  subject: string;
  preview: string;
  status: TicketStatus;
  created_at: string;
  updated_at: string;
}

export interface TicketEvent {
  event_type: string;
  from_status: TicketStatus | null;
  to_status: TicketStatus | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

export interface DraftSource {
  label: string;
  title: string | null;
  section: string | null;
  content: string | null;
}

export interface Draft {
  draft_id: string;
  draft: string;
  missing_information: string[];
  sources: DraftSource[];
  review_status: string;
  created_at: string;
}

export interface TicketDetail {
  ticket: {
    ticket_id: string;
    email: string;
    subject: string;
    message: string;
    status: TicketStatus;
    created_at: string;
    updated_at: string;
  };
  events: TicketEvent[];
  draft: Draft | null;
}

export interface NewEmail {
  email: string;
  subject: string;
  message: string;
  provider_message_id: string;
}

export type SubmitResult =
  | { kind: "created"; ticketId: string }
  | { kind: "duplicate" }
  | { kind: "invalid"; message: string }
  | { kind: "server_error" }
  | { kind: "unreachable" };

const getJson = async <T>(url: string, signal?: AbortSignal): Promise<T | null> => {
  const response = await fetch(url, { signal });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return (await response.json()) as T;
};

export const listTickets = async (signal?: AbortSignal) => {
  const body = await getJson<{ tickets: TicketSummary[] }>("/tickets", signal);
  if (!body) throw new Error("/tickets is missing");
  return body.tickets;
};

// Resolves to null when the ticket does not exist
export const getTicket = (ticketId: string, signal?: AbortSignal) =>
  getJson<TicketDetail>(`/tickets/${encodeURIComponent(ticketId)}`, signal);

export const submitEmail = async (email: NewEmail): Promise<SubmitResult> => {
  let response: Response;
  let body: { ticketId?: string; message?: string } | null;
  try {
    response = await fetch("/tickets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(email),
    });
    body = await response.json().catch(() => null);
  } catch {
    return { kind: "unreachable" };
  }

  if (response.status === 201 && body?.ticketId) {
    return { kind: "created", ticketId: body.ticketId };
  }
  if (response.status === 409) return { kind: "duplicate" };
  if (response.status === 400) {
    return { kind: "invalid", message: body?.message ?? "invalid request" };
  }
  return { kind: "server_error" };
};
