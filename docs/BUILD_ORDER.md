# Lorekeeper: base build order

Last updated: 2026-12-14

What to set up and build first, before Phase 1's features. It uses only what is already decided in [PLAN.md](PLAN.md) and [SETUP_PLAN.md](SETUP_PLAN.md). Each step is small, ends with tests, and can be reviewed on its own.

**How we build it:** pair programming, one step at a time. Claude writes the code; you review it and make the decisions. Who writes which part can change as we go.

## Goal

The base is ready when:

- the tooling works (`pnpm install`, `pnpm typecheck`, `pnpm test`),
- Postgres and Redis run in Docker,
- the bot, worker and API each start from their own terminal (`pnpm dev:bot`, `pnpm dev:worker`, `pnpm dev:api`),
- a message posted in Discord travels bot → Redis queue → worker and shows up in the worker's log,
- `GET /health` on the API returns 200,
- all tests pass.

## Not in the base

Left out because they're undecided or come later:

| Left out | Why |
|---|---|
| Data tables (messages, chunks, channels, opt-outs, event log, outbox) | The proposed tables (D8 in SETUP_PLAN.md) aren't approved yet |
| Storing, chunking, embedding, backfill, catch-up storage, edits and deletes | Need the tables |
| AI calls, circuit breaker, LLM cache, `/ask` answers | The model server and models aren't chosen yet |
| Slash commands (`/ask`, `/lore-channel`, `/opt-out`, `/forget-me`) | The reply text is decided only for `/ask` |
| Demo-server content | Still an open question in PLAN.md |
| Dashboard, semantic cache, AWS | Later phases |

## Steps

### Step 0: tooling

No app code.

- Install pnpm (`npm install -g pnpm@12`), run `pnpm install`, and commit `pnpm-lock.yaml`.
- Add a root `vitest.config.ts` so `pnpm test` runs tests across the repo, and make `pnpm typecheck` run in every package.
- **Check:** both commands pass, using one placeholder test.

### Step 1: local services

- `cp .env.example .env` and fill in `DISCORD_TOKEN`, `DISCORD_APPLICATION_ID`, `DISCORD_DEV_GUILD_ID` and a local Postgres password (in both `POSTGRES_PASSWORD` and `DATABASE_URL`).
- `docker compose up -d`.
- **Check:** the Postgres health check passes and Redis answers `PING`.

### Step 2: `packages/shared`

The other packages build on this one.

- `src/logger.ts` (package already declared, with `pino` and `zod`): a shared pino logger (JSON lines to stdout; level from an optional `LOG_LEVEL`, default `info`). It never logs tokens, API keys or job payloads that contain an interaction token.
- `src/env.ts`: one Zod schema per app (bot, worker, api). A missing or invalid variable stops the app with a clear message.
- `src/queues.ts`:
  - queue names: `interactive`, `ingest`, `bulk`
  - job ID helpers: `msg-<id>`, `edit-<id>-<editedTimestamp>`, `delete-<id>`, `catchup-<timestamp>`
  - Zod schemas for the `message-create`, `message-edit`, `message-delete` and `catch-up` job payloads
- **Tests:**
  - job IDs never contain `:` and are never plain numbers (BullMQ rejects both)
  - invalid payloads are rejected
  - a missing env variable gives a clear error
  - the logger redacts secret fields

### Step 3: `packages/db`

Connection only, no tables.

- `src/client.ts`: the Prisma client built with `@prisma/adapter-pg`.
- The first migration, `enable_pgvector` (`CREATE EXTENSION IF NOT EXISTS vector;`), written by hand and run by you: `migrate:create`, read the SQL, then `migrate:dev`.
- A `lorekeeper_test` database in the same Postgres container, migrated with `migrate deploy`.
- **Tests:** the client connects, and the `vector` extension exists.

### Step 4: `apps/worker`

Workers that only log jobs.

