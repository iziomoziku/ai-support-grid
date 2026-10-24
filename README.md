# AI Support Grid

Automated customer-support orchestration: inbound emails become tickets, are processed in the background, and produce AI-generated reply drafts for human approval. See [project.md](project.md) for the roadmap and current status.

## Services

| Path              | Status                                                           |
| ----------------- | ---------------------------------------------------------------- |
| `apps/api`        | Node.js + TypeScript (Express) API that accepts support requests |
| `apps/worker`     | Not started (BullMQ worker, Step 5)                              |
| `apps/ai-service` | Not started (Python FastAPI service, Step 6)                     |

## Local infrastructure

Postgres (with pgvector) and Redis run in Docker, defined in `infrastructure/docker-compose.yml`. Both are published on `127.0.0.1` only, so they are not reachable from your local network.

### First-time setup

Requires Docker Desktop. From the repo root:

```bash
cp infrastructure/.env.example infrastructure/.env   # choose local-only credentials
npm run infra:up
npm run infra:ps                                     # wait until both show (healthy)
```

On a fresh (empty) data volume, Postgres runs `infrastructure/postgres/init/01-extensions.sql`, which enables the `vector` extension. It does **not** run again on an existing volume. Tables are created by the API's migrations, not by Docker (see [Database migrations](#database-migrations)).

The credentials in `infrastructure/.env` are for local development only. Never reuse them in production.

### Commands

Run these from the repo root:

| Command              | What it does                                           |
| -------------------- | ------------------------------------------------------ |
| `npm run infra:up`   | Start Postgres and Redis in the background             |
| `npm run infra:ps`   | Show container status and health                       |
| `npm run infra:logs` | Follow container logs (Ctrl+C to exit)                 |
| `npm run infra:down` | Stop and remove the containers (data volumes are kept) |

Redis runs with append-only persistence (`--appendonly yes`), so queued jobs survive a container restart.

### Troubleshooting

| Symptom                                                    | Likely cause and fix                                                                                                                                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `infra:up` fails with "port is already allocated"          | Another Postgres or Redis is using 5432/6379, e.g. Homebrew: `brew services stop postgresql` / `brew services stop redis`.                                                                 |
| `infra:up` fails with "container name already in use"      | A container from an older version of the compose file still exists. Run `docker compose -f infrastructure/docker-compose.yml up -d --remove-orphans`.                                     |
| A container never becomes `(healthy)`                      | Check `npm run infra:logs`. For Postgres, make sure `infrastructure/.env` exists and has all three variables.                                                                             |
| Tables are missing (`relation "tickets" does not exist`)   | Migrations have not been run. From `apps/api`: `npm run migrate:up`.                                                                                                                      |
| The `vector` extension is missing                          | The volume was created before the init script existed. Run `create extension if not exists vector;` in `psql`, or reset the volume (below).                                               |
| You want a completely clean database                       | `docker compose -f infrastructure/docker-compose.yml down -v` then `npm run infra:up`. **This permanently deletes all local Postgres and Redis data.**                                     |
| API exits with `startup failed: postgres unreachable` / `redis unreachable` | The container is stopped or `DB_*` / `REDIS_URL` in `apps/api/.env` is wrong. The `code` in the log says why: `ECONNREFUSED` (not running / wrong port), `28P01` (wrong password). |

## API (`apps/api`)

### Prerequisites

