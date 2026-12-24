import { AsyncLocalStorage } from "node:async_hooks";
import pino, { type DestinationStream, type Logger } from "pino";

// One JSON object per line (pino), with the same fields as the AI service's
// logs: level, time, service, message, then any extra fields.
// Never put customer text (email, subject, message, draft) in fields.

type Fields = Record<string, unknown>;

// Fields added to every line logged inside `fn`, including lines from code it
// calls that knows nothing about them. The worker uses this to tag every line
// of a job with its ticketId.
const context = new AsyncLocalStorage<Fields>();

export const withLogContext = <T>(fields: Fields, fn: () => T): T =>
  context.run({ ...context.getStore(), ...fields }, fn);

let service = "api";
let destination: DestinationStream | undefined;

const build = (): Logger =>
  pino(
    {
      level: process.env.LOG_LEVEL ?? "info",
      base: { service },
      messageKey: "message",
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      serializers: { error: pino.stdSerializers.err },
      // A copy: pino merges each line's fields into the object mixin returns
      mixin: () => ({ ...context.getStore() }),
    },
    // Synchronous, so lines written just before process.exit are not lost
    destination ?? pino.destination({ dest: 1, sync: true }),
  );

let instance = build();

// Called once at startup by each process (the API and the worker share this code)
export const setLogService = (name: string) => {
  service = name;
  instance = build();
};

// Sends lines somewhere other than stdout, or back to stdout when called
// without a stream. Used by tests; also re-reads LOG_LEVEL.
export const setLogDestination = (stream?: DestinationStream) => {
  destination = stream;
  instance = build();
};

export const logger = {
  debug: (message: string, fields: Fields = {}) => instance.debug(fields, message),
  info: (message: string, fields: Fields = {}) => instance.info(fields, message),
  warn: (message: string, fields: Fields = {}) => instance.warn(fields, message),
  error: (message: string, fields: Fields = {}) => instance.error(fields, message),
};
