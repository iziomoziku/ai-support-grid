import { Worker } from "bullmq";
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
  console.log(`worker ready on queue ${queueName}, concurrency ${concurrency}`),
);
worker.on("failed", createFailureHandler(ticket));
worker.on("error", (error) =>
  console.error("worker error", { message: error.message }),
);

const shutdown = async (signal: string) => {
  console.log(`${signal} received, shutting down`);
  await worker.close();
  await Promise.allSettled([redis.quit(), db.close()]);
  process.exit(0);
};

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));
