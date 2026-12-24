# AI Support Grid — Engineering Roadmap and Implementation Checklist

## 1. Project Overview

Build an automated customer support agent orchestration system using Node.js, Python, asynchronous job processing, vector search, and LLM-powered agents.

The system will receive fake customer emails submitted through a web form, queue them for background processing, retrieve relevant company knowledge, and generate response drafts. Drafts are never sent to the customer.

### Architecture Decisions

- **Backend API:** Node.js with TypeScript.
- **AI service:** Python with FastAPI.
- **LLM provider:** Gemini.
- **Task queue:** BullMQ.
- **Queue backend:** Redis.
- **Database:** PostgreSQL.
- **Vector database:** Prefer pgvector for the initial MVP unless the existing implementation or architecture decisions specify otherwise.
- **Response handling:** Draft responses only. Never automatically send customer emails in the MVP.
- **Email ingestion:** A web form submits fake customer emails to the API. There is no real email provider or webhook.
- **Deployment:** Docker-based services, followed by CI/CD and production deployment.

### Current Project Status

The repository already exists and contains the initial service structure.

The Node.js API foundation has been coded, but it must be verified before it is marked complete.

**As of 2026-12-14:** Steps 1–8 are complete (Step 8 robustness items are under Deferred Hardening). Step 10 (Fake Email Submission UI) was completed on 2026-12-19. Step 12 (Observability) was completed on 2026-12-23. Step 13 is next.

**Scope decision (2026-12-19):** Step 9 (Multi-Agent Workflow) was removed from the project.

**Scope decision (2026-12-22):** Step 11 (Human Review and Approval) was removed from the project. There is no approve or reject flow; drafts are stored and shown in the web UI, and are never sent.

Later steps keep their original numbers, so the roadmap goes 8, 10, 12, 13, 14.

Do not assume a task is complete because files exist. Verify its implementation, run relevant tests, inspect errors, and provide evidence.

---

## 2. Instructions for the AI Coding Assistant

Act as my senior software engineer and engineering team lead.

I am a solo developer learning AI infrastructure and MLOps orchestration. Help me build this project incrementally while explaining important architectural decisions.

Follow these rules:

1. Inspect the existing repository before proposing or making code changes.
2. Do not recreate the project or replace existing files unnecessarily.
3. Do not assume a feature works just because the code appears to exist.
4. Verify work using automated tests, commands, and direct inspection.
5. Report each requirement as one of:
   - COMPLETE — implementation and verification evidence exist.
   - PARTIAL — some requirements work, but others are missing.
   - BLOCKED — cannot proceed because of a dependency or environment issue.
   - NOT STARTED — implementation is missing.
6. For every completed requirement, identify the relevant file and explain the evidence.
7. Do not mark tests as passing unless they have actually been executed successfully.
8. Never invent test results, command output, files, or implementation details.
9. Prefer simple, maintainable solutions over unnecessary frameworks or abstractions.
10. Do not introduce additional infrastructure unless it is required by the current step.
11. Keep secrets out of source control. Use environment variables and a safe `.env.example`.
12. Add tests alongside new functionality.
13. Explain database migrations, queue behaviour, failure handling, and AI orchestration in beginner-friendly language.
14. Keep customer email content and other sensitive data out of unnecessary logs.
15. Implement one step at a time. Do not skip ahead because later features seem easy.
16. Preserve the decisions already made: Gemini, BullMQ, and draft-only responses that are never sent.

### Required workflow for every step

Before implementation:

1. Read the relevant source files.
2. Review existing tests and configuration.
3. Compare the implementation against the acceptance criteria.
4. Identify missing requirements and risks.
5. Propose the smallest implementation plan.

During implementation:

1. Make focused changes.
2. Follow existing project conventions.
3. Add or update tests.
4. Run the relevant checks.
5. Fix regressions introduced by the changes.

After implementation, report:

- Step status.
- Files inspected.
- Files created or modified.
- Requirements completed.
- Tests and commands executed.
- Test results and any limitations.
- Outstanding issues.
- Whether the next step can begin.

If a test cannot run because of missing credentials, unavailable services, or another environmental issue, explain the blocker instead of claiming success.

---

# 3. Implementation Roadmap

## Step 1 — Audit the Existing Repository ✅ COMPLETE (2026-10-19)

**Goal:** Establish the actual state of the project before writing more code.

### Tasks

- [x] Inspect the repository structure.
- [x] Review the root configuration and README.
- [x] Inspect `apps/api`.
- [x] Inspect `apps/worker`.
- [x] Inspect `apps/ai-service`.
- [x] Inspect the infrastructure and Docker configuration.
- [x] Review package manifests, TypeScript configuration, Python dependencies, and environment variables.
- [x] Identify existing routes, queue definitions, worker processors, and AI service endpoints.
- [x] Inspect existing tests and run the checks that are currently available.
- [x] Identify missing functionality and broken or inconsistent configurations.
- [x] Produce a checklist comparing the current code against the entire roadmap.

### Acceptance Criteria

- [x] The existing architecture is documented accurately.
- [x] Current implementation status is reported with evidence.
- [x] Existing failures and missing dependencies are identified.
- [x] No unnecessary source files are modified during the audit.
- [x] A clear next action is recommended.

### Audit Results (2026-10-19)

**Architecture as found**

- `apps/api` — Express 5 + TypeScript, run directly by Node 22.18's built-in type stripping (no build step; `tsconfig.json` has `noEmit`). Layers: `app.ts` (routes + error handler, listens on hard-coded port 3000) → `controller.ts` → `parse-body.ts` (validation) → `ticket-use-case.ts` → `db.ts` (`pg` Pool, env vars checked at startup).
- Routes: `GET /` (returns "Welcome!!"), `POST /tickets` (validates `email`/`subject`/`message` and inserts into `tickets`, returning `201 { message, ticketId }`).
- `apps/api/db.sql` — hand-written schema with `users` and `tickets` tables (no migrations). `tickets.message` is `VARCHAR(255)`.
- `apps/worker/src`, `apps/ai-service`, `infrastructure/` — empty. No Docker, Redis, BullMQ, or Python code yet. `README.md` is empty.
- Local Postgres (Homebrew) is running and the `tickets`/`users` tables exist. Docker is installed but no containers are running.

