import { type Request, type Response } from "express";
import { v4 as uuidv4 } from "uuid";
import type { DraftService } from "./types.ts";
import { logger } from "./logger.ts";

export class DraftController {
  private draft: DraftService;
  constructor(draft: DraftService) {
    this.draft = draft;
  }

  execute = async (req: Request, res: Response) => {
    const { draft, ticket_id } = req.body;

    const result = await this.draft.saveDraft(
      draft,
      ticket_id,
      `manual-${uuidv4()}`,
    );

    logger.info("manual draft saved", { ticketId: ticket_id, result: result.result });

    return res.status(200).json(result);
  };
}
