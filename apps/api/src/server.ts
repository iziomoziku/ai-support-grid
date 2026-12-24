import { existsSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "./app.ts";
import { checkDependency, requireEnv } from "./config.ts";
import { db } from "./db.ts";
import { Draft } from "./draft-use-case.ts";
import { createRedisClient, waitForRedis } from "./redis.ts";
import { Ticket } from "./ticket-use-case.ts";
import { createQueue } from "./queue.ts";
import { SubmitTicket } from "./submit-ticket-use-case.ts";
import { TicketQueries } from "./ticket-queries.ts";
import { logger } from "./logger.ts";

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port <= 0) {
  throw new Error("PORT must be a positive integer");
}

const redis = createRedisClient(requireEnv("REDIS_URL"), 3);
const queueName = requireEnv("BULLMQ_QUEUE_NAME");

try {
  await Promise.all([
    checkDependency("redis", waitForRedis(redis)),
    checkDependency("postgres", db.ping()),
  ]);
} catch {
  process.exit(1);
}

const queue = createQueue(redis, queueName);
queue.on("error", (error) =>
  logger.error("queue error", { errorMessage: error.message }),
);

const ticket = new Ticket(db);
const useCases = {
  ticket,
  draft: new Draft(db),
  submit: new SubmitTicket(ticket, queue),
  queries: new TicketQueries(db),
};

const requeueStuckTickets = () => {};

const webDir = join(import.meta.dirname, "../../web/dist");
if (!existsSync(join(webDir, "index.html"))) {
  logger.warn("web UI not built: run `npm run build` in apps/web", { webDir });
}

const app = createApp(useCases, { webDir });

const server = app.listen(port, (error) => {
  if (error) {
    throw error;
  }
  logger.info("api listening", { port });
});

const shutdown = async (signal: string) => {
  logger.info("shutting down", { signal });
  server.close();
  await queue.close();
  await Promise.allSettled([redis.quit(), db.close()]);
  process.exit(0);
};

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));
