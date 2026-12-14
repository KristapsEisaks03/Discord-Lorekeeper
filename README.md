# Discord Lorekeeper

> *"Ah. The Pineapple Schism of March. Dark times. It began when…"*

**Discord Lorekeeper** is a Discord bot that keeps your server's lore: inside jokes, running bits, sworn oaths and old drama. It reads the channels you opt in and turns years of chat into a searchable, slightly unhinged archive that answers in character and cites the original messages.

The tone is silly; the engineering is not. Under the hood it's a TypeScript RAG system: queue-based ingestion, pgvector retrieval, per-server personas with guardrails, and an eval suite in CI.

> **Status: early development.** The plan is done and the base (tooling, local services, shared packages) is being built. The bot doesn't run yet. See [Roadmap](#roadmap).

## What it will do

| Feature | What it is |
|---|---|
| **`/ask`** | Ask anything about the server's history. It answers in character, with links to the messages it used, or admits it doesn't know |
| **Lore entries** | A page per inside joke: how it started, how it evolved, best moments |
| **Treaties & Oaths** | *"On March 3rd, it was decreed that Dave owes everyone pizza."* |
| **Frequently Asked Nonsense** | The questions people keep asking, grouped, with one answer each |
| **The Daily Ping** | A weekly tabloid: *"SHOCKING: Kris says he'll go to bed early, again"* |
| **On this day** | Whatever happened a year ago today |
| **`/whosaidit`** | A quiz game with real quotes |

When it doesn't know:

> *"The Archives are silent on this matter. Perhaps it was never spoken… or perhaps it was deleted by cowards."*

Each server picks the bot's **persona** (Dramatic Archivist, Pirate, Gen Z Intern, Disappointed Parent…) in a web dashboard. The persona changes the tone. The rules that keep answers grounded live in code and can't be edited.

## Privacy first

- **Opt-in per channel:** nothing is read until an admin runs `/lore-channel add #channel`.
- **Opt-out per person:** `/opt-out` stops the bot using your messages in a server and deletes what it stored.
- **`/forget-me`:** deletes everything stored from you in every server, including generated content and cached answers.
- **Deletions are respected:** edited or deleted Discord messages are updated or removed, along with anything generated from them.
- **Human veto:** generated content goes through a review queue before it's posted.
- **Real bot account only:** no self-bots, no scraping.

## Architecture

```
Discord gateway (events, slash commands) ─► Bot (discord.js)
                                            receives + enqueues only
                                                     │
Discord REST (history, replies) ◄── Worker ◄─────────┤ BullMQ on Redis:
                                      │              │   interactive / ingest / bulk
Next.js dashboard ──► Fastify API ────┼──► Postgres + pgvector (Prisma)
                                      ├──► chunk, embed, extract
                                      └──► AI (Vercel AI SDK) ──► Claude / Gemini / OpenAI / your own model server
```

- **The bot never thinks.** It acknowledges Discord within 3 seconds and puts a job on a queue, so a slow model never blocks chat.
- **Three priority queues:** `interactive` (a user is waiting), `ingest` (keep up with chat) and `bulk` (backfill, extraction). Bulk work can never starve `/ask`.
- **Multi-tenant by design:** every row carries `guild_id`, and one data-access layer always filters by it.
- **No domain needed:** slash commands arrive over the gateway, and every Discord call is outgoing.

### Reliability

- **Idempotent jobs**, keyed by Discord message ID.
- **Outbox pattern**, so a database change is never saved without its follow-up job.
- **Dead-letter queue** for jobs that keep failing.
- **Circuit breaker** on the model server.
- **Catch-up on startup:** fetches messages missed while the bot was down.
- **Raw event log**, so messages and chunks can be rebuilt without asking Discord again.
- **Exact-match LLM cache** in Redis, cleared per server on deletes and privacy commands.
- **`AI_CONCURRENCY`** caps how many model calls run at once.

## Tech stack

| Part | Tech |
|---|---|
| Language | TypeScript everywhere, Node 24+, pnpm workspaces monorepo |
| Bot | discord.js |
| API | Fastify + Zod |
| Database | Postgres + pgvector, Prisma (migrations reviewed and run by hand) |
| Queues | BullMQ on Redis |
| AI | Vercel AI SDK: Claude, Gemini, OpenAI, or any OpenAI-compatible server such as Ollama (one app-wide choice) |
| Dashboard | Next.js + React |
| Tests | Vitest, plus an eval suite in GitHub Actions |
| Logging | pino (pino-pretty in dev) |
| Infra | Docker, Terraform, AWS (ECS Fargate + RDS), Prometheus + Grafana |

## Project layout

```
apps/
  bot/        discord.js gateway process: receive and enqueue
  worker/     BullMQ consumers: ingest, embed, answer
  api/        Fastify backend for the dashboard
packages/
  db/         Prisma schema, migrations, guild-scoped data access
  shared/     env parsing, logger, queue names and job schemas
docs/         plan, setup plan, build order
```

## Running locally

> The apps aren't runnable yet; these are the steps once the base is built.

**Prerequisites:** Node 24+, pnpm 12, Docker, a Discord application with a bot token, and an OpenAI-compatible model server (e.g. [Ollama](https://ollama.com)) for chat and embeddings.

```bash
pnpm install
cp .env.example .env        # fill in the Discord values, Postgres password and model server URL
docker compose up -d        # Postgres + Redis only

# one terminal each:
pnpm dev:bot
pnpm dev:worker
pnpm dev:api
```

Database migrations are never run automatically. See [docs/SETUP_PLAN.md](docs/SETUP_PLAN.md#5-database-migrations).

## Roadmap

- [ ] **Phase 1: ingestion + `/ask`**: backfill, live events, chunking and embeddings, `/ask` with citations
- [ ] **Phase 2: dashboard + personas**: Discord OAuth login, Persona Forge, review queue
- [ ] **Phase 3: evals + guardrails**: golden-set evals in CI, prompt-injection guardrail, tracing
- [ ] **Phase 4: lore features**: lore entries, oaths, Daily Ping, `/whosaidit`, agent with tools
- [ ] **Phase 5: MCP server** exposing `search_lore`
- [ ] **Phase 6: production**: AWS via Terraform, metrics, load test, autoscaling

## Docs

- [PLAN.md](docs/PLAN.md): what it is, features, design and phases
- [SETUP_PLAN.md](docs/SETUP_PLAN.md): stack, Discord setup, migrations, Phase 1 build order
- [BUILD_ORDER.md](docs/BUILD_ORDER.md): what gets built first
