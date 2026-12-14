# Brief: setup-plan

## Original request

using PLAN.md , plan out how discord will be connected, how directory will be created how DB migrations will be handled and frameworks recommended to build the plan

## Decisions from the user

1. **Where should the plan be written?** New `docs/SETUP_PLAN.md`, linked from `docs/PLAN.md`; PLAN.md otherwise unchanged.
2. **One repo or several?** Monorepo (`bot/`, `api/`, `worker/`, `web/`, `infra/`, shared packages).
3. **Plan only, or also the skeleton?** Plan + skeleton: also scaffold the folders and config files so Phase 1 can start.
4. **Which phases in detail?** Phase 1 in detail, later phases briefly.
5. **Language:** The user wants the whole project in TypeScript, not Python. Chosen option: "All TypeScript": discord.js bot, TypeScript API, BullMQ worker, Vercel AI SDK for the AI layer, Vitest for tests. This departs from PLAN.md (FastAPI, Pydantic AI, discord.py, pytest). SETUP_PLAN.md must state the change plainly and list which PLAN.md sections and CV mappings it affects. Don't rewrite PLAN.md beyond adding the link.
6. **ORM and migration tool:** Prisma (chosen from a comparison of Drizzle, Prisma and Kysely). Note that pgvector columns need `Unsupported("vector(N)")`, vector search needs `$queryRaw`, and the extension and index need hand-written SQL in a migration.
7. **How are migrations applied?** Manually only: the developer runs them (e.g. `prisma migrate dev` locally, `prisma migrate deploy` against a target DB). No auto-run on startup and no compose migrate service.
8. **API framework:** Fastify (with Zod validation).
9. **Job queue:** BullMQ on Redis: three queues `interactive` / `ingest` / `bulk`, job IDs keyed by Discord message ID for idempotency.
10. **Monorepo tooling:** pnpm workspaces (no Turborepo).

## Intended behaviour

- Deliver `docs/SETUP_PLAN.md`: stack change to TypeScript (mapping table + list of outdated PLAN.md sections/CV lines), libraries with versions marked Decided / Recommended / Open, Discord connection (portal setup, intents, invite permissions, command registration, enqueue-only gateway handling, backfill, edits/deletes, `/ask` deferred reply via interaction webhook, Phase 2 OAuth2 briefly), directory layout, Prisma migration workflow (manual only), Phase 1 build order, later phases briefly, open decisions.
- Add a single link to SETUP_PLAN.md near the top of `docs/PLAN.md`; nothing else in PLAN.md changes.
- Minimal skeleton: root `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json` (strict), `.gitignore`, `.env.example` (placeholders only), `docker-compose.yml` (postgres+pgvector, redis, ollama; no app services, no migrate service), `packages/db` (Prisma config + schema with generator/datasource only, no models), `package.json` for `apps/bot`, `apps/api`, `apps/worker` with decided deps only.
- No runtime code, so no access rules are implemented yet. The plan documents the access rules: every query is scoped by `guild_id` through one data-access layer in `packages/db`; `guildId` for `/ask` comes from the interaction, never from user input; admin-only commands check Manage Server both via `default_member_permissions` and in code; Phase 2 dashboard checks Manage Server/Administrator per guild through Discord OAuth2.
- No database tables are created; Phase 1 tables are described as a proposal awaiting approval.
- Round 2: the chat provider/model is app-wide via `AI_*` env vars (restart to switch); no per-server provider, model, key, base URL or cost cap anywhere in the plan or tables. Channel opt-in via `/lore-channel add|remove` (Manage Server, checked in the bot before enqueuing). Consent is opt-out only (`/opt-out`), default in. Backfill in the worker; the bot never touches the DB. `/ask` failure line is fixed in-character text. No domain: interactions over the gateway only, no inbound calls from Discord; dashboard OAuth on `http://localhost` locally, cloud options documented.

## Assumptions

