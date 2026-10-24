import { createApp } from "./app.ts";
import { errorCode, requireEnv } from "./config.ts";
import { db } from "./db.ts";
import { Draft } from "./draft-use-case.ts";
import { createRedisClient, waitForRedis } from "./redis.ts";
import { Ticket } from "./ticket-use-case.ts";

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port <= 0) {
  throw new Error("PORT must be a positive integer");
}

const redis = createRedisClient(requireEnv("REDIS_URL"));

const checkDependency = (name: string, ready: Promise<void>) =>
  ready.catch((error) => {
    console.error(`startup failed: ${name} unreachable`, {
      code: errorCode(error),
    });
    throw error;
  });

try {
  await Promise.all([
    checkDependency("redis", waitForRedis(redis)),
    checkDependency("postgres", db.ping()),
  ]);
} catch {
  process.exit(1);
}

const useCases = {
  ticket: new Ticket(db),
  draft: new Draft(db),
};

const app = createApp(useCases);

const server = app.listen(port, (error) => {
  if (error) {
    throw error;
  }
  console.log(`api listening on port ${port}`);
});

const shutdown = async (signal: string) => {
  console.log(`${signal} received, shutting down`);
  server.close();
  await Promise.allSettled([redis.quit(), db.close()]);
  process.exit(0);
};

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));