**Checks executed**

| Check | Result |
| --- | --- |
| `npx tsc -p .` (TypeScript 7.0.2) | Pass, exit 0 |
| `npm test` | Fails: placeholder script, no tests exist |
| Start server: `node --env-file=.env src/app.ts` | Starts and listens on port 3000 |
| `GET /` | 200 |
| `GET /health` | 404: not implemented |
| `POST /tickets` with a valid body | 201 with `ticketId` |
| Missing field / empty body / `[]` / `null` / malformed JSON | 400 with JSON error |
| `email: "not-an-email"` | 201: email format is not validated |
| `message` longer than 255 chars | 500: DB `varchar(255)` overflow; a realistic email fails |
| Unknown route | 404 with an HTML body, not JSON |

**Step 2 status:** PARTIAL. The API starts, compiles, accepts tickets, and hides internal errors from clients. It is missing a health endpoint, email-format and length validation, JSON 404s, tests, run/test docs, and a configurable port. `app.ts` calls `listen()` when imported and `db.ts` connects when imported, so the app can't be tested without a live database.

**Other findings**

- `ticket-use-case.ts` logs the full `pg` error object. For constraint violations, `pg` error `detail` can include the row's values, which means customer data could end up in logs.
- `.env` and `.vscode/settings.json` (which holds a DB password) are gitignored, and `git log` confirms neither was ever committed. `.env.example` is tracked correctly.
- Roadmap Steps 3–14: NOT STARTED.

**Next action:** Complete Step 2.

---

## Step 2 — Verify and Complete the Node.js API Foundation ✅ COMPLETE (2026-10-19)

**Goal:** Provide a working API that can accept support requests and return predictable responses.

### Tasks

- [x] Verify that the Node.js API starts successfully.
- [x] Verify TypeScript configuration and compilation.
- [x] Verify environment-variable loading and configuration validation.
- [x] Implement or verify a health endpoint.
- [x] Implement or verify an endpoint for submitting a development support request.
- [x] Validate required fields and reject malformed requests.
- [x] Return appropriate HTTP status codes.
- [x] Add consistent error handling.
- [x] Ensure unexpected exceptions do not expose internal details to clients.
- [x] Add automated tests for successful requests, invalid input, and unexpected failures.
- [x] Document the commands required to run and test the API.

### Acceptance Criteria

- [x] The API starts without errors.
- [x] The health endpoint returns a successful response.
- [x] Valid requests receive a predictable response.
- [x] Invalid requests return an appropriate 4xx response.
- [x] Unexpected errors are handled safely.
- [x] Tests pass.
- [x] The API can be run locally using documented commands.

Do not move forward until the existing API foundation has been verified.

### Completion Evidence (2026-10-19)

**Changes**

- `src/app.ts` now exports `createApp(saveTicket)` and no longer starts a server. The new `src/server.ts` connects the real database and reads `PORT` (default 3000; invalid values fail at startup).
- `GET /health` returns `200 {"status":"ok"}`. Unknown routes return a JSON 404.
- `src/parse-body.ts` checks email format (max 254 chars), subject max 255, and message max 50,000.
- `tickets.message` changed from `VARCHAR(255)` to `TEXT` in `db.sql`. The local DB was migrated with `ALTER TABLE tickets ALTER COLUMN message TYPE TEXT;`.
- `src/ticket-use-case.ts` logs only the Postgres error code, never the error object (whose details can contain customer data).
- Added `npm test`, `npm run typecheck`, and `npm start` scripts; `engines.node >= 22.18`; `PORT` in `.env.example`; run/test docs in `README.md`.
- The success message typo is fixed: `"email recieved"` is now `"email received"`.

**Verification**

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass, exit 0 |
| `npm test` (`src/app.test.ts`, `src/ticket-use-case.test.ts`) | 19 tests, 19 pass, 0 fail |
| Real server + local Postgres: `GET /health` | 200 `{"status":"ok"}` |
| Real server: valid `POST /tickets` with a 1000-char message | 201; row stored with `length(message) = 1000` (test row then deleted) |
| Real server: bad email / unknown route | 400 JSON / 404 JSON |
| Real server with DB unreachable (`DB_PORT=1`) | 500 `could not save ticket`; log shows only `{ code: "ECONNREFUSED" }` |
| Missing `DB_USER` / `PORT=abc` | Process exits with a clear error message |

**Known limitations, deferred to later steps**

- `/health` is liveness only; a database readiness check belongs in Step 3.
- `db.sql` is not a versioned migration; proper migrations come in Step 4.
- Body-parser client errors such as 413 return the correct status code, but their `error` label is always `"Bad Request"`.

---

## Step 3 — Establish Local Infrastructure ✅ COMPLETE (2026-10-20)

**Goal:** Run the supporting services needed by the application.

### Tasks

- [x] Configure Docker Compose for Redis and PostgreSQL.
- [x] Enable pgvector if it is not already enabled.
- [x] Configure persistent storage for PostgreSQL.
- [x] Add health checks and service readiness checks where appropriate.
- [x] Configure environment variables for database and Redis connections.
- [x] Ensure local development credentials are not used as production credentials.
- [x] Document startup, shutdown, and troubleshooting commands.
- [x] Verify that the Node.js services can connect to Redis and PostgreSQL.

### Acceptance Criteria

- [x] Redis starts and accepts connections.
- [x] PostgreSQL starts and accepts connections.
- [x] Data persists across ordinary container restarts.
- [x] Services are configured through environment variables.
- [x] Connection failures are reported clearly.
- [x] A new developer can start the infrastructure using the README.

### Completion Evidence (2026-10-20)

**Changes**

