import { Worker } from "bullmq";
import { logger, setLogService } from "./logger.ts";
import { checkDependency, requireEnv, requirePositiveInt } from "./config.ts";
import { db } from "./db.ts";
import { Draft } from "./draft-use-case.ts";
import {
  createFailureHandler,
  createTicketProcessor,
  GenerateDraft,
} from "./process-ticket.ts";
import type { TicketJobData } from "./queue.ts";
import { createRedisClient, waitForRedis } from "./redis.ts";
import { Ticket } from "./ticket-use-case.ts";

setLogService("worker");

const queueName = requireEnv("BULLMQ_QUEUE_NAME");
const concurrency = requirePositiveInt("WORKER_CONCURRENCY");
const aiServicePath = requireEnv("AI_SERVICE");
const aiServiceTimeoutMs = requirePositiveInt("AI_SERVICE_TIMEOUT_MS");
const redis = createRedisClient(requireEnv("REDIS_URL"), null);

try {
  await Promise.all([
    checkDependency("redis", waitForRedis(redis)),
    checkDependency("postgres", db.ping()),
  ]);
} catch {
  process.exit(1);
}

const ticket = new Ticket(db);
const worker = new Worker<TicketJobData>(
  queueName,
  createTicketProcessor({
    ticket,
    draft: new Draft(db),
    generateDraft: (record, path) =>
      GenerateDraft(record, path, aiServiceTimeoutMs),
    aiServicePath,
  }),
  { connection: redis, concurrency },
);

worker.on("ready", () =>
  logger.info("worker ready", { queue: queueName, concurrency }),
);
worker.on("failed", createFailureHandler(ticket));
worker.on("error", (error) =>
  logger.error("worker error", { errorMessage: error.message }),
);

const shutdown = async (signal: string) => {
  logger.info("shutting down", { signal });
  await worker.close();
  await Promise.allSettled([redis.quit(), db.close()]);
  process.exit(0);
};

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));
