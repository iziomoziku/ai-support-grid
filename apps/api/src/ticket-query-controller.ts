import { type Request, type Response } from "express";
import type { TicketQueryService } from "./types.ts";

export class TicketQueryController {
  private queries: TicketQueryService;
  constructor(queries: TicketQueryService) {
    this.queries = queries;
  }

  list = async (req: Request, res: Response) => {
    const { result, data } = await this.queries.listTickets();
    if (result !== "found" || !data) {
      return res.status(500).json({
        message: "could not list tickets, please try again",
      });
    }
    return res.status(200).json({ tickets: data });
  };

  detail = async (req: Request<{ ticketId: string }>, res: Response) => {
    const { result, data } = await this.queries.getTicketDetail(
      req.params.ticketId,
    );

    if (result === "invalid_ticket_id") {
      return res.status(400).json({
        error: "Bad Request",
        message: "ticketId must be a uuid",
      });
    }

    if (result === "not_found") {
      return res.status(404).json({ message: "ticket not found" });
    }

    if (result !== "found" || !data) {
      return res.status(500).json({
        message: "could not get ticket, please try again",
      });
    }

    return res.status(200).json(data);
  };
}