- `infrastructure/docker-compose.yml`: both services bound to `127.0.0.1`; health checks (`pg_isready`, `redis-cli ping`); Redis runs with `--appendonly yes`; service renamed `cache` → `redis`; Postgres mounts init scripts (`infrastructure/postgres/init/01-extensions.sql` enables `vector`, `apps/api/db.sql` creates the tables) that run on an empty volume.
- `infrastructure/.env.example` added with local-only placeholder credentials and a warning not to reuse them in production. `infrastructure/.env` and `apps/api/.env` are gitignored.
- API: new `src/config.ts` (`requireEnv`, `errorCode`) and `src/redis.ts` (ioredis client). `REDIS_URL` is required. `server.ts` checks Postgres (`select 1`) and Redis before listening, logs `startup failed: <service> unreachable { code }` and exits 1 on failure, and closes the server, Redis and the pool on SIGINT/SIGTERM.
- Redis retry policy (`redisRetryDelay`): gives up after 5 attempts if it never connected; once connected, retries forever with backoff capped at 2s.
- `db.ts`: `pool.on("error")` listener (fixes the crash on Postgres restart); it and all new logs record only the error code.
- README: first-time infrastructure setup, commands, troubleshooting, `REDIS_URL`, startup/failure behaviour; ticket journey diagram fenced.

**Checks executed**

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm test` | 26/26 pass (adds `config.test.ts`, `redis.test.ts`) |
| `docker compose config -q` | Valid |
| `infra:ps` | Both `(healthy)`, both on `127.0.0.1` only |
| `CONFIG GET appendonly` | `yes` |
| Init scripts on an empty volume (throwaway `pgvector/pgvector:pg17` container with the same mounts) | Both scripts ran; `vector`, `tickets`, `users` exist |
| Postgres container recreated on the existing volume | Existing rows kept |
| API start, `POST /tickets`, SIGINT | 201, then clean shutdown, exit 0 |
| Unreachable Redis at startup | `startup failed: redis unreachable { code: 'ECONNREFUSED' }`, exit 1, never listens |
| Unreachable Postgres / wrong password at startup | `postgres unreachable` with `ECONNREFUSED` / `28P01`, exit 1 |
| Missing `REDIS_URL` | `missing environment variable REDIS_URL` |
| `docker stop local_redis` for 8s while running | API stayed up, `POST /tickets` 201, reconnected after `docker start` |
| `docker restart local_postgres` while running | API stayed up (logged `57P01`), next `POST /tickets` 201 |

**Limitations**

- The fresh-volume path was verified with `docker run` and the same mounts, not by running `infra:up` against a deleted volume (that would have wiped the existing local data).
- No HTTP readiness endpoint yet; `/health` is liveness only. Dependencies are checked at startup. Revisit in Step 5, when request handling starts depending on Redis.
- `db.sql` is still a hand-written schema; Step 4 replaces it with migrations.

---

## Step 4 — Implement the Database Schema and Persistence ✅ COMPLETE (2026-10-23)

**Goal:** Store support tickets, processing history, and response drafts durably.

### Tasks

- [x] Select or verify the database access library.
- [x] Create version-controlled database migrations.
- [x] Create a tickets table.
- [x] Store the sender, subject, message body, provider message ID, and timestamps.
- [x] Define the ticket processing statuses.
- [x] Create a ticket events table for significant workflow transitions and failures.
- [x] Create a drafts table for generated responses and review decisions.
- [x] Add appropriate foreign keys, indexes, and uniqueness constraints.
- [x] Implement database operations through a service or repository layer.
- [x] Add tests for persistence and duplicate-record handling.

### Acceptance Criteria

- [x] Database migrations run successfully on a clean database.
- [x] A ticket can be created and retrieved.
- [x] Ticket status changes persist.
- [x] Draft responses can be stored and retrieved.
- [x] Duplicate provider message IDs cannot create duplicate tickets.
- [x] Database errors are handled appropriately.
- [x] Tests verify the persistence behaviour.

### Completion Evidence (2026-10-23)

**Changes**

- Database access: `pg` (pool in `src/db.ts`) and `node-pg-migrate` for SQL migrations in `apps/api/migrations/`. The hand-written `apps/api/db.sql` is deleted; Docker's init script now only enables `vector`.
- Schema (9 migrations):
  - `tickets`: sender, subject, body, `provider_message_id` (unique), `status` (`CHECK` constraint), `created_at`, `updated_at`.
  - `ticket_events`: append-only history of status changes.
  - `drafts`: generated replies plus review fields; FK to `tickets` (`on delete cascade`) and to `users` (`on delete set null`).
  - `users`: uuid primary key.
  - Indexes on `drafts(ticket_id)` and `ticket_events(ticket_id)`.
- Statuses and allowed transitions are defined in `src/types.ts`: `received → queued → processing → draft_ready | failed`, and `failed → queued`.
- Service layer:
  - `Ticket` (`saveTicket`, `getTicket`, `updateTicket`) and `Draft` (`saveDraft`, `getDraft`).
  - `updateTicket` validates the transition, then updates the ticket and inserts its `ticket_events` row in one statement. The update is guarded on the status it read (`... and status = $3`): if another writer changed the status first, nothing is written and the result is `conflict`.
- Error handling: database errors map to results; logs contain only the error code.
  - `23505` → `duplicate`
  - `23503` → `foreign_key_violation`
  - anything else → `failed`
  - malformed ids are rejected before querying.
- Tests:
  - unit tests for `Ticket.updateTicket` and the new `draft-use-case.test.ts`; `app.test.ts` updated for `createApp({ ticket, draft })`.
  - new `test/persistence.test.ts`, run with `npm run test:integration`. Each run recreates `<DB_NAME>_test` and applies every migration. The name must end in `_test`, because the database is dropped.
- README: migration setup and commands, `DATABASE_URL`/`TEST_DB_NAME`, table overview, status lifecycle, `provider_message_id` and 409 on `POST /tickets`, `test:integration`; stale `db.sql` instructions removed.

**Checks executed**

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm test` | 50/50 pass |
| `npm run test:integration` (real Postgres, fresh database) | 15/15 pass |
| Migrations on a clean database | All 9 files applied in order; 5 tables; FK indexes present (integration test) |
| Ticket create → get | Round trip with all fields, default `received`, timestamps |
| Duplicate `provider_message_id` | Sequential: `duplicate`; 5 concurrent: 1 `created`, 4 `duplicate`, 1 row. Same sender with different ids: 2 tickets |
| Status changes | Full lifecycle persists, `updated_at` advances, 6 matching `ticket_events` rows; disallowed transition changes nothing |
| Status race (stale read simulated) | `conflict`, status left as the other writer set it, no event written |
| Unknown status written directly | Rejected by Postgres (`23514`) |
| Drafts | Stored and retrieved by returned `draft_id`; unknown ticket → `foreign_key_violation`, no row |
| Database error | Over-long subject → `failed`, logs `22001` only, no customer data |
| Tests catch regressions (each change made on a scratch copy) | Dropping the unique constraint, the status guard, the index migration, or writing a wrong `from_status` each failed the matching integration tests |
| `npm run migrate:up -- --dry-run` with only `.env` | Reads `DATABASE_URL` from `.env` |

