# AI Support Grid — Engineering Roadmap and Implementation Checklist

## 1. Project Overview

Build an automated customer support agent orchestration system using Node.js, Python, asynchronous job processing, vector search, and LLM-powered agents.

The system will receive inbound customer emails, queue them for background processing, retrieve relevant company knowledge, route requests to specialized AI agents, and generate response drafts for human approval.

### Architecture Decisions

- **Backend API:** Node.js with TypeScript.
- **AI service:** Python with FastAPI.
- **LLM provider:** Gemini.
- **Task queue:** BullMQ.
- **Queue backend:** Redis.
- **Database:** PostgreSQL.
- **Vector database:** Prefer pgvector for the initial MVP unless the existing implementation or architecture decisions specify otherwise.
- **Response handling:** Draft responses only. Never automatically send customer emails in the MVP.
- **Email ingestion:** Begin with a development endpoint or mock email provider; add a real inbound email webhook later.
- **Agent orchestration:** Begin with an explicit Python workflow; introduce an orchestration framework only when justified.
- **Deployment:** Docker-based services, followed by CI/CD and production deployment.

### Current Project Status

The repository already exists and contains the initial service structure.

The Node.js API foundation has been coded, but it must be verified before it is marked complete.

**As of 2026-10-23:** Steps 1–4 are complete. Step 5 (BullMQ queue processing) is next.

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
16. Preserve the decisions already made: Gemini, BullMQ, and human-reviewed drafts.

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

## Step 5 — Implement BullMQ Queue Processing

**Goal:** Process customer support requests asynchronously.

### Tasks

- [ ] Create the support email queue.
- [ ] Implement job creation from the API.
- [ ] Ensure queued jobs reference a persistent ticket ID.
- [ ] Implement a separate Node.js worker process.
- [ ] Configure worker concurrency.
- [ ] Implement job completion and failure handling.
- [ ] Configure bounded retries and exponential backoff.
- [ ] Persist job-processing status in PostgreSQL.
- [ ] Make processing idempotent.
- [ ] Prevent duplicate drafts when a job is retried.
- [ ] Handle jobs that permanently fail.
- [ ] Test behaviour when Redis or downstream services become unavailable.
- [ ] Document how to run the API and worker independently.

### Acceptance Criteria

- [ ] The API can enqueue a valid ticket.
- [ ] The API does not wait for the entire background workflow to finish.
- [ ] The worker processes queued jobs independently.
- [ ] Successful jobs reach a completed state.
- [ ] Failed jobs follow the configured retry policy.
- [ ] Repeated processing does not create duplicate tickets or drafts.
- [ ] Job status and errors can be inspected.
- [ ] Automated tests verify the queue lifecycle.

---

## Step 6 — Build the Python AI Service

**Goal:** Allow Node.js workers to request AI processing from a separate Python service.

### Tasks

- [ ] Configure the Python virtual environment and dependencies.
- [ ] Create the FastAPI application.
- [ ] Implement a health endpoint.
- [ ] Define Pydantic request and response schemas.
- [ ] Implement the initial email-processing endpoint.
- [ ] Start with a deterministic mock response before introducing the LLM.
- [ ] Implement a Node.js HTTP client for the Python service.
- [ ] Add request timeouts.
- [ ] Validate HTTP status codes and response payloads.
- [ ] Handle connection failures and malformed responses.
- [ ] Configure the Python service URL through environment variables.
- [ ] Add integration tests for Node.js-to-Python communication.

### Acceptance Criteria

- [ ] The Python service starts successfully.
- [ ] Health checks work.
- [ ] Node.js can call the Python service.
- [ ] Request and response schemas are validated.
- [ ] Connection failures are handled predictably.
- [ ] The worker can receive and process a mock AI result.
- [ ] The two services can be started and tested independently.

---

## Step 7 — Integrate Gemini

**Goal:** Replace the mock response with a real LLM-generated draft.