- BullMQ workers on all three queues, with the decided retry and failed-job settings:

  | Queue | Attempts | Failed jobs |
  |---|---|---|
  | `ingest`, `bulk` | 5, exponential backoff from 2 s | Kept for 7 days |
  | `interactive` | 1 | Not kept |

- `interactive` runs with `concurrency: AI_CONCURRENCY` and `setGlobalConcurrency(AI_CONCURRENCY)`.
- Each handler validates the payload with the Step 2 schemas and logs it with the shared pino logger. Nothing is stored until the tables are approved.
- `src/main.ts` parses env and starts the workers.
- **Tests:**
  - an invalid payload fails the job
  - a valid payload completes
  - the retry, failed-job and concurrency settings are applied

### Step 5: `apps/bot`

Receives Discord events and puts jobs on the queues; nothing else.

- discord.js client with the decided intents (Guilds, GuildMessages, MessageContent) and partials, logging in with `DISCORD_TOKEN`.
- Message create, edit and delete events become jobs on `ingest`, with the Step 2 job IDs. Messages from bots and webhooks, and DMs, are skipped.
- On `ready`, it adds one `catch-up` job to `bulk`. The worker only logs it until the tables exist.
- `src/main.ts` parses env, attaches the handlers and logs in.
- **Tests:**
  - each event becomes the right job
  - the skip rules
  - the same event twice gives one job
- **Manual check:** post in the demo server and see the worker log the job.

### Step 6: `apps/api`

- Fastify with `GET /health`, which checks Postgres and Redis. Fastify uses pino already, so it is given the shared logger's settings.
- `src/main.ts` parses env and starts the server on localhost.
- **Tests (`fastify.inject()`):** 200 when both are up, 503 when either is down.

### Step 7: Dockerfiles

Decided: the apps run in Docker for portability and scaling, in their own compose file.

- One Dockerfile each for bot, worker and api.
- A separate `docker-compose.app.yml` with only the three apps. `docker-compose.yml` stays Postgres and Redis only, for local dev.
  - **Why separate:** in the cloud, Postgres and Redis can be managed services (e.g. AWS RDS and ElastiCache). Then only the app compose file (or the same images on ECS) is needed.
  - The apps get `DATABASE_URL` and `REDIS_URL` from the environment, so the same images work with the local containers or with managed services.
  - Locally, inside a container `localhost` is the container itself. To reach the local Postgres and Redis, the app containers use `host.docker.internal` in their URLs (or both files are started together: `docker compose -f docker-compose.yml -f docker-compose.app.yml up`).
- **Check:** the whole stack starts in Docker, and a Discord message still reaches the worker log.

## After the base

| Next | Unblocked by |
|---|---|
| Tables and storing messages, chunking, embedding, raw event log, outbox and relay, edits and deletes, backfill, catch-up | Approving the tables (D8) |
| Circuit breaker, LLM cache, `/ask` answers | Choosing the model server and models |
| `/lore-channel`, `/opt-out`, `/forget-me` | Deciding their reply text |

These follow SETUP_PLAN.md section 6 (Phase 1 build order).

## Decisions

| # | Question | Answer |
|---|---|---|
| B1 | Logging | **pino**: a library that writes JSON log lines to stdout; no outside service or website. **pino-pretty** (dev only) makes them readable: the root `dev:*` scripts pipe into it. Production keeps plain JSON |
| B2 | Docker Compose for the apps | **Separate file** (`docker-compose.app.yml`). `docker-compose.yml` stays Postgres + Redis for local dev, since the cloud may use AWS-managed Postgres and Redis |
| B3 | Who builds what | **Pair programming:** Claude writes, you decide; adjust as we go |

No open questions block the base.

## Optional ideas (not decided)

- **Linter and formatter:** ESLint and Prettier, or Biome. Would keep code consistent from Step 2 on, but adds a new tool.
- **CI for the base:** a GitHub Actions job running `pnpm typecheck` and `pnpm test` on each push. PLAN.md only has CI for evals, in Phase 3.