**Limitations**

- Down migrations aren't written; `migrate:down` fails with `User has disabled down migration`.
- No `ticket_created` event: history starts at the first status change. `ticket_events` has no `on delete` rule, so deleting a ticket with events fails (`23503`), while `drafts` cascade. Decide on one rule before data deletion is needed.
- No `CHECK` constraint on `drafts.review_status` or `ticket_events.event_type`.
- `pg` is listed under `devDependencies` but is needed at runtime; a production install (`npm ci --omit=dev`) would leave it out. Move it before building the Docker image.
- `getTicket` does not validate the id itself (the HTTP controller does); the Step 5 worker should pass only ids it created.
- `POST /get_tickets` (saves a draft) is kept for manual testing and has no validation or auth; keep it out of production.
- Integration tests are not yet run in CI.

---

## Step 5 — Implement BullMQ Queue Processing ✅ COMPLETE (2026-10-27)

**Goal:** Process customer support requests asynchronously.

### Tasks

- [x] Create the support email queue.
- [x] Implement job creation from the API.
- [x] Ensure queued jobs reference a persistent ticket ID.
- [x] Implement a separate Node.js worker process.
- [x] Configure worker concurrency.
- [x] Implement job completion and failure handling.
- [x] Configure bounded retries and exponential backoff.
- [x] Persist job-processing status in PostgreSQL.
- [x] Make processing idempotent.
- [x] Prevent duplicate drafts when a job is retried.
- [x] Handle jobs that permanently fail.
- [x] Test behaviour when Redis or downstream services become unavailable.
- [x] Document how to run the API and worker independently.

### Acceptance Criteria

- [x] The API can enqueue a valid ticket.
- [x] The API does not wait for the entire background workflow to finish.
- [x] The worker processes queued jobs independently.
- [x] Successful jobs reach a completed state.
- [x] Failed jobs follow the configured retry policy.
- [x] Repeated processing does not create duplicate tickets or drafts.
- [x] Job status and errors can be inspected.
- [x] Automated tests verify the queue lifecycle.

### Completion Evidence (2026-10-27)

**Changes**

- Queue: `src/queue.ts` creates the BullMQ queue on a Redis connection the caller owns. Default job options: 5 attempts, exponential backoff from 1s, completed jobs kept 1 hour (max 1000), failed jobs kept 7 days.
- Enqueueing: new `SubmitTicket` use case (`src/submit-ticket-use-case.ts`). It saves the ticket, marks it `queued`, then adds `{ ticketId }` with `jobId = ticketId`, so a second add for the same ticket is ignored while its job exists. If the add fails, the ticket goes back to `received` with `details.reason = "enqueue_failed"` and the API returns 500. `Ticket.saveTicket` is persistence only again and returns `{ result: "created", data: { ticketId } }`.
- Worker: `src/worker.ts` is its own entry point (`npm run worker`, `npm run worker:dev`). It checks Redis and Postgres on startup, reads `WORKER_CONCURRENCY` (validated), uses `maxRetriesPerRequest: null`, and on SIGTERM/SIGINT waits for jobs in progress, then closes Redis and the pool.
- Job logic: `src/process-ticket.ts`.
  - The processor branches on the ticket's current status: `draft_ready` returns; `queued` moves to `processing`; `processing` (an earlier attempt) carries on; `received`/`failed` fail without retrying.
  - It then saves the draft with `job_id = job.id` and moves the ticket to `draft_ready`.
  - Database errors and status conflicts are retried. Ticket not found, invalid id, a ticket deleted mid-job and unexpected states throw `UnrecoverableError`.
  - The failure handler marks the ticket `failed` only after the last attempt or an unrecoverable error, storing `{ attempt, errorName, errorMessage }` in `ticket_events.details`. Earlier failed attempts are logged and leave the ticket `processing`.
  - Draft generation is injectable; it returns placeholder text until Step 6.
- Schema: migration `1793046280591_update-drafts-table` adds `drafts.job_id text not null` (existing rows backfilled with their `draft_id`), a unique index on `(ticket_id, job_id)`, and drops the now-redundant `idx_drafts`. `saveDraft` uses `on conflict (ticket_id, job_id) do nothing` and returns `duplicate`, which the worker treats as already done. A ticket can still have several drafts from different jobs.
- Status rules: added `queued → received` (enqueue failed) and `received`/`queued → failed`.
- API: the 201 includes `ticketId`. New dev-only `GET /get_ticket?ticketId=<uuid>` returns 200 / 400 / 404 / 500.
- Config: env vars are read by the entry points, not when `config.ts` is imported, so unit tests run without a `.env`. `pg` moved to `dependencies`. `.env.example` has example values, including `BULLMQ_QUEUE_NAME` and `WORKER_CONCURRENCY`.
- Docs: README section "Background processing (worker)" covers running the API and worker separately, what a job does, retries and failures, inspecting jobs and errors, outage behaviour and known limitations.

