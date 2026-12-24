import { logger } from "./logger.ts";

export const requireEnv = (name: string) => {
  const value = process.env[name];
  if (!value) {
    throw new Error(`missing environment variable ${name}`);
  }
  return value;
};

export const errorCode = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "UNKNOWN";
};

export const checkDependency = (name: string, ready: Promise<void>) =>
  ready.catch((error) => {
    logger.error(`startup failed: ${name} unreachable`, {
      code: errorCode(error),
    });
    throw error;
  });

export const requirePositiveInt = (name: string) => {
  const value = Number(requireEnv(name));
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
};
