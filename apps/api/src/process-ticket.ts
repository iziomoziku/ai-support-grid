import { tryCatch, UnrecoverableError, type Job } from "bullmq";
import { validate } from "uuid";
import type { TicketJobData } from "./queue.ts";
import {
  TICKET_STATUSES_VALUES,
  type DraftService,
  type ResultType,
  type TicketRecord,
  type TicketService,
} from "./types.ts";
import axios from "axios";
import { logger, withLogContext } from "./logger.ts";

type AIResultType = "error" | "success" | "retry";

type DraftResponse = {
  result: AIResultType;
  data: string | null;
  missing_information: string[];
  // Optional so this worker keeps working against an ai-service that predates sources.
  sources?: string[];
  message: string | null;
};

export type GeneratedDraft = {
  draft: string;
  missingInformation: string[];
  sources: string[];
};

export const DEFAULT_AI_SERVICE_TIMEOUT_MS = 60_000;

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

export type GenerateDraft = (
  ticket: TicketRecord,
  aiServicePath: string,
) => Promise<GeneratedDraft>;
export const GenerateDraft = async (
  ticket: TicketRecord,
  aiServicePath: string,
  timeoutMs = DEFAULT_AI_SERVICE_TIMEOUT_MS,
): Promise<GeneratedDraft> => {
  try {
    const { data } = await axios.post<DraftResponse>(
      `${aiServicePath}/ai-service`,
      {
        ticketId: ticket.ticket_id,
        subject: ticket.subject,
        message: ticket.message,
      },
      { timeout: timeoutMs },
    );

    if (!data || typeof data !== "object") {
      throw new UnrecoverableError(
        "AI service returned a body that is not JSON",
      );
    }

    if (data.result === "retry") {
      throw new Error(`AI service asked to retry: ${data.message}`);
    }

    if (data.result === "error") {
      throw new UnrecoverableError(`AI service failed: ${data.message}`);
    }

    if (data.result !== "success") {
      throw new UnrecoverableError(
        `AI service returned an unknown result: ${String(data.result)}`,
      );
    }

    if (typeof data.data !== "string" || data.data.trim().length === 0) {
      throw new UnrecoverableError("AI service returned an empty draft");
    }

    if (!isStringArray(data.missing_information)) {
      throw new UnrecoverableError(
        "AI service returned missing_information that is not a list of strings",
      );
    }

    // Missing sources = older ai-service: treat as none. Present but malformed = contract broken.
    const sources = data.sources ?? [];
    if (!isStringArray(sources)) {
      throw new UnrecoverableError(
        "AI service returned sources that is not a list of strings",
      );
    }

    return {
      draft: data.data,
      missingInformation: data.missing_information,
      sources,
    };
  } catch (error) {
    if (error instanceof UnrecoverableError) throw error;

    if (axios.isAxiosError(error)) {
      const status = error.response?.status;

      if (!status) {
        throw new Error(
          `AI service unreachable: ${error.code ?? error.message}`,
        );
      }

      if (status === 400 || status === 422) {
        throw new UnrecoverableError(
          `AI service rejected ticket (${status}): ${error.message}`,
        );
      }

      if (status === 429 || status >= 500) {
        throw new Error(`AI service error ${status}`);
      }

      throw new UnrecoverableError(`AI service returned ${status}`);
    }

    throw error;
  }
};

const failureMessages: Partial<Record<ResultType, string>> = {
  invalid_ticket_id: "Invalid ticket id",
  not_found: "Ticket not found",
  foreign_key_violation: "Ticket deleted before its draft was saved",
};

const ensure = (
  result: ResultType,
  expected: ResultType[],
  ticketId: string,
) => {
  if (expected.includes(result)) {
    return;
  }
  if (result === "failed") {
    throw new Error(`Database error processing ticket ${ticketId}`);
  }
  if (result === "conflict") {
    throw new Error(`Ticket ${ticketId} status changed during processing`);
  }
  throw new UnrecoverableError(
    `${failureMessages[result] ?? `Unexpected result ${result}`}: ${ticketId}`,
  );
};

