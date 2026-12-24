import type { Queue } from "bullmq";
import type { TicketJobData } from "./queue.ts";
import {
  TICKET_STATUSES_VALUES,
  type CustomerRequest,
  type Result,
  type TicketService,
} from "./types.ts";
import { logger } from "./logger.ts";

export class SubmitTicket {
  private ticket: TicketService;
  private queue: Pick<Queue<TicketJobData>, "add">;
  constructor(ticket: TicketService, queue: Pick<Queue<TicketJobData>, "add">) {
    this.ticket = ticket;
    this.queue = queue;
  }

  async execute(
    request: CustomerRequest,
  ): Promise<Result<{ ticketId: string }>> {
    const saved = await this.ticket.saveTicket(request);
    if (saved.result !== "created" || !saved.data) {
      return saved;
    }
    const { ticketId } = saved.data;

    const queued = await this.ticket.updateTicket(
      TICKET_STATUSES_VALUES.queued,
      ticketId,
    );
    if (queued.result !== "updated") {
      logger.error("error marking ticket queued", {
        ticketId,
        result: queued.result,
      });
      return { result: "failed" };
    }

    try {
      await this.queue.add(
        `ticket-id-${ticketId}`,
        { ticketId },
        {
          jobId: ticketId,
        },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error("error adding to queue", { ticketId, message });
      const reverted = await this.ticket.updateTicket(
        TICKET_STATUSES_VALUES.received,
        ticketId,
        { reason: "enqueue_failed", errorMessage: message },
      );
      if (reverted.result !== "updated") {
        logger.error("error reverting ticket to received", {
          ticketId,
          result: reverted.result,
        });
      }
      return { result: "queue_error", data: { ticketId } };
    }

    logger.info("ticket queued", { ticketId });
    return { result: "created", data: { ticketId } };
  }
}
