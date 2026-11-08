import { fileURLToPath } from "node:url";
import pg from "pg";
import { runner } from "node-pg-migrate";
import { requireEnv } from "../src/config.ts";

export const MIGRATIONS_DIR = fileURLToPath(
  new URL("../migrations", import.meta.url),
);

export const createTestDatabase = async (name: string) => {
  if (!name.endsWith("_test")) {
    throw new Error(
      `refusing to use ${name}: test database name must end with _test`,
    );
  }

  const connection = {
    user: requireEnv("DB_USER"),
    host: requireEnv("DB_HOST"),
    password: requireEnv("DB_PASSWORD"),
    port: Number(requireEnv("DB_PORT")),
  };

  const admin = new pg.Client({
    ...connection,
    database: requireEnv("DB_NAME"),
  });
  await admin.connect();
  const ident = admin.escapeIdentifier(name);
  await admin.query(`drop database if exists ${ident} with (force)`);
  await admin.query(`create database ${ident}`);
  await admin.end();

  await runner({
    databaseUrl: { ...connection, database: name },
    dir: MIGRATIONS_DIR,
    direction: "up",
    migrationsTable: "pgmigrations",
    log: () => {},
  });

  process.env.DB_NAME = name;
};
