import { Pool } from "pg";
import { errorCode, requireEnv } from "./config.ts";
import { logger } from "./logger.ts";

export class Database {
  private pool: Pool;

  constructor() {
    this.pool = new Pool({
      user: requireEnv("DB_USER"),
      host: requireEnv("DB_HOST"),
      database: requireEnv("DB_NAME"),
      password: requireEnv("DB_PASSWORD"),
      port: Number(requireEnv("DB_PORT")),
    });
    this.pool.on("error", (error) =>
      logger.error("postgres idle client error", { code: errorCode(error) }),
    );
  }

  async ping() {
    await this.pool.query("select 1");
    logger.info("database up");
  }

  async save(query: string, values: any[]) {
    return await this.pool.query(query, values);
  }

  async get(query: string, values: unknown[] = []) {
    return await this.pool.query(query, values);
  }

  async update(query: string, values: unknown[] = []) {
    return await this.pool.query(query, values);
  }

  async close() {
    await this.pool.end();
  }
}

export const db = new Database();