### Tasks

- [ ] Select and configure a supported Gemini model.
- [ ] Store the API key securely in environment variables.
- [ ] Implement a dedicated Gemini client or provider adapter.
- [ ] Define a strict structured output schema for draft generation.
- [ ] Include the original customer message and relevant context in the request.
- [ ] Require the model to distinguish supported facts from missing information.
- [ ] Handle API timeouts, rate limits, and provider errors.
- [ ] Implement bounded retries for transient failures.
- [ ] Record model usage and processing latency where available.
- [ ] Avoid logging API keys or unnecessary customer data.
- [ ] Create tests for valid output, malformed output, and provider failures.

### Acceptance Criteria

- [ ] The service can call Gemini successfully.
- [ ] A support email produces a structured draft response.
- [ ] The output conforms to the application's schema.
- [ ] Provider failures do not crash the entire worker process.
- [ ] Retries are bounded.
- [ ] Model credentials are not committed to source control.
- [ ] Generated drafts are persisted and remain unsent.

---

## Step 8 — Implement the Knowledge Base and RAG

**Goal:** Ground AI responses in internal company documentation.

### Tasks

- [ ] Create a fictional company knowledge base containing refund, shipping, warranty, and billing policies.
- [ ] Implement a document ingestion pipeline.
- [ ] Split documents into meaningful chunks.
- [ ] Preserve document IDs, titles, sections, and other useful metadata.
- [ ] Select a compatible embedding model and document its configuration.
- [ ] Generate embeddings for the knowledge chunks.
- [ ] Store chunks and embeddings in pgvector.
- [ ] Implement semantic similarity search.
- [ ] Retrieve the most relevant documents for each customer request.
- [ ] Apply appropriate metadata and tenant filters.
- [ ] Pass retrieved evidence into the LLM prompt.
- [ ] Require the model to identify supporting sources.
- [ ] Handle empty, irrelevant, or conflicting search results.
- [ ] Test retrieval using representative customer questions.

### Acceptance Criteria

- [ ] Documents can be ingested and indexed.
- [ ] Re-ingesting documents does not create uncontrolled duplicates.
- [ ] Relevant policy chunks are retrieved for known questions.
- [ ] Retrieved documents include source metadata.
- [ ] The model receives retrieved context before drafting.
- [ ] Missing evidence causes clarification or escalation instead of fabricated policies.
- [ ] Retrieval tests demonstrate acceptable relevance.

---

## Step 9 — Implement the Multi-Agent Workflow

**Goal:** Route support requests to specialized AI components.

### Tasks

- [ ] Define a shared workflow state schema.
- [ ] Implement a Triage Agent that classifies incoming emails.
- [ ] Define supported categories: refund, shipping, billing, technical support, and general inquiry.
- [ ] Define priority and escalation rules.
- [ ] Implement specialist workflows for the supported categories.
- [ ] Provide each specialist with relevant retrieved context.
- [ ] Implement a response drafting stage.
- [ ] Implement a Quality Review Agent.
- [ ] Verify that the draft answers the customer's question.
- [ ] Verify that important factual claims have supporting evidence.
- [ ] Detect missing information and conflicting policies.
- [ ] Escalate high-risk or unsupported requests to human review.
- [ ] Persist each stage's status and significant decisions.
- [ ] Handle failures at individual workflow stages.
- [ ] Test the complete workflow with representative emails.

### Acceptance Criteria

- [ ] Incoming requests are assigned a category.
- [ ] The appropriate specialist workflow runs.
- [ ] Retrieved context is available to the drafting stage.
- [ ] The reviewer can flag unsupported claims and missing evidence.
- [ ] Escalation rules are enforced by application logic.
- [ ] Workflow results are saved to PostgreSQL.
- [ ] Failures can be diagnosed by examining ticket events and logs.
- [ ] No workflow automatically sends customer emails.

