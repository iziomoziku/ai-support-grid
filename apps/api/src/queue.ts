import type { Redis } from "ioredis";
import { Queue, type DefaultJobOptions } from "bullmq";

export interface TicketJobData {
  ticketId: string;
}

export const DEFAULT_JOB_OPTIONS: DefaultJobOptions = {
  attempts: 5,
  backoff: { type: "exponential", delay: 1000 },
  removeOnComplete: { age: 3600, count: 1000 },
  removeOnFail: { age: 7 * 24 * 3600 },
};

export const createQueue = (
  connection: Redis,
  name: string,
  defaultJobOptions = DEFAULT_JOB_OPTIONS,
) => new Queue<TicketJobData>(name, { connection, defaultJobOptions });
