import { type Request, type Response } from "express";
import { validate } from "uuid";
import { bodyParser } from "./parse-body.ts";
import type {
  CustomerRequest,
  SubmitTicketService,
  TicketService,
} from "./types.ts";

export class Controller {
  private ticket: TicketService;
  private submit: SubmitTicketService;
  constructor(ticket: TicketService, submit: SubmitTicketService) {
    this.ticket = ticket;
    this.submit = submit;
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

    const { result, data } = await this.submit.execute(customerRequest);

    if (result === "duplicate") {
      return res.status(409).json({
        error: "Conflict",
        message: "a ticket already exists for this provider_message_id",
      });
    }

    if (result === "queue_error") {
      return res.status(500).json({
        message: "could not process ticket, please try again",
      });
    }

    if (result !== "created" || !data) {
      return res.status(500).json({
        message: "could not save ticket, please try again",
      });
    }

    return res.status(201).json({
      message: "email received",
      ticketId: data.ticketId,
    });
  };

  executeGet = async (req: Request, res: Response) => {
    const { ticketId } = req.query;
    if (typeof ticketId !== "string" || !validate(ticketId)) {
      return res.status(400).json({
        error: "Bad Request",
        message: "ticketId must be a uuid",
      });
    }

    const { result, data } = await this.ticket.getTicket(ticketId);

    if (result === "not_found") {
      return res.status(404).json({
        message: "ticket not found",
      });
    }

    if (result !== "found") {
      return res.status(500).json({
        message: "could not get ticket, please try again",
      });
    }

    return res.status(200).json(data);
  };
}
