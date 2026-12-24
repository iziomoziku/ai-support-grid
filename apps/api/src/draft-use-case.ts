import { validate } from "uuid";
import { errorCode } from "./config.ts";
import type { Database } from "./db.ts";
import type { Result } from "./types.ts";
import { logger } from "./logger.ts";

export const PgError = {
  FOREIGN_KEY_VIOLATION: "23503",
  UNIQUE_VIOLATION: "23505",
} as const;

export class Draft {
  private db: Pick<Database, "save" | "get" | "update">;
  constructor(db: Pick<Database, "save" | "get" | "update">) {
    this.db = db;
  }

  async saveDraft(
    draft: string,
    ticketId: string,
    job_id: string,
    missingInformation: string[] = [],
    sources: string[] = [],
  ): Promise<Result<string>> {
    if (!validate(ticketId) || !ticketId) {
      return {
        result: "invalid_ticket_id",
      };
    }
    const query =
      "insert into drafts (ticket_id, draft, job_id, missing_information, sources) values ($1, $2, $3, $4, $5) on conflict (ticket_id, job_id) do nothing returning draft_id";
    const values = [ticketId, draft, job_id, missingInformation, sources];

    try {
      const { rows } = await this.db.save(query, values);
      if (rows.length >= 1) {
        const draft = rows[0];
        return { result: "created", data: draft.draft_id };
      }
      return { result: "duplicate" };
    } catch (error) {
      const code = errorCode(error);
      if (code === PgError.FOREIGN_KEY_VIOLATION) {
        return { result: "foreign_key_violation" };
      }
      logger.error("error adding draft to db", { ticketId, code });
      return { result: "failed" };
    }
  }

  async findDraftForJob(
    ticketId: string,
    jobId: string,
  ): Promise<Result<string>> {
    if (!validate(ticketId) || !ticketId) {
      return { result: "invalid_ticket_id" };
    }
    const query =
      "select draft_id from drafts where ticket_id = $1 and job_id = $2";

    try {
      const { rows } = await this.db.get(query, [ticketId, jobId]);
      const draft = rows[0];
      if (!draft) {
        return { result: "not_found" };
      }
      return { result: "found", data: draft.draft_id };
    } catch (error) {
      logger.error("error finding draft for job", {
        ticketId,
        code: errorCode(error),
      });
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
      logger.error("error getting draft from db", {
        draftId,
        code: errorCode(error),
      });
      return { result: "failed" };
    }
  }
}
