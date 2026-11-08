import { Redis } from "ioredis";
import { errorCode } from "./config.ts";

export const MAX_STARTUP_ATTEMPTS = 5;
const MAX_RETRY_DELAY_MS = 2000;

export const redisRetryDelay = (attempt: number, hasConnected: boolean) => {
  if (!hasConnected && attempt > MAX_STARTUP_ATTEMPTS) {
    return null;
  }
  return Math.min(attempt * 200, MAX_RETRY_DELAY_MS);
};

export const createRedisClient = (
  url: string,
  maxRetriesPerRequest: number | null,
) => {
  let hasConnected = false;

  const client = new Redis(url, {
    maxRetriesPerRequest,
    retryStrategy: (attempt) => redisRetryDelay(attempt, hasConnected),
  });

  client.on("ready", () => {
    hasConnected = true;
    console.log("redis ready");
  });
  client.on("error", (error) =>
    console.error("redis error", { code: errorCode(error) }),
  );
  client.on("reconnecting", (delay: number) =>
    console.log(`redis reconnecting in ${delay}ms`),
  );

  return client;
};

export const waitForRedis = (client: Redis) =>
  new Promise<void>((resolve, reject) => {
    let lastError: unknown = new Error("redis connection closed");
    const recordError = (error: unknown) => {
      lastError = error;
    };

    client.on("error", recordError);
    client.once("ready", () => {
      client.off("error", recordError);
      resolve();
    });
    client.once("end", () => reject(lastError));
  });
