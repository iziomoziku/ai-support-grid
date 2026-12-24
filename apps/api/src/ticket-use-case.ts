import type { Database } from "./db.ts";
import { v4 as uuidv4, validate } from "uuid";
import { errorCode } from "./config.ts";
import {
  Allowed_Transitions,
  validTicketsStatuses,
  type CustomerRequest,
  type Result,
  type ResultType,
  type TicketEventRecord,
  type TicketRecord,
  type TicketStatus,
} from "./types.ts";
import { PgError } from "./draft-use-case.ts";
import { logger } from "./logger.ts";

interface CanUpdateResult {
  canUpdate: boolean;
  result: ResultType;
  message: string;
  currentStatus?: TicketStatus;
}

export class Ticket {
  private db: Pick<Database, "save" | "get" | "update">;
  constructor(db: Pick<Database, "save" | "get" | "update">) {
    this.db = db;
  }

  async saveTicket(
    ticket: CustomerRequest,
  ): Promise<Result<{ ticketId: string }>> {
    const { email, subject, message, provider_message_id } = ticket;
    const ticketId = uuidv4();

    const query =
      "insert into tickets (email, subject, message, ticket_id, provider_message_id) values ($1, $2, $3, $4, $5)";
    const values = [email, subject, message, ticketId, provider_message_id];
    try {
      await this.db.save(query, values);
      return { result: "created", data: { ticketId } };
    } catch (error) {
      const code = errorCode(error);
      if (code === PgError.UNIQUE_VIOLATION) {
        return { result: "duplicate" };
      }
      logger.error("error adding ticket to db", { ticketId, code });
      return { result: "failed" };
    }
  }

  async getTicket(ticketId: string): Promise<Result<TicketRecord>> {
    const query = "select * from tickets where ticket_id = $1";
    try {
      const { rows } = await this.db.get(query, [ticketId]);
      const ticket = rows[0];
      if (!ticket) {
        return { result: "not_found" };
      }
      return { result: "found", data: ticket };
    } catch (error) {
      logger.error("error getting ticket from db", {
        ticketId,
        code: errorCode(error),
      });
      return { result: "failed" };
    }
  }

  async updateTicket(
    status: TicketStatus,
    ticketId: string,
    details?: Record<string, unknown>,
  ): Promise<Result<never>> {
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
        result: check.result,
        message: check.message,
      };
    }

    const query = `
    with updated_ticket as (
      update tickets set status = $1, updated_at = now() where ticket_id = $2 and status = $3 returning ticket_id
    )
      insert into ticket_events (ticket_id, event_type, from_status, to_status, details)
      select ticket_id, 'status_changed', $3, $1, $4::jsonb from updated_ticket;
    `;

    try {
      const result = await this.db.update(query, [
        status,
        ticketId,
        check.currentStatus,
        details || null,
      ]);
      if (result.rowCount === 0) {
        return {
          result: "conflict",
          message: `ticket is no longer ${check.currentStatus}`,
        };
      }
      logger.info("ticket status changed", {
        ticketId,
        from: check.currentStatus,
        to: status,
      });
      return { result: "updated" };
    } catch (error) {
      logger.error("error updating ticket from db", {
        ticketId,
        to: status,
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

    if (ticket.result !== "found") {
      return {
        canUpdate: false,
        result: ticket.result,
        message: "",
      };
    }

    const currentStatus = ticket.data?.status as TicketStatus;
    if (Allowed_Transitions[currentStatus].includes(status)) {
      return {
        canUpdate: true,
        message: "",
        result: "found",
        currentStatus,
      };
    } else {
      return {
        canUpdate: false,
        result: "invalid_status",
        message: `${status} status can only transition to ${Allowed_Transitions[currentStatus].join(", ")}`,
      };
    }
  }

  async saveTicketEvent(event: TicketEventRecord): Promise<Result<never>> {
    const { ticket_id, event_type, from_status, to_status, details } = event;
    if (!validate(ticket_id) || !ticket_id) {
      return {
        result: "invalid_ticket_id",
      };
    }

    const query = `
    
        insert into ticket_events (ticket_id, event_type, from_status, to_status, details)
        values ($1, $2, $3, $4, $5)

    `;

    try {
      await this.db.save(query, [
        ticket_id,
        event_type,
        from_status,
        to_status,
        details,
      ]);
      return { result: "created" };
    } catch (error) {
      logger.error("error adding ticket event to db - error", {
        ticket_id,
        event_type,
        error: error,
      });
      return { result: "failed" };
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
