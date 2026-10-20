import { Pool } from "pg";

const requireEnv = (name: string) => {
  const value = process.env[name];
  if (!value) {
    throw new Error(`missing environment variable ${name}`);
  }
  return value;
};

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
  }

  async save(query: string, values: any[]) {
    try {
      await this.pool.query(query, values);
    } catch (error) {
      throw error;
    }
  }
}

export const db = new Database();