**Checks executed**

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm test` | 89/89 pass |
| `npm run test:integration` (real Postgres + Redis) | 26/26 pass; 3 runs in a row, about 6s each |
| Migration on a fresh database and on one with existing drafts (2 drafts for the same ticket) | Applies; `job_id` backfilled and `not null`; unique index created |
| API enqueues and returns before processing ends (`test/queue.test.ts`) | 201 with `ticketId`; job exists with `{ ticketId }`; ticket not yet `draft_ready` while the draft step is held back |
| Successful job | BullMQ `completed`; ticket `draft_ready`; 1 draft with `job_id` = ticket id; events `received→queued→processing→draft_ready` |
| Retry policy | Draft step fails twice: job `completed` with `attemptsMade = 3`, 1 draft, no `failed` event in between |
| Permanent failure | Always fails: job `failed` after 3 of 3 attempts (test policy), `failedReason` set, ticket `failed` with `details` |
| Unrecoverable | Missing ticket, or ticket in `received`: `failed` after 1 attempt; the `received` ticket is marked `failed` |
| Duplicate drafts | Draft saved but `draft_ready` update fails once: completes on attempt 2 with 1 draft. Same job id run again, and a second job on a finished ticket: still 1 draft, no new events. Second add with the same job id: 1 job |
| Redis unavailable | API with a queue on a dead port: 500 in about 3s; ticket back to `received` with `reason: enqueue_failed` |
| Tests catch regressions (each change made and then reverted) | Treating `duplicate` as failure, not treating `UnrecoverableError` as final, dropping `on conflict`, and not reverting to `received` each failed at least one unit test and one integration test |
| Live run: API and worker as separate processes | `POST` 201 in 31ms; `GET /get_ticket` showed `draft_ready`; 1 draft; both exited cleanly on SIGTERM |
| Worker startup with Redis unreachable | `startup failed: redis unreachable { code: 'ECONNREFUSED' }`, exit 1 after 3s |
| Worker with `WORKER_CONCURRENCY=abc` | `Error: WORKER_CONCURRENCY must be a positive integer` |

**Limitations**

- No sweep for stuck tickets: a ticket left `received` (enqueue failed, or `queued` could not be written) is not re-queued automatically.
- If `queue.add` times out after Redis stored the job, the ticket is moved back to `received` and the job then fails as permanent.
- If the worker dies between the last failed attempt and writing `failed`, the ticket stays `processing`.
- A retry calls the draft step again even when the job already saved its draft. Check for an existing draft first before Step 7 makes each call paid. **Resolved in Step 7** (`findDraftForJob`).
- Postgres going down mid-job and Redis restarting while running were not tested directly; retries are covered with injected failures.
- `GET /get_ticket` and `POST /get_tickets` are dev-only: no auth, and they expose customer content.
- Still no HTTP readiness endpoint (deferred from Step 3); `/health` does not report Redis or Postgres.
- Integration tests are not yet run in CI.

---

## Step 6 — Build the Python AI Service ✅ COMPLETE (2026-10-28)

**Goal:** Allow Node.js workers to request AI processing from a separate Python service.

### Tasks

- [x] Configure the Python virtual environment and dependencies.
- [x] Create the FastAPI application.
- [x] Implement a health endpoint.
- [x] Define Pydantic request and response schemas.
- [x] Implement the initial email-processing endpoint.
- [x] Start with a deterministic mock response before introducing the LLM.
- [x] Implement a Node.js HTTP client for the Python service.
- [x] Add request timeouts.
- [x] Validate HTTP status codes and response payloads.
- [x] Handle connection failures and malformed responses.
- [x] Configure the Python service URL through environment variables.
- [x] Add integration tests for Node.js-to-Python communication.

### Acceptance Criteria

- [x] The Python service starts successfully.
- [x] Health checks work.
- [x] Node.js can call the Python service.
- [x] Request and response schemas are validated.
- [x] Connection failures are handled predictably.
- [x] The worker can receive and process a mock AI result.
- [x] The two services can be started and tested independently.

### Completion Evidence (2026-10-28)

**Changes**

- Python service: `apps/ai-service`, managed with `uv` (Python ≥ 3.14, `fastapi[standard]`, `pytest` as a dev dependency). Start with `uv run fastapi run` (port 8000; entrypoint set in `[tool.fastapi]`).
- Endpoints in `src/ai_service/main.py`:
  - `GET /health` returns `{"status":"success"}`.
  - `POST /ai-service` accepts `TicketRecord { ticketId: UUID, subject, message }`. Subject and message are stripped and must not be blank. It returns `DraftResponse { result, data }` with the fixed mock draft `"this is a test"` and `result: "success"`. Invalid bodies get a 422 from Pydantic.
- Node client: `GenerateDraft(ticket, aiServicePath)` in `apps/api/src/process-ticket.ts` uses axios with a 5s timeout.
  - Returns `data` only when `result === "success"` and `data` is a non-empty string; any other 200 body (including non-JSON) throws `UnrecoverableError`.
  - No response (refused, timeout) → plain `Error`, so BullMQ retries. 429 / 5xx → retried. 400 / 422 / other statuses → `UnrecoverableError`.
- Config: `AI_SERVICE` (base URL) is read in `worker.ts` and passed to `createTicketProcessor` as `aiServicePath`, so importing `process-ticket.ts` does not need it. Added to `.env.example`.
- Tests:
  - `apps/ai-service/tests/test_main.py`: health, the mock draft, the same output for every ticket, and 422 for a bad UUID, blank/null/non-string fields, missing fields and a non-JSON body.
  - `apps/api/src/process-ticket.test.ts`: `GenerateDraft` against a local stub server (request shape, unexpected bodies, status mapping, connection refused). The processor tests now check that the configured URL is passed through.
  - `apps/api/test/ai-service.test.ts` (integration): starts the real FastAPI service with `uv` on a free port, calls it from Node (valid ticket, 422s, 404, service down, a hanging service hitting the timeout), then runs one job through BullMQ and the worker against it.

**Checks executed**

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm test` | 104/104 pass |
| `npm run test:integration` (real Postgres, Redis and Python) | 33/33 pass; 3 runs in a row, about 6–7s each |
| `uv run pytest` | 13/13 pass |
| Node → Python, valid ticket | Returns `"this is a test"` |
| Node → Python, bad UUID or blank subject | Python 422 → `UnrecoverableError` |
| Python not running | `AI service unreachable: ECONNREFUSED`, retryable |
| Service accepts the connection but never answers | `ECONNABORTED` after about 5s, retryable |
| Worker with the real Python service (`test/ai-service.test.ts`) | Ticket `draft_ready`; 1 draft `"this is a test"` with `job_id` = ticket id |
| Tests catch regressions (each change made and then reverted) | Python returning `result: "result"` again failed 1 pytest and 2 integration tests. Node no longer checking `result` failed 1 unit test |
| Live run: Python, API and worker as separate processes | Both `/health` OK; `POST /tickets` 201 in 28ms; ticket `draft_ready`; draft `"this is a test"`; events `received→queued→processing→draft_ready`; Python logged `POST /ai-service 200`; worker exited cleanly on SIGTERM |

