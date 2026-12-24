import express, {
  type ErrorRequestHandler,
  type Express,
  type Request,
  type Response,
} from "express";
import { Controller } from "./controller.ts";
import { DraftController } from "./get-ticket-controller.ts";
import { TicketQueryController } from "./ticket-query-controller.ts";
import type {
  DraftService,
  SubmitTicketService,
  TicketQueryService,
  TicketService,
} from "./types.ts";
import { logger } from "./logger.ts";

export const createApp = (
  useCase: {
    ticket: TicketService;
    draft: DraftService;
    submit: SubmitTicketService;
    queries: TicketQueryService;
  },
  options: { webDir?: string } = {},
): Express => {
  const app = express();

  app.use(express.json());

  if (options.webDir) {
    app.use(express.static(options.webDir));
  }

  app.get("/health", (req: Request, res: Response) => {
    res.status(200).json({ status: "ok" });
  });

  const controller = new Controller(useCase.ticket, useCase.submit);
  app.post("/tickets", controller.execute);

  const queryController = new TicketQueryController(useCase.queries);
  app.get("/tickets", queryController.list);
  app.get("/tickets/:ticketId", queryController.detail);

  app.get("/get_ticket", controller.executeGet);

  const draftController = new DraftController(useCase.draft);
  app.post("/get_tickets", draftController.execute);

  app.use((req: Request, res: Response) => {
    res.status(404).json({
      error: "Not Found",
      message: "route not found",
    });
  });

  const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }

    if (err.type === "entity.parse.failed") {
      return res.status(400).json({
        error: "Bad Request",
        message: "request body must be valid JSON",
      });
    }

    if (err.expose && err.status >= 400 && err.status < 500) {
      return res.status(err.status).json({
        error: "Bad Request",
        message: err.message,
      });
    }

    logger.error("unhandled request error", { error: err });
    res.status(500).json({
      error: "Internal Server Error",
      message: "something went wrong",
    });
  };

  app.use(errorHandler);

  return app;
};
