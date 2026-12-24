import type { TestContext } from "node:test";
import { setLogDestination } from "./logger.ts";

export type LogEntry = Record<string, unknown> & {
  level: string;
  message: string;
};

// Test helper: collects every log line written during the test, parsed, and
// keeps them off the terminal. Captures all levels, whatever LOG_LEVEL says.
export const captureLogs = (t: TestContext) => {
  const entries: LogEntry[] = [];
  const level = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = "debug";
  setLogDestination({ write: (line: string) => void entries.push(JSON.parse(line)) });
  t.after(() => {
    if (level === undefined) delete process.env.LOG_LEVEL;
    else process.env.LOG_LEVEL = level;
    setLogDestination();
  });
  return entries;
};

export const entriesAt = (entries: LogEntry[], level: string) =>
  entries.filter((entry) => entry.level === level);
