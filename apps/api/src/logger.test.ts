import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { captureLogs } from "./log-capture.ts";
import { logger, setLogDestination, setLogService, withLogContext } from "./logger.ts";

afterEach(() => {
  setLogService("api");
});

describe("logger", () => {
  it("writes one JSON object per line with the shared fields", (t) => {
    const logs = captureLogs(t);

    logger.info("ticket queued", { ticketId: "t-1" });

    assert.equal(logs.length, 1);
    const [entry] = logs;
    assert.deepEqual(Object.keys(entry ?? {}).sort(), ["level", "message", "service", "ticketId", "time"]);
    assert.equal(entry?.level, "info");
    assert.equal(entry?.service, "api");
    assert.equal(entry?.message, "ticket queued");
    assert.equal(entry?.ticketId, "t-1");
    assert.ok(!Number.isNaN(Date.parse(String(entry?.time))));
  });

  it("labels each level by name", (t) => {
    const logs = captureLogs(t);

    logger.warn("slow");
    logger.error("broken");

    assert.deepEqual(logs.map((entry) => entry.level), ["warn", "error"]);
  });

  it("uses the service name set at startup", (t) => {
    const logs = captureLogs(t);
    setLogService("worker");

    logger.error("x");

    assert.equal(logs[0]?.service, "worker");
  });

  it("adds context fields to every line inside withLogContext, even after awaits", async (t) => {
    const logs = captureLogs(t);

    await withLogContext({ ticketId: "t-2", attempt: 1 }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      logger.error("inside", { code: "57P01" });
    });
    logger.error("outside");

    const [inside, outside] = logs;
    assert.equal(inside?.ticketId, "t-2");
    assert.equal(inside?.attempt, 1);
    assert.equal(inside?.code, "57P01");
    assert.equal(outside?.ticketId, undefined);
  });

  it("keeps one line's fields out of the next line in the same context", (t) => {
    const logs = captureLogs(t);

    withLogContext({ ticketId: "t-3" }, () => {
      logger.info("first", { from: "queued" });
      logger.info("second");
    });

    assert.equal(logs[0]?.from, "queued");
    assert.equal(logs[1]?.from, undefined);
    assert.equal(logs[1]?.ticketId, "t-3");
  });

  it("turns an error into its type, message, code and stack", (t) => {
    const logs = captureLogs(t);

    logger.error("failed", { error: Object.assign(new Error("refused"), { code: "ECONNREFUSED" }) });

    const error = logs[0]?.error as Record<string, unknown>;
    assert.equal(error.type, "Error");
    assert.equal(error.message, "refused");
    assert.equal(error.code, "ECONNREFUSED");
    assert.match(String(error.stack), /refused/);
  });

  it("skips lines below LOG_LEVEL", (t) => {
    const lines: string[] = [];
    const level = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = "warn";
    setLogDestination({ write: (line: string) => void lines.push(line) });
    t.after(() => {
      process.env.LOG_LEVEL = level;
      setLogDestination();
    });

    logger.info("hidden");
    logger.warn("shown");

    assert.equal(lines.length, 1);
    assert.match(lines[0] ?? "", /shown/);
  });
});
