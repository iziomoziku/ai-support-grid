import type { Database } from "./db.ts";
import { v4 as uuidv4 } from "uuid";
import type { CustomerRequest } from "./types.ts";

export class Ticket {
  private db: Pick<Database, "save">;
  constructor(db: Pick<Database, "save">) {
    this.db = db;
  }

  async saveTicket(ticket: CustomerRequest) {
    const { email, subject, message } = ticket;
    const ticketId = uuidv4();

    const query =
      "insert into tickets (email, subject, message, ticket_id) values ($1, $2, $3, $4)";
    const values = [email, subject, message, ticketId];
    try {
      await this.db.save(query, values);
      return ticketId;
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      console.error("error adding ticket to db", { code });
      return undefined;
    }
  }
}
