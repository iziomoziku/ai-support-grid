# AI Support Grid

Automated customer-support orchestration: inbound emails become tickets, are processed in the background, and produce AI-generated reply drafts for human approval. See [project.md](project.md) for the roadmap and current status.

## Services

| Path | Status |
| --- | --- |
| `apps/api` | Node.js + TypeScript (Express) API that accepts support requests |
| `apps/worker` | Not started (BullMQ worker, Step 5) |
| `apps/ai-service` | Not started (Python FastAPI service, Step 6) |

## API (`apps/api`)

### Prerequisites

- Node.js **22.18 or newer**. The API runs TypeScript files directly using Node's built-in type stripping, so there is no build step.
- A running PostgreSQL instance.

### Setup

```bash
cd apps/api
npm install
cp .env.example .env   # then fill in your local database credentials
psql -h localhost -U <user> -d <database> -f db.sql   # creates the tables
```

Environment variables (see `apps/api/.env.example`):

| Variable | Required | Description |
| --- | --- | --- |
| `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_NAME`, `DB_PORT` | yes | PostgreSQL connection. The API refuses to start if any are missing. |
| `PORT` | no | HTTP port, default `3000` |

### Commands

Run these from `apps/api`:

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the API and restart on file changes (nodemon) |
| `npm start` | Start the API |
| `npm test` | Run the automated tests (Node's built-in test runner; no database needed) |
| `npm run typecheck` | Type-check with `tsc` |

### Endpoints

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/health` | `200 {"status":"ok"}`. Liveness only; it does not check the database. |
| `POST` | `/tickets` | `201 {"message":"email received","ticketId":"<uuid>"}` |

`POST /tickets` expects a JSON body:

```json
{ "email": "customer@example.com", "subject": "Where is my order?", "message": "..." }
```

- `email`: required; must look like an email address; at most 254 characters.
- `subject`: required; not blank; at most 255 characters.
- `message`: required; not blank; at most 50,000 characters.

Invalid input returns `400 {"error":"Bad Request","message":"..."}`. Unknown routes return a JSON `404`. Unexpected failures return a generic `500` that contains no internal details.

### Try it

```bash
curl localhost:3000/health

curl -X POST localhost:3000/tickets \
  -H 'content-type: application/json' \
  -d '{"email":"customer@example.com","subject":"Where is my order?","message":"It has not arrived."}'
```
