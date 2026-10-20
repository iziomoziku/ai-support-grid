import { type Request, type Response } from "express";
import { bodyParser } from "./parse-body.ts";
import type { CustomerRequest, SaveTicket } from "./types.ts";

export class Controller {
  private saveTicket: SaveTicket;
  constructor(saveTicket: SaveTicket) {
    this.saveTicket = saveTicket;
  }

  // Arrow function so `this` stays bound when Express calls it as a plain route handler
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

    const ticketId = await this.saveTicket(customerRequest);

    if (!ticketId) {
      return res.status(500).json({
        message: "could not save ticket, please try again",
      });
    }

    return res.status(201).json({
      message: "email received",
      ticketId,
    });
  };
}
