import { validate } from "uuid";
import { errorCode } from "./config.ts";
import type { Database } from "./db.ts";
import type { Result } from "./types.ts";

export const PgError = {
  FOREIGN_KEY_VIOLATION: "23503",
  UNIQUE_VIOLATION: "23505",
} as const;

export class Draft {
  private db: Pick<Database, "save" | "get" | "update">;
  constructor(db: Pick<Database, "save" | "get" | "update">) {
    this.db = db;
  }

  async saveDraft(draft: string, ticketId: string): Promise<Result<string>> {
    if (!validate(ticketId) || !ticketId) {
      return {
        result: "invalid_ticket_id",
      };
    }
    const query =
      "insert into drafts (ticket_id, draft) values ($1, $2) returning draft_id";
    const values = [ticketId, draft];

    try {
      const { rows } = await this.db.save(query, values);
      const draft = rows[0];
      return { result: "created", data: draft.draft_id };
    } catch (error) {
      const code = errorCode(error);
      if (code === PgError.FOREIGN_KEY_VIOLATION) {
        return { result: "foreign_key_violation" };
      }
      console.error("error adding draft to db", { code });
      return { result: "failed" };
    }
  }

  async getDraft(draftId: string): Promise<Result<string>> {
    if (!validate(draftId) || !draftId) {
      return {
        result: "invalid_draft_id",
      };
    }
    const query = "select draft from drafts where draft_id = $1";

    try {
      const { rows } = await this.db.get(query, [draftId]);
      const draft = rows[0];
      if (!draft) {
        return { result: "not_found" };
      }
      return { result: "found", data: draft.draft };
    } catch (error) {
      console.error("error getting draft from db", { code: errorCode(error) });
      return { result: "failed" };
    }
  }
}