export const createTicketProcessor = ({
  ticket,
  draft,
  generateDraft,
  aiServicePath,
}: {
  ticket: TicketService;
  draft: DraftService;
  generateDraft: GenerateDraft;
  aiServicePath: string;
}) => {
  const run = async (job: Job<TicketJobData>) => {
    const { ticketId } = job.data;
    if (!validate(ticketId)) {
      throw new UnrecoverableError(`Invalid ticket id: ${ticketId}`);
    }
    const startedAt = Date.now();

    const found = await ticket.getTicket(ticketId);
    ensure(found.result, ["found"], ticketId);
    const current = found.data as TicketRecord;
    logger.info("job started", { status: current.status });

    if (current.status === TICKET_STATUSES_VALUES.draft_ready) {
      logger.info("ticket already has a draft, nothing to do");
      return;
    }

    if (
      current.status === TICKET_STATUSES_VALUES.received ||
      current.status === TICKET_STATUSES_VALUES.failed
    ) {
      throw new UnrecoverableError(
        `Ticket ${ticketId} is ${current.status}, expected queued or processing`,
      );
    }

    if (current.status === TICKET_STATUSES_VALUES.queued) {
      const processing = await ticket.updateTicket(
        TICKET_STATUSES_VALUES.processing,
        ticketId,
      );
      ensure(processing.result, ["updated"], ticketId);
    }

    const jobId = job.id ?? ticketId;

    const existing =
      current.status === TICKET_STATUSES_VALUES.processing
        ? await draft.findDraftForJob(ticketId, jobId)
        : { result: "not_found" as const };
    ensure(existing.result, ["found", "not_found"], ticketId);

    if (existing.result === "found") {
      logger.info("reusing the draft saved by an earlier attempt");
    } else {
      const aiStartedAt = Date.now();
      const generated = await generateDraft(current, aiServicePath);

      const saved = await draft.saveDraft(
        generated.draft,
        ticketId,
        jobId,
        generated.missingInformation,
        generated.sources,
      );
      ensure(saved.result, ["created", "duplicate"], ticketId);
      logger.info("draft saved", {
        aiServiceMs: Date.now() - aiStartedAt,
        sources: generated.sources.length,
        missingInformation: generated.missingInformation.length,
      });
    }

    const ready = await ticket.updateTicket(
      TICKET_STATUSES_VALUES.draft_ready,
      ticketId,
    );
    ensure(ready.result, ["updated"], ticketId);
    logger.info("job completed", { durationMs: Date.now() - startedAt });
  };

  // Every line logged while the job runs carries its ticketId and attempt number
  return (job: Job<TicketJobData>) =>
    withLogContext(
      { ticketId: job.data.ticketId, attempt: job.attemptsMade + 1 },
      () => run(job),
    );
};

export const isFinalFailure = (job: Job, error: Error) =>
  error instanceof UnrecoverableError ||
  error.name === "UnrecoverableError" ||
  job.attemptsMade >= (job.opts.attempts ?? 1);

export const createFailureHandler = (
  ticket: Pick<TicketService, "updateTicket" | "saveTicketEvent">,
) => {
  return async (job: Job<TicketJobData> | undefined, error: Error) => {
    if (!job) {
      return;
    }
    const attempt = job.attemptsMade;
    const { ticketId } = job.data;

    await withLogContext({ ticketId, attempt }, async () => {
      if (!isFinalFailure(job, error)) {
        logger.warn("job attempt failed, will retry", {
          errorName: error.name,
          errorMessage: error.message,
        });

        await ticket.saveTicketEvent({
          ticket_id: ticketId,
          event_type: "retry_job",
          from_status: null,
          to_status: null,
          details: {
            attempt: attempt,
            errorName: error.name,
            errorMessage: error.message,
          },
        });
        return;
      }

      logger.error("job failed permanently", {
        errorName: error.name,
        errorMessage: error.message,
      });
      const result = await ticket.updateTicket(
        TICKET_STATUSES_VALUES.failed,
        ticketId,
        { attempt, errorName: error.name, errorMessage: error.message },
      );
      if (result.result !== "updated") {
        logger.error("could not mark ticket failed", { result: result.result });
      }
    });
  };
};