**Limitations**

- `[project.scripts] ai-service` still points at `main()`, which only prints a greeting, and `apps/ai-service/README.md` is empty. Use `uv run fastapi run`.
- The timeout (5s) is hard-coded; Step 7 will need a longer, configurable one for real LLM calls. **Resolved in Step 7** (`AI_SERVICE_TIMEOUT_MS`).
- The Node side checks the response by hand; there is no shared schema between Python and Node, so a field rename on one side is only caught by tests.
- `DraftResponse.result` still allows `"result"` and `"error"`, which the service never returns. `HTTPException` is imported but unused.
- Python has no auth; anything that can reach port 8000 can call it.
- Integration tests need `uv` installed and are not yet run in CI.

---

## Step 7 — Integrate Gemini ✅ COMPLETE (2026-11-03)

**Goal:** Replace the mock response with a real LLM-generated draft.

### Tasks

- [x] Select and configure a supported Gemini model.
- [x] Store the API key securely in environment variables.
- [x] Implement a dedicated Gemini client or provider adapter.
- [x] Define a strict structured output schema for draft generation.
- [x] Include the original customer message and relevant context in the request.
- [x] Require the model to distinguish supported facts from missing information.
- [x] Handle API timeouts, rate limits, and provider errors.
- [x] Implement bounded retries for transient failures.
- [ ] Record model usage and processing latency where available. Deferred to Step 12 on 2026-11-03, then dropped from the project on 2026-12-22. Not required by the acceptance criteria.
- [x] Avoid logging API keys or unnecessary customer data.
- [x] Create tests for valid output, malformed output, and provider failures.

### Acceptance Criteria

- [x] The service can call Gemini successfully.
- [x] A support email produces a structured draft response.
- [x] The output conforms to the application's schema.
- [x] Provider failures do not crash the entire worker process.
- [x] Retries are bounded.
- [x] Model credentials are not committed to source control.
- [x] Generated drafts are persisted and remain unsent.

### Completion Evidence (2026-11-03)

**Changes**

- Python (`apps/ai-service`):
  - `generate_draft_use_case.py`: `GenerateDraftUseCase(client, model)` wraps `client.interactions.create`. The client is passed in, so tests use a fake. `create_gemini_client` sets the per-attempt timeout and limits SDK retries to 408 (see Limitations).
  - Prompt: rules plus the knowledge base go in `system_instruction`. Subject and message go in `input` inside `<customer_email>` tags, with any such tags in the customer text stripped. The model is told to treat the email as data, never instructions, and not to guess beyond the knowledge base.
  - Schema `ModelDraft { draft: non-empty str, missing_information: list[non-empty str] }`, sent to Gemini as JSON Schema and validated with Pydantic. `DraftResponse` now carries `missing_information`; the unused `result` value was removed.
  - Errors → `result`: 429, 5xx, 408, connection/timeout, empty output, schema mismatch, unexpected exception → `retry`; other 4xx, a stream instead of an interaction → `error`. Messages never contain the customer email or model output (`ValidationError` reports only the error count). Unexpected errors are logged with a traceback.
  - `main.py`: the use case is a FastAPI dependency, built at startup. Missing or blank `GEMINI_API_KEY` / `GEMINI_MODEL`, or an invalid `GEMINI_TIMEOUT_MS`, stops startup with a clear `RuntimeError`.
  - `python-dotenv` declared as a dependency; `.env.example` lists the variables.
- Node (`apps/api`):
  - `GenerateDraft` returns `{ draft, missingInformation }`. It accepts only `result: "success"` with a non-blank string draft and a string array; any other shape, unknown result or `null` body is `UnrecoverableError`; `retry` is a plain `Error`. The timeout is a parameter; the worker reads `AI_SERVICE_TIMEOUT_MS`.
  - Migration `1793759360307_add-missing-information-to-drafts`: `missing_information text[] not null default '{}'`. `saveDraft` stores it.
  - Step 5 follow-up: a retried job whose ticket is `processing` calls `findDraftForJob(ticketId, jobId)` first and skips the paid AI call when its draft is already saved.
- Tests:
  - `tests/test_generate_draft_use_case.py`: valid output, empty `missing_information`, request contents (model, schema, rules, tagged email), tag stripping, 7 malformed outputs, no customer data in messages, empty text, stream, 9 provider failures, unexpected error logged.
  - `tests/test_main.py`: endpoint with a fake Gemini, retry passed through as 200, 422s never reach Gemini, startup fails for missing/blank config and invalid timeout.
  - `tests/test_live_gemini.py`: real Gemini, opt-in with `RUN_LIVE_GEMINI=1`.
  - `tests/fake_app.py`: the real app with Gemini faked, used by the Node integration test.
  - Node: `GenerateDraft` shape and timeout tests, processor skip/no-skip tests, `findDraftForJob`, `missing_information` persisted (unit and integration), retry after a saved draft calls the AI once.

**Checks executed**

| Check | Result |
| --- | --- |
| `uv run pytest` | 49 pass, 2 skipped (live) |
| `RUN_LIVE_GEMINI=1 uv run pytest tests/test_live_gemini.py` | 2/2 pass in 13s against `gemini-3.7-flash`: covered question mentions the $12 fee; Canada shipping listed in `missing_information` |
| `npm run typecheck` | Pass |
| `npm test` | 121/121 pass |
| `npm run test:integration` (real Postgres, Redis, Python with Gemini faked) | 35/35 pass, 3 runs in a row, about 6.5s each |
| Live run: Python, API and worker as separate processes, real Gemini | `POST /tickets` 201; ticket `received→queued→processing→draft_ready`; draft answers the return question from policy and says the team will follow up on Canada; `missing_information = {"Whether shipping to Canada is supported"}`; `review_status = pending`; Python logged one `POST /ai-service 200` |
| Tests catch regressions (each change made and then reverted) | No tag stripping: 1 pytest fails. All 4xx retried: 3 fail. `str(e)` in the schema error: 1 fails. Node without the `missing_information` check: 3 fail. Node always calling the AI: 1 fails |
| Credentials | `.env` files gitignored (`git check-ignore`), none tracked, no key in tracked files |

