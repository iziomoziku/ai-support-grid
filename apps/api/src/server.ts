import { createApp } from "./app.ts";
import { db } from "./db.ts";
import { Ticket } from "./ticket-use-case.ts";

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port <= 0) {
  throw new Error("PORT must be a positive integer");
}

const ticket = new Ticket(db);
const app = createApp((customerRequest) => ticket.saveTicket(customerRequest));

app.listen(port, (error) => {
  if (error) {
    throw error;
  }
  console.log(`api listening on port ${port}`);
});
