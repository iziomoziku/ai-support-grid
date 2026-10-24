import { type Request, type Response } from "express";
import { bodyParser } from "./parse-body.ts";
import type { CustomerRequest, TicketService } from "./types.ts";

export class Controller {
  private ticket: TicketService;
  constructor(ticket: TicketService) {
    this.ticket = ticket;
  }

  execute = async (req: Request, res: Response) => {
    if (!req.body) {
      return res.status(400).json({
        error: "Bad Request",
        message: "invalid info",
      });
    }
    const customerRequest = req.body as CustomerRequest;
    const { isError, message } = bodyParser(customerRequest);
    if (isError)
      return res.status(400).json({
        error: "Bad Request",
        message: message,
      });

    const result = await this.ticket.saveTicket(customerRequest);

    if (result.outcome === "duplicate") {
      return res.status(409).json({
        error: "Conflict",
        message: "a ticket already exists for this provider_message_id",
      });
    }

    if (result.outcome === "failed") {
      return res.status(500).json({
        message: "could not save ticket, please try again",
      });
    }

    return res.status(201).json({
      message: "email received",
      ticketId: result.ticketId,
    });
  };
}