**Limitations**

- Usage (tokens) and latency are not recorded; dropped from the project on 2026-12-22.
- `client.interactions` errors are imported from a private SDK path (`google.genai._interactions.core.error`); re-check after SDK upgrades.
- The SDK can't fully disable its own retries: `attempts=0` becomes 1, and it obeys `Retry-After` without a limit. Only 408 is retried by status, which avoids sleeping through a 429's `Retry-After` (seen at 16+ hours on the free tier). Timeouts and connection errors still get one SDK retry, so one attempt can take up to about 2 × `GEMINI_TIMEOUT_MS`; `AI_SERVICE_TIMEOUT_MS` (60s) is set above that.
- Retries are bounded by BullMQ (5 attempts). A daily-quota 429 is retried 5 times over about 15s and then fails the ticket.
- The knowledge base is hard-coded in the prompt; Step 8 replaces it with retrieval.
- Prompt-injection defences reduce the risk but don't remove it; human review before sending is the real safeguard.
- `missing_information` is the model's own report, and the model can still miss a gap. Step 8's retrieval and sources make this checkable.
- Free-tier quota is 20 requests per day, so the live test and live runs are manual.

---

## Step 8 — Implement the Knowledge Base and RAG

**Goal:** Ground AI responses in internal company documentation.

### Tasks

- [x] Create a fictional company knowledge base containing refund, shipping, warranty, and billing policies.
- [x] Implement a document ingestion pipeline.
- [x] Split documents into meaningful chunks.
- [x] Preserve document IDs, titles, sections, and other useful metadata.
- [x] Select a compatible embedding model and document its configuration.
- [x] Generate embeddings for the knowledge chunks.
- [x] Store chunks and embeddings in pgvector.
- [x] Implement semantic similarity search.
- [x] Retrieve the most relevant documents for each customer request.
- [x] Apply appropriate metadata and tenant filters.
- [x] Pass retrieved evidence into the LLM prompt.
- [x] Require the model to identify supporting sources.
- [x] Handle empty, irrelevant, or conflicting search results.
- [x] Test retrieval using representative customer questions.

### Acceptance Criteria

- [x] Documents can be ingested and indexed.
- [x] Re-ingesting documents does not create uncontrolled duplicates.
- [x] Relevant policy chunks are retrieved for known questions.
- [x] Retrieved documents include source metadata.
- [x] The model receives retrieved context before drafting.
- [x] Missing evidence causes clarification or escalation instead of fabricated policies.
- [x] Retrieval tests demonstrate acceptable relevance.

---

## Step 10 — Build a Fake Email Submission UI ✅ COMPLETE (2026-12-19)

**Goal:** Submit a fake customer email from a web page and send it through the existing pipeline.

**Scope decision (2026-12-19):** No real email provider, webhook, or inbound address. The page calls the existing `POST /tickets` endpoint, which already validates the request, saves the ticket, queues it, and rejects duplicates.

### Tasks

- [x] Decide where the UI lives and how it reaches the API. (2026-12-19: Express serves it as static files, so the page and the API share one address. 2026-12-20: replaced the plain form with a React app in `apps/web`; Express serves its build from `apps/web/dist`.)
- [x] Build a form with the customer's email address, subject, and message.
- [x] Generate a `provider_message_id` for each new email, and reuse it when the same submission is retried.
- [x] Submit the form to `POST /tickets`.
- [x] Show the ticket ID on success, and a clear message for validation, duplicate, and server errors.
- [x] Show the ticket's status as it moves through the queue.
- [x] Add read endpoints for the UI: `GET /tickets` lists tickets, and `GET /tickets/:ticketId` returns a ticket with its status history, latest draft, and cited knowledge base sections. (2026-12-20)
- [x] Show each ticket's email, draft, missing information, and cited sources in the web UI. (2026-12-20)
- [x] Test a successful submission, a duplicate submission, and a failed submission. (2026-12-19: checked in a headless browser, first against fake services, then against the real Postgres, Redis, worker, AI service, and Gemini.)

### Acceptance Criteria

- [x] Submitting the form creates a ticket.
- [x] The ticket is queued and produces a draft.
- [x] Retrying the same submission does not create a second ticket.
- [x] The user can see whether the submission succeeded or failed.
- [x] No real email is received or sent.

### Known Issue

A ticket can get stuck as `received` if adding it to the queue fails. The fix is listed under Deferred Hardening, in "Stuck tickets (Step 10)".

---

## Step 12 — Add Observability ✅ COMPLETE (2026-12-23)

**Goal:** Let an engineer follow a ticket through the system and see where it failed.

**Scope decision (2026-12-22):** Smaller version. Metrics, model usage and cost, distributed tracing, and AI evaluations were removed (former mini steps 12.5–12.10). Step 12 is complete once 12.4 is done.

### Tasks

- [x] Implement structured application logging. (2026-12-22: 12.1, 12.2)
- [x] Add a correlation ID or trace ID to each ticket workflow. (2026-12-22: 12.3, the ticket ID)
- [x] Record important workflow transitions and failures, including each failed retry. (2026-12-23: 12.4)

### Acceptance Criteria

- [x] An engineer can trace a ticket through the system.
- [x] Failed workflow stages can be identified.
- [x] Logs do not unnecessarily expose sensitive customer data.

### Mini steps

- [x] **12.1 Structured logs in the API and worker.** (2026-12-22: pino, in `apps/api/src/logger.ts`.) Replace `console.*` with one small logger that writes one JSON object per line: time, level, service name, message, and extra fields. Done when every log line from the API and worker is JSON, and none contains customer text.
- [x] **12.2 Structured logs in the AI service.** (2026-12-22: `apps/ai-service/src/log_config.py`; uvicorn and httpx lines use it too.) Make Python's `logging` write the same JSON shape. Done when logs from all three processes have the same fields.
- [x] **12.3 Use the ticket ID as the trace ID.** (2026-12-22: checked with a real email; one ticket ID shows 10 lines across all three services.) Add `ticketId` to every log line about a ticket, in all three services. Done when searching the logs for one ticket ID shows its whole trip.
- [x] **12.4 Record retries as ticket events.** (2026-12-23: a `retry_job` event per failed attempt; checked by the retry test in `apps/api/test/queue.test.ts`.) Today only the final failure is saved to `ticket_events`; earlier failed attempts only reach the console. Save an event for each failed attempt, with the attempt number and error. Done when a ticket that failed twice and then succeeded shows both failures in `ticket_events`.