- Node.js **22.18 or newer**. The API runs TypeScript files directly using Node's built-in type stripping, so there is no build step.
- Postgres and Redis running (see [Local infrastructure](#local-infrastructure)).

### Setup

```bash
cd apps/api
npm install
cp .env.example .env   # DB_* must match the values in infrastructure/.env
npm run migrate:up     # create or update the tables
```

Environment variables (see `apps/api/.env.example`):

| Variable                                                  | Required | Description                                                                                         |
| --------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------- |
| `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_NAME`, `DB_PORT` | yes      | PostgreSQL connection. The API refuses to start if any are missing.                                 |
| `DATABASE_URL`                                            | yes      | The same database as one URL, used only by the migration commands: `postgres://<user>:<password>@localhost:5432/<db>` |
| `REDIS_URL`                                               | yes      | Redis connection, e.g. `redis://localhost:6379`                                                     |
| `PORT`                                                    | no       | HTTP port, default `3000`                                                                           |
| `TEST_DB_NAME`                                            | no       | Database used by `npm run test:integration`, default `<DB_NAME>_test`. Must end in `_test`.        |

### Database migrations

The schema lives in `apps/api/migrations/` as plain SQL files, applied in filename (timestamp) order by [node-pg-migrate](https://salsita.github.io/node-pg-migrate/). Applied migrations are recorded in the `pgmigrations` table, so each runs once.

| Command                        | What it does                                         |
| ------------------------------ | ---------------------------------------------------- |
| `npm run migrate:up`           | Apply all pending migrations                         |
| `npm run migrate:new -- <name>` | Create a new empty migration file                   |
| `npm run migrate:down`         | Roll back the last migration                         |

Never edit a migration that has already been applied anywhere; add a new one instead. Down migrations are not written yet, so `migrate:down` currently fails with `User has disabled down migration on file: <name>`. To start over locally, drop and recreate the database (or reset the volume, below) and run `migrate:up`.

Tables:

| Table           | Holds                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------- |
| `tickets`       | One row per inbound email: sender, subject, body, unique `provider_message_id`, current `status`, timestamps |
| `ticket_events` | Append-only history: one row per status change (`from_status` → `to_status`), written atomically with it  |
| `drafts`        | Generated replies for a ticket, plus review fields (`review_status`, `reviewed_by`, `reviewed_at`, `review_notes`) |
| `users`         | Support agents, referenced by `drafts.reviewed_by`                                                        |

Ticket statuses (enforced by a `CHECK` constraint): `received → queued → processing → draft_ready`, or `processing → failed → queued` to retry. Any other transition is rejected, and an update that loses a race with another writer returns `conflict` instead of overwriting it.

### Startup and connection failures

- On startup the API checks Postgres (`select 1`) and Redis (up to 5 connection attempts). If either is unreachable it logs `startup failed: <service> unreachable` with an error code and exits with code 1, without accepting requests.
- Once running, the API survives a Postgres or Redis restart: it logs the error and reconnects automatically instead of crashing.
- `Ctrl+C` / `SIGTERM` closes the HTTP server, Redis client and database pool before exiting.
- Logs contain error codes only, never error details, because those can include customer data.

### Commands

Run these from `apps/api`:

| Command             | What it does                                                              |
| ------------------- | ------------------------------------------------------------------------- |
| `npm run dev`       | Start the API and restart on file changes (nodemon)                       |
| `npm start`         | Start the API                                                             |
| `npm test`          | Run the unit tests (Node's built-in test runner; no database needed)      |
| `npm run test:integration` | Run the persistence tests against real Postgres (see below)        |
| `npm run typecheck` | Type-check with `tsc`                                                     |

`npm run test:integration` needs Postgres running. Each run drops and recreates the test database (`<DB_NAME>_test` by default), applies every migration to it, and checks tickets, duplicates, status changes, ticket events and drafts against the real schema. Your development database is not touched.

### Endpoints

| Method | Path       | Response                                                              |
| ------ | ---------- | --------------------------------------------------------------------- |
| `GET`  | `/health`  | `200 {"status":"ok"}`. Liveness only; it does not check the database. |
| `POST` | `/tickets` | `201 {"message":"email received","ticketId":"<uuid>"}`                |
| `POST` | `/get_tickets` | Development/testing only: saves a draft (`{"draft":"...","ticket_id":"<uuid>"}`). Not for production. |

`POST /tickets` expects a JSON body:

```json
{
  "email": "customer@example.com",
  "subject": "Where is my order?",
  "message": "...",
  "provider_message_id": "<id from the email provider>"
}
```

- `email`: required; must look like an email address; at most 254 characters.
- `subject`: required; not blank; at most 255 characters.
- `message`: required; not blank; at most 50,000 characters.
- `provider_message_id`: required; not blank; at most 255 characters. Must be unique: a second request with the same value returns `409 {"error":"Conflict",...}` and does not create a ticket, so provider retries are safe.

Invalid input returns `400 {"error":"Bad Request","message":"..."}`. Unknown routes return a JSON `404`. Unexpected failures return a generic `500` that contains no internal details.

### Try it

```bash
curl localhost:3000/health

curl -X POST localhost:3000/tickets \
  -H 'content-type: application/json' \
  -d '{"email":"customer@example.com","subject":"Where is my order?","message":"It has not arrived.","provider_message_id":"msg-001"}'
```

## Ticket's journey

Planned flow once the worker (Step 5) and AI service (Steps 6–9) exist. Postgres is the permanent record of each ticket; Redis only holds the work still to be done.

```
 Customer email
      │
      ▼
┌─────────────────────────────┐
│ 1. ARRIVE      (API)        │  POST /tickets → validate body
└─────────────────────────────┘
      │
      ▼
┌─────────────────────────────┐
│ 2. PERSIST     (Postgres)   │  INSERT ticket, status = "received"
└─────────────────────────────┘
      │
      ▼
┌─────────────────────────────┐
│ 3. ENQUEUE     (Redis) ◄────┼── job { ticketId } added → state: WAITING
└─────────────────────────────┘   API returns 201 right away
      │
      ▼
┌─────────────────────────────┐
│ 4. PICK UP     (Worker)     │  BullMQ moves job WAITING → ACTIVE in Redis,
│                (Redis) ◄────┼── locks it so no other worker takes it
└─────────────────────────────┘   Postgres status = "processing"
      │
      ▼
┌─────────────────────────────┐
│ 5. PROCESS  (Worker → Python│  triage → pgvector search → Gemini draft
│              AI service)    │  → quality review
│                (Redis) ◄────┼── (only lock renewals happen in the background)
└─────────────────────────────┘
      │
   ┌──┴───────────────┐
   ▼                  ▼
┌──────────────┐  ┌─────────────────────────────┐
│ 6a. SUCCESS  │  │ 6b. FAILURE                 │
│ draft saved  │  │ Redis: ACTIVE → DELAYED     │
│ in Postgres  │  │ (wait with backoff)         │
│ status =     │  │ → WAITING → retry (step 4)  │
│ "draft_ready"│  │ after max attempts: FAILED  │
│ Redis: job   │  │ Postgres: "failed" /        │
│ COMPLETED    │  │ "escalated"                 │
└──────────────┘  └─────────────────────────────┘
      │
      ▼
┌─────────────────────────────┐
│ 7. HUMAN REVIEW (Postgres)  │  agent approves or edits the draft
└─────────────────────────────┘  never sent automatically (MVP rule)
```
