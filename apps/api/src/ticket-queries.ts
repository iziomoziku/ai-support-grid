import { validate } from "uuid";
import { errorCode } from "./config.ts";
import type { Database } from "./db.ts";
import type { Result, TicketStatus } from "./types.ts";
import { logger } from "./logger.ts";

// Read-only views of tickets for the web UI. Writes stay in ticket-use-case.ts.

export const TICKET_LIST_LIMIT = 50;
const PREVIEW_LENGTH = 160;

export interface TicketSummary {
  ticket_id: string;
  email: string;
  subject: string;
  preview: string;
  status: TicketStatus;
  created_at: Date;
  updated_at: Date;
}

export interface TicketEvent {
  event_type: string;
  from_status: TicketStatus | null;
  to_status: TicketStatus | null;
  details: Record<string, unknown> | null;
  created_at: Date;
}

// A knowledge base chunk the draft cited. title, section and content are null
// when the label no longer matches a chunk, for example after the knowledge
// base was edited and re-ingested.
export interface DraftSource {
  label: string;
  title: string | null;
  section: string | null;
  content: string | null;
}

export interface DraftDetail {
  draft_id: string;
  draft: string;
  missing_information: string[];
  sources: DraftSource[];
  review_status: string;
  created_at: Date;
}

export interface TicketDetail {
  ticket: {
    ticket_id: string;
    email: string;
    subject: string;
    message: string;
    status: TicketStatus;
    created_at: Date;
    updated_at: Date;
  };
  events: TicketEvent[];
  draft: DraftDetail | null;
}

type DraftRow = Omit<DraftDetail, "sources"> & { sources: string[] };

export class TicketQueries {
  private db: Pick<Database, "get">;
  constructor(db: Pick<Database, "get">) {
    this.db = db;
  }

  async listTickets(
    limit = TICKET_LIST_LIMIT,
  ): Promise<Result<TicketSummary[]>> {
    const query = `
      select ticket_id, email, subject, left(message, $2) as preview, status, created_at, updated_at
      from tickets
      order by created_at desc, ticket_id
      limit $1`;
    try {
      const { rows } = await this.db.get(query, [limit, PREVIEW_LENGTH]);
      return { result: "found", data: rows };
    } catch (error) {
      logger.error("error listing tickets", { code: errorCode(error) });
      return { result: "failed" };
    }
  }

  async getTicketDetail(ticketId: string): Promise<Result<TicketDetail>> {
    if (!validate(ticketId)) {
      return { result: "invalid_ticket_id" };
    }

    try {
      const { rows: tickets } = await this.db.get(
        "select ticket_id, email, subject, message, status, created_at, updated_at from tickets where ticket_id = $1",
        [ticketId],
      );
      const ticket = tickets[0];
      if (!ticket) {
        return { result: "not_found" };
      }

      const [{ rows: events }, { rows: drafts }] = await Promise.all([
        this.db.get(
          `select event_type, from_status, to_status, details, created_at
           from ticket_events where ticket_id = $1
           order by created_at, event_id`,
          [ticketId],
        ),
        this.db.get(
          `select draft_id, draft, missing_information, sources, review_status, created_at
           from drafts where ticket_id = $1
           order by created_at desc limit 1`,
          [ticketId],
        ),
      ]);

      const draft = drafts[0] as DraftRow | undefined;
      return {
        result: "found",
        data: {
          ticket,
          events,
          draft: draft
            ? { ...draft, sources: await this.resolveSources(draft.sources) }
            : null,
        },
      };
    } catch (error) {
      logger.error("error getting ticket detail", {
        ticketId,
        code: errorCode(error),
      });
      return { result: "failed" };
    }
  }

  private async resolveSources(labels: string[]): Promise<DraftSource[]> {
    if (labels.length === 0) return [];
    const { rows } = await this.db.get(
      `select chunk.document_id || '#' || chunk.chunk_index as label,
              document.title, chunk.section, chunk.content
       from kb_chunks chunk
       join kb_documents document on document.document_id = chunk.document_id
       where chunk.document_id || '#' || chunk.chunk_index = any($1::text[])`,
      [labels],
    );
    const byLabel = new Map<string, DraftSource>(
      rows.map((row) => [row.label, row]),
    );
    return labels.map(
      (label) =>
        byLabel.get(label) ?? {
          label,
          title: null,
          section: null,
          content: null,
        },
    );
  }
}