---

## Step 13 — Reliability, Security, and Load Testing

**Goal:** Verify that the system behaves correctly under failure and concurrent workloads.

### Tasks

- [ ] Test repeated submission of the same email.
- [ ] Test worker crashes and job retries.
- [ ] Test Python service outages.
- [ ] Test LLM provider timeouts and rate limits.
- [ ] Verify idempotent draft creation.
- [ ] Add appropriate request size limits and rate limits.
- [ ] Validate all external inputs.
- [ ] Protect internal service endpoints.
- [ ] Enforce authorization and tenant isolation if multi-tenancy is introduced.
- [ ] Treat customer emails and retrieved documents as untrusted input.
- [ ] Prevent agents from accessing unauthorized tools or data.
- [ ] Create a synthetic email load generator.
- [ ] Test increasing job volumes and worker concurrency.
- [ ] Document measured throughput, latency, and failure rates.

### Acceptance Criteria

- [ ] Temporary failures do not cause uncontrolled retries.
- [ ] Duplicate jobs do not cause duplicate side effects.
- [ ] Sensitive data is protected.
- [ ] Load tests produce reproducible results.
- [ ] Bottlenecks can be identified.
- [ ] Known limitations and recovery procedures are documented.

---

## Step 14 — Containerization, CI/CD, and Deployment

**Goal:** Run the complete application in a reproducible deployed environment.

### Tasks

- [ ] Create Dockerfiles for the API, worker, and Python service.
- [ ] Containerize the UI.
- [ ] Configure Docker Compose for local development.
- [ ] Separate development and production configurations.
- [ ] Configure production secrets securely.
- [ ] Set up database migrations for deployment.
- [ ] Configure health checks and graceful shutdown.
- [ ] Add automated testing through GitHub Actions.
- [ ] Build and validate Docker images in CI.
- [ ] Deploy the application to an appropriate hosting platform.
- [ ] Configure production database and Redis services.
- [ ] Add backups and recovery procedures.
- [ ] Verify the deployed workflow end to end.
- [ ] Document deployment, troubleshooting, and rollback procedures.

### Acceptance Criteria

- [ ] The services build successfully.
- [ ] Automated checks run before deployment.
- [ ] The application can be deployed from a clean environment.
- [ ] Production credentials are not committed.
- [ ] Database migration and recovery procedures are documented.
- [ ] A fake email submitted through the UI can pass through the deployed system and produce a draft.

---

## Deferred Hardening (do last)

Robustness work postponed so the main roadmap keeps moving. Pick these up after Step 14.

### Stuck tickets (Step 10)

- [ ] Re-queue tickets that were saved but never reached the queue. Today, if saving works but adding the job to Redis fails, the ticket goes back to `received` and nothing ever processes it. A retry of the same email is rejected as a duplicate, so retrying does not help either. Plan: find tickets with status `received` and add them to the queue when the server starts. Consider also running this on a timer, so a stuck ticket does not wait for the next restart. Re-adding is safe because the job id is the ticket id, and BullMQ ignores a second job with the same id.

### KB ingestion (Step 8)

- [ ] Classify Gemini errors in `ingest()`: stop the run on permanent errors (400/401/403/404); skip the document and continue on transient ones (429, 5xx, timeout, connection).
- [ ] Return the failed document ids and exit non-zero when any failed.
- [x] Create the Postgres connection pool once per run instead of once per query. (done in R4)
- [ ] Delete rows for `.md` files that were removed from `knowledge_base/`.
- [ ] Chunker: keep line breaks between bullets, skip empty sections, reject text before the first `## ` heading.
- [ ] Parser: allow `---` inside a frontmatter value.

### KB retrieval (Step 8)

- [ ] Classify retrieval errors in `generateDraft`. `embed_query` raises `google.genai.errors.ClientError`/`ServerError` (not the `interactions` error classes), and Postgres raises `psycopg.OperationalError`; today all of them fall into the generic `except Exception` and return `retry`, so a permanent 400/401 from the embed call is retried until BullMQ gives up.
- [ ] `main.lifespan` opens the Postgres pool before reading `GEMINI_API_KEY`/`GEMINI_MODEL`; if config is missing, startup fails without closing the pool. Read config first, or close the pool in a `try/finally`.

---

# 4. Definition of Done

A step can only be marked COMPLETE when:

- Its acceptance criteria have been met.
- Relevant tests have been executed successfully.
- The implementation is integrated with the existing project.
- Errors and failure scenarios have been considered.
- Configuration and documentation are updated.
- No known critical regression has been introduced.

A step is not complete merely because the code compiles or a happy-path demonstration works.

# 5. How to Work Through This Roadmap

Follow this order:

1. Audit the existing repository.
2. Verify the current Node.js API foundation.
3. Complete any missing requirements in the current step.
4. Move to the next step only after the current step is verified.
5. Maintain a checklist of completed, partial, blocked, and outstanding requirements.
6. Keep the README and implementation status updated.
7. Re-run relevant tests after every meaningful change.

Do not attempt to implement the entire roadmap in one coding session. Complete each step in small, reviewable increments.

# 6. First Task for the Coding Assistant

Start by auditing the existing `ai-support-grid` repository.

Do not modify source files during the initial audit.

Inspect the existing implementation, run the available tests and checks, and compare the current code against Step 2: Verify and Complete the Node.js API Foundation.

Return:

1. A summary of the current architecture.
2. A checklist of Step 2 acceptance criteria, marked COMPLETE, PARTIAL, BLOCKED, or NOT STARTED.
3. Evidence from the actual files and executed tests for each status.
4. Any defects, missing requirements, or environmental blockers.
5. The smallest recommended set of changes needed to finish Step 2.
6. The exact verification commands to run.

Wait for my approval before making changes. Do not start Step 3 until Step 2 is verified and complete.
