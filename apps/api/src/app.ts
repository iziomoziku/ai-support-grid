import express, {
  type ErrorRequestHandler,
  type Express,
  type Request,
  type Response,
} from "express";
import { Controller } from "./controller.ts";
import type { SaveTicket } from "./types.ts";

export const createApp = (saveTicket: SaveTicket): Express => {
  const app = express();

  app.use(express.json());

  app.get("/", (req: Request, res: Response) => {
    res.send("Welcome!!");
  });

  app.get("/health", (req: Request, res: Response) => {
    res.status(200).json({ status: "ok" });
  });

  const controller = new Controller(saveTicket);
  app.post("/tickets", controller.execute);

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

    console.error(err);
    res.status(500).json({
      error: "Internal Server Error",
      message: "something went wrong",
    });
  };

  app.use(errorHandler);

  return app;
};