- Node 24+ runs `.ts` directly (type stripping), so no `tsx`/build step. tsconfig uses `noEmit`, `allowImportingTsExtensions`, `erasableSyntaxOnly`, `verbatimModuleSyntax`. Verified that the generated Prisma 7 client runs under plain `node` and passes `tsc`.
- TypeScript 7.0 (current npm `latest`), with a note that `apps/web` may need TS 6 for Next.js.
- Prisma pinned to stable 7.10.1 (npm `latest` for the CLI is an 8.0 RC). Prisma 7 requires a driver adapter, so `@prisma/adapter-pg` is in `packages/db` as part of the decided Prisma setup. URL lives in `prisma.config.ts`, which loads the repo-root `.env` with Node's built-in `process.loadEnvFile` (no dotenv).
- Generator `prisma-client` with output `packages/db/src/generated/prisma` (gitignored), ESM, `.ts` import extensions.
- pgvector extension is enabled by a hand-written first migration; the `postgresqlExtensions` preview feature is not used.
- Docker images: `pgvector/pgvector:1.0.0-pg18` (volume at `/var/lib/postgresql` per PG18 layout), `redis:8-alpine` with `noeviction` + AOF, `ollama/ollama:latest`. Ports bound to 127.0.0.1. Compose reads Postgres credentials from `.env` and fails if missing.
- `apps/web`, `packages/shared` and `infra/` are not scaffolded (no real file to put in them yet); they are described in the layout.
- `pnpm@12.28.0` in `packageManager`; `@types/node` ^24 to match the minimum Node version.
- Package scope `@lorekeeper/*`; kebab-case file names in TS (`health-routes.ts`).
- Recommended in the doc but not installed: hosted `@ai-sdk/*` providers, `fastify-type-provider-zod`, `pino`, `@fastify/oauth2`, Evalite, Logfire Node SDK, LangGraph.js, MCP SDK, prom-client, k6.
- Round 2:
  - Opt-out command named `/opt-out` (matches PLAN.md's `/forget-me` style).
  - `/opt-out` is per server: deletes that person's stored messages in that server, rebuilds/removes affected chunks, drops their future messages there; other servers untouched; Phase 4+ generated content using them goes back to review. Keeps one `member_opt_outs` row.
  - `/forget-me` deletes their messages in every server and also records an opt-out in every server where they had data plus the current one, so collection doesn't silently restart. Opt-out rows are kept so the choice is honoured.
  - No way to opt back in (opt-out is the only consent action); noted as a possible later decision.
  - `/lore-channel remove` deletes that channel's stored messages and chunks.
  - Env names: `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `AI_BASE_URL` for chat; embeddings keep `OLLAMA_BASE_URL` (now ending in `/v1`, since they also go through `@ai-sdk/openai-compatible`) and `OLLAMA_EMBED_MODEL`. `OLLAMA_CHAT_MODEL` removed. Phase 1 supports `AI_PROVIDER=ollama` only; hosted provider packages are added when first used.
  - Capability flags kept, but per configured model (table in code) instead of per server.
  - All commands, not just `/ask`, use acknowledge-then-worker-edits-reply, because the bot has no DB access.
  - Revised table proposal: `member_consents` → `member_opt_outs`; added an `author_id` index on `messages`.
  - No domain: local dashboard at `http://localhost:3000`, redirect `http://localhost:3000/auth/callback`, Next.js proxies `/api/*` to Fastify (same origin). Cloud options A–D documented; recommended CloudFront default `*.cloudfront.net` URL (Open, new AWS service) or SSH/SSM tunnel if only the owner uses it. Discord's OAuth2 docs (checked 2026-12-10) state no scheme/host rule for redirect URIs beyond exact match; the doc says so instead of claiming one. Discord docs confirm gateway and HTTP interaction delivery are mutually exclusive and that an endpoint URL is not needed for gateway interactions.

## Files changed

- `docs/SETUP_PLAN.md` (new)
- `docs/PLAN.md` (one link line added under "Last updated")
- `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.gitignore`, `.env.example`, `docker-compose.yml` (new)
- `packages/db/package.json`, `packages/db/tsconfig.json`, `packages/db/prisma.config.ts`, `packages/db/prisma/schema.prisma` (new)
- `apps/bot/package.json`, `apps/api/package.json`, `apps/worker/package.json` (new)
- Round 2: `docs/SETUP_PLAN.md` (updated), `.env.example` (`AI_*` vars, embeddings via `/v1`, `OLLAMA_CHAT_MODEL` removed), `apps/worker/package.json` (added `@ai-sdk/openai-compatible`), this brief.

## Tests run

- pnpm is not installed, so `pnpm install` was not run in the repo.
- All JSON files parse (node `JSON.parse`).
- `docker compose --env-file .env.example config --quiet`: OK.
- In a scratchpad copy of `packages/db` with prisma@7.10.1, @prisma/client, @prisma/adapter-pg, typescript@7.0.2: `prisma validate` OK, `prisma generate` OK, `tsc -p tsconfig.json` OK (also with generated client included); `.env` at repo root is picked up by `prisma.config.ts`; `node src/client.ts` constructing `PrismaClient` with `PrismaPg` runs without tsx.
- Checked BullMQ 6.7.13 source: custom job IDs containing `:` or plain integers are rejected (doc uses `msg-<id>` style).
- Round 2 re-run: all 7 JSON files parse; `docker compose --env-file .env.example config --quiet` OK; scratchpad `prisma validate`, `prisma generate`, `tsc` and `node src/client.ts` OK again. `@ai-sdk/openai-compatible@3.0.102` uses the same `@ai-sdk/provider` 4.0.40 / `provider-utils` 5.0.90 as `ai@7.1.3`, and its zod peer range accepts zod 4. `.env.example` contains only `localhost` URLs. pnpm still not installed, so no `pnpm install`.

## Decisions from the user (round 2)

11. **Where does backfill run?** In the worker: one history page per job on the `bulk` queue, cursor in Postgres, bot token used only for REST calls. The bot doesn't touch the DB.
12. **Phase 1 tables / AI provider scope:** Not approved as proposed. The AI provider/model is **app-wide** (one choice for the whole deployment), **not per server**. The user meant that the system allows switching providers, but the switch applies to everyone. Remove all per-server provider, model, API key, base URL and cost-cap settings from the plan and tables.
13. **Where is the app-wide provider set?** In environment variables (`AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `AI_BASE_URL` or similar) in `.env`; change them and restart. No provider table, no per-server keys, no per-server cost caps.
14. **Channel opt-in before the dashboard:** Admin-only slash command `/lore-channel add #channel` / `/lore-channel remove #channel` (Manage Server).
15. **Person consent:** Everyone is opted in by default; a person can opt out with a command. Opt-out is the only consent action (replaces PLAN.md's per-person opt-in).
16. **Ollama provider package:** `@ai-sdk/openai-compatible`, pointed at Ollama's `/v1` endpoint.
17. **`/ask` failure wording:** In character, e.g. "The Archivist has misplaced the scrolls. Try again shortly."
18. **No domain:** The system will have no domain name. Nothing in the approach may require one (e.g. receive slash commands over the gateway, not an HTTP interactions endpoint URL; no webhooks Discord must call in; dashboard OAuth2 redirect must work without a domain).

## Decisions from the user (round 3)

19. **Revised Phase 1 tables (SETUP_PLAN.md 5.8):** The user will review them first; D8 stays open. No Prisma models until approved.
20. **Cloud dashboard access without a domain:** Decide in Phase 6; D9 stays open.
21. **`/forget-me` also opts the person out** in every server, so collection doesn't restart. Confirmed.
22. **`/lore-channel remove` deletes that channel's stored messages and chunks.** Confirmed.

## Decisions from the user (round 4)

23. **Running locally:** In local dev only Postgres and Redis run in Docker. The bot, worker and API each start from their own terminal (`pnpm dev:bot`, `pnpm dev:worker`, `pnpm dev:api`, using `node --watch --env-file`, no new library).
24. **Whole app in Docker later:** The goal is that the whole app runs under Docker so it is easy to move. Dockerfiles come once the apps have code.
25. **No AI model in the app:** The app doesn't run a local model server. Chat and embeddings go to a host and port the user provides (`AI_BASE_URL`, `EMBED_BASE_URL`). Ollama was removed from `docker-compose.yml`; `OLLAMA_BASE_URL` / `OLLAMA_EMBED_MODEL` were renamed to `EMBED_BASE_URL` / `EMBED_MODEL`.

## Decisions from the user (round 5)

26. **AI concurrency env:** Add an env var (`AI_CONCURRENCY`) that limits how many `/ask` jobs call the model at once.
27. **Bot downtime:** Don't try to prevent it. On startup, the bot triggers a catch-up: fetch messages newer than the last one received in each opted-in channel. Missed edits and deletes are accepted.
28. **Add to the plan:** the outbox pattern, a dead-letter queue, a circuit breaker, the raw event log, and a semantic cache (as an experiment). Not added: one worker per queue, and the modular monolith.
29. **LLM cache:** exact match. If the prompt is the same, return the cached answer (Redis). On a message delete, `/lore-channel remove`, `/opt-out` or `/forget-me`, clear that server's cache. It also has a TTL (`LLM_CACHE_TTL_SECONDS`).
30. **Keep Redis** (no Postgres queue, no Kafka).
