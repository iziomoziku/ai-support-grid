import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MAX_STARTUP_ATTEMPTS, redisRetryDelay } from "./redis.ts";

describe("redisRetryDelay", () => {
  it("retries with a growing delay during startup", () => {
    assert.equal(redisRetryDelay(1, false), 200);
    assert.equal(redisRetryDelay(MAX_STARTUP_ATTEMPTS, false), 1000);
  });

  it("gives up after the startup attempt limit if it never connected", () => {
    assert.equal(redisRetryDelay(MAX_STARTUP_ATTEMPTS + 1, false), null);
  });

  it("keeps retrying after a previous successful connection", () => {
    assert.equal(redisRetryDelay(MAX_STARTUP_ATTEMPTS + 1, true), 1200);
    assert.equal(redisRetryDelay(1_000, true), 2000);
  });
});
