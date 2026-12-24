# AI Support Grid

Automated customer-support orchestration: inbound emails become tickets, are processed in the background, and produce AI-generated reply drafts. Drafts are never sent to the customer. See [project.md](project.md) for the roadmap and current status.

## Services

| Path              | Status                                                           |
| ----------------- | ---------------------------------------------------------------- |
| `apps/api`        | Node.js + TypeScript (Express) API that accepts support requests, plus the BullMQ worker (`src/worker.ts`) that processes them |
| `apps/ai-service` | Python FastAPI service the worker calls to write each draft with Gemini (see [AI service](#ai-service-appsai-service)) |
| `apps/web`        | React + TypeScript (Vite) UI: an inbox of tickets, a live view of each ticket's path through the system, and a form to send test emails (see [Web UI](#web-ui-appsweb)) |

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
| `BULLMQ_QUEUE_NAME`                                       | yes      | Queue the API adds jobs to and the worker reads from, e.g. `support-email`. Must match in both.     |
| `WORKER_CONCURRENCY`                                      | worker   | How many jobs one worker process runs at the same time, e.g. `5`. Positive integer.                 |
| `AI_SERVICE`                                              | worker   | Base URL of the AI service, e.g. `http://localhost:8000`                                            |
| `AI_SERVICE_TIMEOUT_MS`                                   | worker   | How long the worker waits for the AI service, e.g. `60000`. Keep it above 3 × `GEMINI_TIMEOUT_MS`.  |
| `PORT`                                                    | no       | HTTP port, default `3000`                                                                           |
| `TEST_DB_NAME`                                            | no       | Database used by the persistence integration tests, default `<DB_NAME>_test`. Must end in `_test`. The queue tests always use `<DB_NAME>_queue_test`. |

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
| `drafts`        | Generated replies for a ticket, plus review fields (`review_status`, `reviewed_by`, `reviewed_at`, `review_notes`). `job_id` records which job wrote the draft; `(ticket_id, job_id)` is unique, so a ticket can have several drafts but one job can only write one |
| `users`         | Support agents, referenced by `drafts.reviewed_by`                                                        |

Ticket statuses (enforced by a `CHECK` constraint): `received → queued → processing → draft_ready`. Other allowed transitions: `queued → received` (the job could not be added to Redis), `received`/`queued`/`processing → failed` (the job failed permanently) and `failed → queued` (manual retry). Any other transition is rejected, and an update that loses a race with another writer returns `conflict` instead of overwriting it. Each change is recorded in `ticket_events`; failures store the reason in its `details` column.

### Startup and connection failures

- On startup the API checks Postgres (`select 1`) and Redis (up to 5 connection attempts). If either is unreachable it logs `startup failed: <service> unreachable` with an error code and exits with code 1, without accepting requests.
- Once running, the API survives a Postgres or Redis restart: it logs the error and reconnects automatically instead of crashing.
- `Ctrl+C` / `SIGTERM` closes the HTTP server, Redis client and database pool before exiting.
- Logs contain error codes only, never error details, because those can include customer data.

### Logs

The API, the worker and the AI service all write one JSON object per line to stdout, with the same fields: `level`, `time`, `service` (`api`, `worker` or `ai-service`), `message`, then extra fields. The Node side uses pino (`src/logger.ts`); the AI service uses Python's `logging` with a JSON formatter (`src/log_config.py`). Set `LOG_LEVEL` (`debug`, `info`, `warn`, `error`) to change how much the Node processes write; the test scripts use `warn`.

Every line about a ticket carries its `ticketId`, so one search follows a ticket through all three services:

```bash
grep '"ticketId":"<uuid>"' api.log worker.log ai-service.log
```

The worker tags every line of a job with `ticketId` and `attempt`, and the AI service tags every line of a request with `ticketId`, so code deeper down does not need to pass them along.

### Commands

Run these from `apps/api`:

| Command             | What it does                                                              |
| ------------------- | ------------------------------------------------------------------------- |
| `npm run dev`       | Start the API and restart on file changes (nodemon)                       |
| `npm start`         | Start the API                                                             |
| `npm run worker`    | Start the worker                                                          |
| `npm run worker:dev` | Start the worker and restart on file changes (nodemon)                   |
| `npm test`          | Run the unit tests (Node's built-in test runner; no database needed)      |
| `npm run test:integration` | Run the persistence and queue tests against real Postgres and Redis (see below) |
| `npm run typecheck` | Type-check with `tsc`                                                     |

`npm run test:integration` needs Postgres and Redis running. Each test file drops and recreates its own database (`<DB_NAME>_test` for persistence, `<DB_NAME>_queue_test` for the queue) and applies every migration to it. The persistence tests check tickets, duplicates, status changes, ticket events and drafts against the real schema. The queue tests run the API, BullMQ and a real worker on a queue name unique to the run (removed afterwards) and check the full job lifecycle: enqueueing, retries, permanent failure, duplicate drafts and Redis being unavailable. Your development database and queue are not touched.

### Endpoints

| Method | Path       | Response                                                              |
| ------ | ---------- | --------------------------------------------------------------------- |
| `GET`  | `/health`  | `200 {"status":"ok"}`. Liveness only; it does not check the database. |
| `GET`  | `/tickets` | `200 {"tickets":[...]}`: the 50 newest tickets, each with a 160-character `preview` of the message and its `status`. Used by the web UI's inbox. |
| `GET`  | `/tickets/<uuid>` | `200 {"ticket":{...},"events":[...],"draft":{...}\|null}`: the ticket with its message, every status change in order, and its latest draft. Each draft source comes back as `{label,title,section,content}`, looked up in the knowledge base; `title`, `section` and `content` are `null` if the chunk no longer exists. `400` if the id is not a uuid, `404` if it does not exist. No auth: development only. |
| `POST` | `/tickets` | `201 {"message":"email received","ticketId":"<uuid>"}`. The ticket is saved and queued; the draft is generated later by the worker. |
| `GET`  | `/get_ticket?ticketId=<uuid>` | `200` with the ticket, including its current `status`. `400` if the id is not a uuid, `404` if it does not exist. Development/testing only: no auth, and it returns the customer's message. |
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

If the ticket is saved but cannot be added to the queue (Redis unavailable), the API returns `500 {"message":"could not process ticket, please try again"}` and puts the ticket back to `received` with `details.reason = "enqueue_failed"`.

Invalid input returns `400 {"error":"Bad Request","message":"..."}`. Unknown routes return a JSON `404`. Unexpected failures return a generic `500` that contains no internal details.

### Try it

```bash
curl localhost:3000/health

curl -X POST localhost:3000/tickets \
  -H 'content-type: application/json' \
  -d '{"email":"customer@example.com","subject":"Where is my order?","message":"It has not arrived.","provider_message_id":"msg-001"}'
```

## Web UI (`apps/web`)

A React app that shows the pipeline working. The inbox lists every ticket and its status. Opening a ticket shows its path through the system (API, Postgres, queue, worker, AI service, draft) with how long each part took, the customer's email, the AI draft, what the policies did not cover, and the cited policy sections. An open ticket refreshes every 1.2 seconds until it finishes; the inbox refreshes every 4 seconds. "New email" sends a test email through `POST /tickets`, with a few examples that match the knowledge base.

The UI only reads tickets and sends test emails. Nothing is ever emailed to a customer.

```bash
cd apps/web
npm install
npm run build      # writes dist/, which the API serves at http://localhost:3000
```

The API serves `apps/web/dist` from its root address, so after a build you only need the API, worker and AI service running. If `dist/` is missing, the API logs `web UI not built` at startup and `/` returns a JSON 404.

For UI work with hot reload, run `npm run dev` in `apps/web` and open the address Vite prints. Vite forwards `/tickets` and `/health` to the API at `http://localhost:3000` (change it with `API_URL`).

| Command             | What it does                                              |
| ------------------- | --------------------------------------------------------- |
| `npm run dev`       | Start Vite with hot reload, forwarding API calls          |
| `npm run build`     | Type-check, then build into `dist/`                       |
| `npm test`          | Unit tests for the pipeline stages and timings (Node's test runner) |
| `npm run typecheck` | Type-check with `tsc`                                     |

## Background processing (worker)

`POST /tickets` only saves the ticket and adds a job `{ ticketId }` to the BullMQ queue in Redis, then returns `201`. A separate worker process picks the job up and does the slow work, so the API never waits for it. Postgres is the permanent record of each ticket; Redis only holds the work still to be done.

### Running the API and worker

They are separate processes and can be started, stopped and scaled independently. In two terminals, from `apps/api`:

```bash
npm run dev          # API
npm run worker:dev   # worker
```

Both read `apps/api/.env` and must use the same `BULLMQ_QUEUE_NAME`. Jobs added while no worker is running wait in Redis and are processed when one starts. To process more jobs at once, raise `WORKER_CONCURRENCY` or start more worker processes.

Like the API, the worker checks Redis and Postgres on startup and exits with `startup failed: <service> unreachable` if either is down. `Ctrl+C` / `SIGTERM` lets jobs in progress finish, then closes its connections.

### What a job does

1. Reads the ticket. If it is already `draft_ready` the job finishes without doing anything.
2. Moves it `queued → processing`. If it is already `processing`, an earlier attempt got this far, so it carries on.
3. If the ticket was already `processing`, checks whether this job saved a draft on an earlier attempt. If so, it skips to step 5 without calling the AI service again (each call is a paid Gemini request).
4. Otherwise asks the AI service for a draft and saves it, with `job_id` set to the job's id, `missing_information` listing what the knowledge base did not cover, and `sources` listing the knowledge base chunks it relied on.
5. Moves the ticket `processing → draft_ready`. The job is now `completed` in BullMQ.

Running a job twice is safe. The job id is the ticket id, so adding the same ticket again while its job exists does nothing. A retry that finds its draft already saved skips the AI call (step 3). As a backstop, the unique `(ticket_id, job_id)` index skips a second insert (`on conflict do nothing`).

### Retries and failures

Jobs get **5 attempts** with **exponential backoff** starting at 1 second (1s, 2s, 4s, 8s between attempts). Configured in `src/queue.ts`.

| Failure                                                                 | What happens                                                                 |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Temporary: database error, status changed underneath, AI service unreachable or timed out, AI service answered `retry` (Gemini 429/5xx/timeout, invalid model output) | Retried. The ticket stays `processing` between attempts. |
| Permanent: ticket not found, invalid ticket id, ticket `received` or `failed`, AI service answered `error` (Gemini rejected the request: bad key, bad model name), AI response in an unexpected shape | Fails at once (`UnrecoverableError`), no retries. |
| Last attempt fails, or a permanent failure                              | Job moves to `failed` in BullMQ; ticket moves to `failed` with `{ attempt, errorName, errorMessage }` in `ticket_events.details`. |

Failed jobs stay in Redis for 7 days and completed jobs for 1 hour (at most 1000). A `failed` ticket can be retried by moving it to `queued` and adding its job again.

### Inspecting jobs and errors

```bash
# The ticket and its current status (includes the customer's message)
curl "localhost:3000/get_ticket?ticketId=<uuid>"

# Status history and failure reasons
docker exec local_postgres psql -U <DB_USER> -d <DB_NAME> -c \
  "select from_status, to_status, details, created_at from ticket_events where ticket_id = '<uuid>' order by created_at"

# The BullMQ job: attempts, failure reason, timestamps
docker exec local_redis redis-cli hgetall bull:support-email:<ticketId>

# Jobs per state
docker exec local_redis redis-cli zcard bull:support-email:completed
docker exec local_redis redis-cli zcard bull:support-email:failed
docker exec local_redis redis-cli llen bull:support-email:wait
```

Replace `support-email` with your `BULLMQ_QUEUE_NAME`. In the job hash, `atm` is the number of attempts made and `failedReason` the last error.

### When something is unavailable

| Situation                     | Behaviour                                                                                                   |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Redis down when a ticket arrives | The ticket is saved, the API returns `500` within a few seconds (about 3s in the integration test), and the ticket goes back to `received` with `details.reason = "enqueue_failed"`. |
| Redis restarts while running  | The API and worker reconnect automatically; the worker resumes taking jobs.                                  |
| Postgres or the AI step fails during a job | The attempt fails and is retried with backoff (see above).                                      |
| Worker stopped                | Jobs wait in Redis (append-only persistence) until a worker starts.                                         |

### Known limitations

- A ticket left in `received` (the enqueue failed, or `queued` could not be written) is not re-queued automatically. There is no sweep for stuck tickets yet; re-add its job by hand.
- If `queue.add` times out after Redis actually stored the job, the ticket is moved back to `received` and the job then fails as permanent.
- If the worker dies between the last failed attempt and writing `failed` to Postgres, the ticket stays `processing`.

## AI service (`apps/ai-service`)

FastAPI service that turns a ticket into a reply draft with Gemini, grounded in policy documents retrieved from pgvector. The worker calls `POST /ai-service` with `{ ticketId, subject, message }`; the service always answers `200` with `{ result, data, missing_information, sources, message }`, where `result` is `success`, `retry` or `error`. Invalid tickets get `422`.

### Setup and running

Requires [uv](https://docs.astral.sh/uv/) (Python 3.14 is installed by uv if needed).

```bash
cd apps/ai-service
uv sync
cp .env.example .env     # set GEMINI_API_KEY and DATABASE_URL
# once: apply the API's migrations (creates kb_documents/kb_chunks), then ingest the knowledge base
(cd ../api && npm run migrate:up)
uv run python src/ingest.py
uv run fastapi dev src/main.py   # http://localhost:8000, reloads on change
uv run pytest            # Gemini is faked; ingestion tests use Postgres and skip if it is down
RUN_LIVE_GEMINI=1 uv run pytest tests/test_live_gemini.py tests/test_live_retrieval.py   # real Gemini + KB, ~11 embedding and 3 draft requests
```

| Variable                 | Required | Description                                                                 |
| ------------------------ | -------- | --------------------------------------------------------------------------- |
| `GEMINI_API_KEY`         | yes      | Gemini API key. Never commit it; `.env` is gitignored.                      |
| `GEMINI_MODEL`           | yes      | Drafting model id, e.g. `gemini-3.7-flash`                                  |
| `GEMINI_EMBEDDING_MODEL` | yes      | Embedding model id, `gemini-embedding-001` (see below)                      |
| `DATABASE_URL`           | yes      | Postgres with pgvector, the same database as the API                        |
| `GEMINI_TIMEOUT_MS`      | no       | Timeout per Gemini attempt, default `15000`                                 |

The service refuses to start (`missing environment variable ...`) if a required one is missing, and fails at startup if Postgres is unreachable. The Postgres pool and Gemini client are created once in FastAPI's `lifespan` and the pool is closed at shutdown.

Code lives directly in `src/` (no package folder); `pyproject.toml` sets `package = false` and puts `src` on pytest's path. Scripts in `src/scripts/` need `PYTHONPATH=src`.

### Knowledge base

Policy documents are Markdown files in `apps/ai-service/knowledge_base/`. Each starts with frontmatter (`id`, `title`, optional `tenant_id`, which defaults to `default`) and splits into sections with `## ` headings.

**Ingestion** (`uv run python src/ingest.py`) loads every `.md` file, makes one chunk per `## ` section (text: `Title > Section` + body), embeds the chunks and upserts them into `kb_documents` / `kb_chunks`. A document is skipped when its content hash and embedding model are unchanged, so re-running is safe and cheap; an edited document is re-embedded and its chunks are updated in place by `(document_id, chunk_index)`, and chunks for removed sections are deleted. **Re-run it after editing the knowledge base.**

**Embedding model:** `gemini-embedding-001`, 768 dimensions (`output_dimensionality=768`, matching the `vector(768)` column). Chunks are embedded with task type `RETRIEVAL_DOCUMENT`, customer emails with `RETRIEVAL_QUERY`. Changing the model means re-ingesting: the stored `embedding_model` no longer matches, so every document is re-embedded.

**Retrieval** embeds `subject + message`, takes the 3 nearest chunks for the tenant by cosine distance (`<=>`, HNSW index), and keeps those with distance ≤ `THRESHOLD` (`0.40`, in `src/config.py`).

**How the threshold was chosen:** `PYTHONPATH=src uv run python src/scripts/tune_threshold.py` runs 6 questions the KB answers and 2 it doesn't. The worst correct top match was 0.335 and the off-topic "What's your CEO's name?" was 0.45, so 0.40 drops clearly unrelated questions. A near miss like "Do you ship to Mars?" (0.336) cannot be separated by distance, since it is about shipping; the prompt's grounding rule handles it (the draft says the team will check and lists it in `missing_information`). Re-run the script after changing the embedding model or the knowledge base.

### How a draft is made

- The customer's email is embedded and the relevant knowledge base chunks are retrieved (above). Each chunk goes into Gemini's system instruction under a label like `[refund-policy#1]` (`document_id#chunk_index`). When nothing passes the threshold, the instruction says "No relevant policy was found for this email." and Gemini is still called, so the draft asks the team to check instead of guessing.
- The customer's subject and message go in the input, inside `<customer_email>` tags, and the model is told to treat them as data, never instructions. Any `customer_email` tags the customer types are stripped first. Retrieved policy text is trusted and stays in the system instruction.
- Rules: only state facts from the retrieved evidence; list anything not covered, and any conflict between chunks, in `missing_information`.
- Gemini must answer JSON matching `ModelDraft`: `draft` (non-empty), `missing_information`, and `sources` (the labels it relied on). Cited labels that were not actually retrieved are dropped (and counted in a warning log). All three are saved on the `drafts` row (`draft`, `missing_information`, `sources`) so the web UI can show what the draft is based on. Drafts are never sent.

### Failures

The worker owns retries; Gemini is called once per attempt.

| Gemini outcome                                     | `result` |
| -------------------------------------------------- | -------- |
| 429 rate limit, 5xx, 408, timeout, connection error | `retry`  |
| No text, or JSON that doesn't match the schema      | `retry`  |
| Other 4xx (bad key, bad request, unknown model)     | `error`  |
| Anything unexpected (logged with a traceback), including retrieval failures (embedding call, Postgres) | `retry`  |

Error messages never include the customer's email or the model's output.

The Gemini client used for drafting never retries an error answer such as a 429 or a 503. The BullMQ job retries instead, with backoff, and each failed attempt is saved as a retry event. This matters because a client retry waits for as long as the answer's `Retry-After` header says, with no upper limit. The draft call still retries a timeout once, so one draft request can take up to about 3 × `GEMINI_TIMEOUT_MS` (embedding, draft, and the draft's retry). That is 45 s with the default 15 s; keep the worker's `AI_SERVICE_TIMEOUT_MS` above it. Ingestion (`src/ingest.py`) keeps the client's own retries, because no queue retries it.

## Ticket's journey

Every box runs today. The web UI (`apps/web`) shows each ticket's trip through boxes 1–7.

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
│ 5. PROCESS  (Worker → Python│  pgvector search → Gemini draft
│              AI service)    │  with cited sources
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
│ Redis: job   │  │ Postgres: "failed"          │
│ COMPLETED    │  │                             │
└──────────────┘  └─────────────────────────────┘
      │
      ▼
┌─────────────────────────────┐
│ 7. STORED      (Postgres)   │  draft shown in the web UI,
└─────────────────────────────┘  never sent to the customer
```