Do not introduce a multi-agent framework unless the current implementation demonstrates a clear need for one.

---

## Step 10 — Add Real Email Ingestion

**Goal:** Accept actual inbound emails through a provider webhook.

### Tasks

- [ ] Select an inbound email provider.
- [ ] Configure an inbound support email address.
- [ ] Implement a webhook endpoint.
- [ ] Verify webhook signatures.
- [ ] Retrieve the complete email body using the provider's API when necessary.
- [ ] Normalize email metadata.
- [ ] Filter unwanted auto-replies and obvious processing loops.
- [ ] Deduplicate provider events.
- [ ] Persist the ticket before acknowledging successful processing.
- [ ] Enqueue the ticket for background processing.
- [ ] Handle provider retries safely.
- [ ] Test duplicate webhook deliveries and malformed events.

### Acceptance Criteria

- [ ] A real inbound email creates a ticket.
- [ ] The ticket is queued for processing.
- [ ] Duplicate webhook deliveries do not create duplicate tickets.
- [ ] Invalid webhook requests are rejected.
- [ ] Provider failures are handled safely.
- [ ] The webhook acknowledges requests promptly.
- [ ] Outbound email sending remains disabled in the MVP.

---

## Step 11 — Build Human Review and Approval

**Goal:** Let support representatives inspect and approve AI-generated drafts.

### Tasks

- [ ] Create API endpoints for listing tickets.
- [ ] Create an endpoint for retrieving a ticket and its processing history.
- [ ] Create an endpoint for viewing a draft and its supporting documents.
- [ ] Implement draft approval and rejection.
- [ ] Store reviewer decisions and timestamps.
- [ ] Prevent unauthorized users from approving drafts.
- [ ] Ensure approval applies to the correct draft version.
- [ ] Build a simple dashboard to review pending drafts.
- [ ] Display the original email, classification, evidence, draft, and review status.
- [ ] Test approval and rejection workflows.

### Acceptance Criteria

- [ ] A reviewer can inspect a ticket and its draft.
- [ ] Supporting knowledge sources are visible.
- [ ] A reviewer can approve or reject a draft.
- [ ] Review decisions are persisted.
- [ ] Unauthorized review actions are rejected.
- [ ] No customer email is sent merely because a draft was generated.

For the MVP, approval records the decision. Email delivery can be implemented as a separate, explicitly authorized future capability.

---

## Step 12 — Add Observability and AI Evaluations

**Goal:** Measure system reliability, performance, and AI quality.

### Tasks

- [ ] Implement structured application logging.
- [ ] Add a correlation ID or trace ID to each ticket workflow.
- [ ] Record important workflow transitions and failures.
- [ ] Measure queue wait time and job-processing latency.
- [ ] Track retries, failures, and permanently failed jobs.
- [ ] Record model usage and estimated costs where available.
- [ ] Add distributed tracing where practical.
- [ ] Create a dataset of representative fictional support emails.
- [ ] Test classification accuracy.
- [ ] Evaluate retrieval relevance.
- [ ] Evaluate whether drafts are supported by company policies.
- [ ] Measure correct escalation behaviour.
- [ ] Run regression evaluations when prompts, models, or retrieval logic change.

### Acceptance Criteria

- [ ] An engineer can trace a ticket through the system.
- [ ] Failed workflow stages can be identified.
- [ ] Queue and latency metrics can be collected.
- [ ] AI quality can be measured against a repeatable dataset.
- [ ] Regression tests identify meaningful quality changes.
- [ ] Logs do not unnecessarily expose sensitive customer data.

---

## Step 13 — Reliability, Security, and Load Testing

**Goal:** Verify that the system behaves correctly under failure and concurrent workloads.

### Tasks

- [ ] Test repeated webhook delivery.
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
- [ ] Containerize the dashboard if one exists.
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
- [ ] A real test email can pass through the deployed system and produce a human-reviewable draft.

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
