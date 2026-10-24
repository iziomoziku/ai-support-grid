import type { Database } from "./db.ts";
import { v4 as uuidv4, validate } from "uuid";
import { errorCode } from "./config.ts";
import {
  Allowed_Transitions,
  validTicketsStatuses,
  type CustomerRequest,
  type GetTicketResult,
  type Result,
  type SaveTicketResult,
  type TicketStatus,
  type UpdateTicketResult,
} from "./types.ts";
import { PgError } from "./draft-use-case.ts";
import { Queue } from "bullmq";

interface CanUpdateResult {
  canUpdate: boolean;
  outcome: UpdateTicketResult;
  message: string;
  currentStatus?: TicketStatus;
}

export class Ticket {
  private db: Pick<Database, "save" | "get" | "update">;
  private queue: Queue;
  constructor(db: Pick<Database, "save" | "get" | "update">) {
    this.db = db;
    this.queue = new Queue("queue");
  }

  async saveTicket(ticket: CustomerRequest): Promise<SaveTicketResult> {
    const { email, subject, message, provider_message_id } = ticket;
    const ticketId = uuidv4();

    const query =
      "insert into tickets (email, subject, message, ticket_id, provider_message_id) values ($1, $2, $3, $4, $5)";
    const values = [email, subject, message, ticketId, provider_message_id];
    try {
      await this.db.save(query, values);
      await this.queue.add(`ticket-id-${ticketId}`, { ticketId: ticketId });
      await this.updateTicket("queued", ticketId);
      return { outcome: "created", ticketId };
    } catch (error) {
      const code = errorCode(error);
      if (code === PgError.UNIQUE_VIOLATION) {
        return { outcome: "duplicate" };
      }
      console.error("error adding ticket to db", { code });
      return { outcome: "failed" };
    }
  }

  async getTicket(ticketId: string): Promise<GetTicketResult> {
    const query = "select * from tickets where ticket_id = $1";
    try {
      const { rows } = await this.db.get(query, [ticketId]);
      const ticket = rows[0];
      if (!ticket) {
        return { outcome: "not_found" };
      }
      return { outcome: "found", ticket };
    } catch (error) {
      console.error("error getting ticket from db", { code: errorCode(error) });
      return { outcome: "failed" };
    }
  }

  async updateTicket(
    status: TicketStatus,
    ticketId: string,
  ): Promise<Result<any>> {
    if (!validTicketsStatuses.includes(status) || !status) {
      return {
        result: "invalid_status",
        message: `${status} has to be one of ${validTicketsStatuses.join(", ")}`,
      };
    }

    if (!validate(ticketId) || !ticketId) {
      return {
        result: "invalid_ticket_id",
      };
    }

    const check = await this.canUpdateStatus(status, ticketId);
    if (!check.canUpdate) {
      return {
        result: check.outcome,
        message: check.message,
      };
    }

    const query = `
    with updated_ticket as (
      update tickets set status = $1, updated_at = now() where ticket_id = $2 and status = $3 returning ticket_id
    )
      insert into ticket_events (ticket_id, event_type, from_status, to_status)
      select ticket_id, 'status_changed', $3, $1 from updated_ticket;
    `;

    try {
      const result = await this.db.update(query, [
        status,
        ticketId,
        check.currentStatus,
      ]);
      if (result.rowCount === 0) {
        return {
          result: "conflict",
          message: `ticket is no longer ${check.currentStatus}`,
        };
      }
      return { result: "updated" };
    } catch (error) {
      console.error("error updating ticket from db", {
        code: errorCode(error),
      });
      return { result: "failed" };
    }
  }

  private async canUpdateStatus(
    status: TicketStatus,
    ticketId: string,
  ): Promise<CanUpdateResult> {
    const ticket = await this.getTicket(ticketId);

    if (ticket.outcome !== "found") {
      return {
        canUpdate: false,
        outcome: ticket.outcome,
        message: "",
      };
    }

    const currentStatus = ticket.ticket.status;
    if (Allowed_Transitions[currentStatus].includes(status)) {
      return {
        canUpdate: true,
        message: "",
        outcome: "found",
        currentStatus,
      };
    } else {
      return {
        canUpdate: false,
        outcome: "invalid_status",
        message: `${status} status can only transition to ${Allowed_Transitions[currentStatus].join(", ")}`,
      };
    }
  }

  validateTicketStatus(status: TicketStatus) {
    if (!validTicketsStatuses.includes(status) || !status) {
      return {
        isError: true,
        result: "invalid_status",
        message: `${status} has to be one of ${validTicketsStatuses.join(", ")}`,
      };
    }

    return {
      isError: false,
      result: "",
    };
  }
}
