# Lorekeeper: setup plan

Last updated: 2026-12-14

This document turns [PLAN.md](PLAN.md) into something you can build. It covers the move to TypeScript, the libraries, how the bot connects to Discord, the repo layout, how database migrations work, and the Phase 1 build order.

Labels used below:

- **Decided**: you chose this (recorded in `.claude/briefs/setup-plan.md`).
- **Recommended**: my suggestion. Nothing is final until you say so.
- **Open**: still needs your answer (listed under [Decisions](#decisions), with when it's needed).

## 1. Stack change: all TypeScript

**Decided:** the whole project is TypeScript, not Python. This replaces the backend, bot, AI layer and tests described in PLAN.md.

| PLAN.md (Python) | Replacement (TypeScript) | Status |
|---|---|---|
| discord.py | discord.js | Decided |
| FastAPI | Fastify | Decided |
| Pydantic (request/response models) | Zod schemas + inferred TS types | Decided (with Fastify) |
| SQLAlchemy / SQLModel | Prisma | Decided |
| Redis queues | BullMQ on Redis | Decided |
| Pydantic AI | Vercel AI SDK (`ai`) + provider packages | Decided |
| pytest | Vitest | Decided |
| Ollama support in Pydantic AI | `@ai-sdk/openai-compatible` pointed at Ollama's `/v1` API | Decided |
| Per-server provider, model, API key, base URL and cost cap (Model settings tab) | **Removed.** One app-wide provider and model, set in env vars (`AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `AI_BASE_URL`); change them and restart to switch | Decided |
| Per-person opt-in | **Replaced.** Everyone is in by default; a person can opt out with `/opt-out` | Decided |
| Pydantic Evals | Evalite (code-first evals on top of Vitest); alternative: promptfoo | Recommended, decide in Phase 3 |
| Logfire (Python) | Logfire's Node SDK (`@pydantic/logfire-node`). The AI SDK emits OpenTelemetry spans, so any OTel backend works | Recommended, decide in Phase 3 |
| LangGraph + Langfuse (Python) | LangGraph.js (`@langchain/langgraph`) + Langfuse JS (`@langfuse/otel`) | Recommended, decide in Phase 4 |
| MCP Python SDK (`mcp`) | `@modelcontextprotocol/sdk` (official TS SDK) | Recommended, decide in Phase 5 |
| Fernet (Python `cryptography`) | AES-256-GCM with built-in `node:crypto` (no maintained Fernet library for Node). Now only needed for Discord refresh tokens, since there are no per-server API keys | Recommended, decide in Phase 2 |
| Prometheus client for FastAPI | `prom-client` | Recommended, decide in Phase 6 |
| Locust (load test) | k6 (scripts are JS/TS) | Recommended, decide in Phase 6 |
| Next.js + React + TS | unchanged | From PLAN.md |
| Docker, Terraform, AWS | unchanged | From PLAN.md |

### App-wide AI provider

The chat provider and model are one setting for the whole deployment, not per server. They live in `.env`:

| Variable | Example (local) | Example (hosted) |
|---|---|---|
| `AI_PROVIDER` | `ollama` | `anthropic` |
| `AI_MODEL` | `llama3.1:8b` | `claude-opus-5-5` |
| `AI_API_KEY` | empty | the provider key |
| `AI_BASE_URL` | `http://localhost:11434/v1` | empty |

The worker reads these at startup and builds one AI SDK model object (`apps/worker/src/core/ai-models.ts`). To switch providers, edit `.env` and restart the worker. The API key is an ordinary secret in the environment (in AWS: Secrets Manager or SSM injected as an env var), so it needs no database storage or field encryption.

Phase 1 supports `ollama` only. Each hosted value (`anthropic`, `google`, `openai`) is added together with its `@ai-sdk/*` package when you first use it. Embeddings don't change: they always use one model on a server you provide (`EMBED_BASE_URL`, `EMBED_MODEL`) (PLAN.md "Embeddings are fixed per deployment").

PLAN.md's capability flags still apply, but per model instead of per server: a small table in code (`ai-models.ts`) records whether the configured model supports tools and structured output, and the worker picks the agent or the fixed retrieve-then-answer pipeline from it.

### PLAN.md is updated

PLAN.md was rewritten on 2026-12-11 to match all of the above: TypeScript stack, one app-wide AI provider, opt-out instead of opt-in, `/lore-channel`, no domain, and the monorepo. It no longer mentions Python.

**Worth knowing:** PLAN.md says the project should close the FastAPI, pytest and Pydantic AI gaps from job ads. With the move to TypeScript it no longer covers those Python keywords. Instead it covers TypeScript across the whole stack, Node backends and the Vercel AI SDK.

## 2. Frameworks and libraries

Versions are the latest stable releases on npm on 2026-12-09. `package.json` uses caret ranges (`^`), so minor updates are picked up.

### Runtime and tooling

| Tool | Version | Status | Why |
|---|---|---|---|
| Node.js | 24 or newer (26 installed) | Recommended | LTS. Runs `.ts` files directly (type stripping), so no build step or `tsx` is needed |
| pnpm workspaces | 12.28 | Decided | One install and one lockfile for all apps; `workspace:*` links shared packages |
| TypeScript | 7.0 (strict) | Recommended | The fast native compiler. Used only for type checking (`noEmit`). See the note below |
| Vitest | 5.1 | Decided | Fast, TS-native, Jest-style API |
| Docker Compose | (installed: Docker 29) | Decided | Local dev: Postgres + pgvector and Redis only. Later the whole app |

**Running TypeScript without a build step.** Node 24+ strips types and runs `.ts` files as they are. The rules that come with this are set in `tsconfig.base.json`:
- `erasableSyntaxOnly`: no `enum`, `namespace` or constructor parameter properties. Use `as const` objects instead of enums.
- Relative imports include the extension: `import { x } from "./chunking.ts"`.
- `tsc` only type-checks (`noEmit`). Node never checks types, so `pnpm typecheck` runs in CI.

I checked that the Prisma 7 client generated with this setup runs under plain `node` and passes `tsc`. If type stripping ever gets in the way, `tsx` is the usual fallback. It would be a new dependency, so ask first.

**TypeScript 7 note.** TS 7 is the native rewrite and is now `latest` on npm. `tsc` 7.0.2 passes on the skeleton. Next.js (Phase 2) may still expect the JS-based TypeScript API; if `next build` complains, pin `typescript@^6` in `apps/web` only.

### Libraries

| Library | Version | Used in | Status | Why |
|---|---|---|---|---|
| `discord.js` | 14.28 | bot, worker | Decided | Most widely used Discord library; handles gateway, caching, REST rate limits and interaction replies |
| `bullmq` | 6.7 | bot, worker, api | Decided | Redis-backed queues with retries, backoff, custom job IDs (idempotency), rate limiters and priorities |
| `fastify` | 5.12 | api | Decided | Fast, typed, plugin-based; `fastify.inject()` makes endpoint tests easy |
| `zod` | 4.6 | shared, api, worker | Decided | One schema gives runtime validation and the TS type: job payloads, env vars, API bodies |
| `prisma` + `@prisma/client` | 7.10 | db | Decided | Schema file, generated typed client, SQL migration files you can hand-edit |
| `@prisma/adapter-pg` | 7.10 | db | Required by Prisma 7 | Prisma 7 connects through a driver adapter; this is the Postgres one (brings `pg`) |
| `ai` (Vercel AI SDK) | 7.1 | worker | Decided | One API for `generateText`, `generateObject`, `embed` and tools across providers |
| `@ai-sdk/openai-compatible` | 3.0 | worker | Decided | First-party provider for any OpenAI-compatible API; Ollama serves one at `/v1` (chat and embeddings) |
| `@ai-sdk/anthropic`, `@ai-sdk/google`, `@ai-sdk/openai` | 4.x | worker | Recommended (when first used) | Official AI SDK providers for Claude, Gemini, OpenAI. Each is added when `AI_PROVIDER` first needs it; Phase 1 runs on Ollama |
| `fastify-type-provider-zod` | 7.0 | api | Recommended | Lets Fastify routes use Zod schemas for validation and typing |
| `pino-pretty` | 13.2 | root (dev only) | Decided | Readable logs in the terminal; the root `dev:*` scripts pipe into it |
| `pino` | 10.4 | all apps | Decided | Structured JSON logs. Fastify uses it already |
| `@fastify/oauth2` | 8.3 | api | Recommended (Phase 2) | Discord OAuth2 login. Writing the flow by hand with `fetch` is the alternative and teaches more |
| `next` + `react` | 16.5 / 19.3 | web | From PLAN.md (Phase 2) | Dashboard |
| `@modelcontextprotocol/sdk` | 1.32 | api or own app | Recommended (Phase 5) | Official TS MCP SDK |
| `prom-client` | 15.1 | api, worker | Recommended (Phase 6) | Prometheus metrics |

Prisma note: npm's `latest` tag for the `prisma` CLI currently points at `8.0.0-rc.42`, a release candidate. The skeleton pins the stable 7.10 line. Move to 8 once it is stable, following Prisma's upgrade guide.

## 3. How Discord is connected

### 3.1 Create the application and bot (one-time, by hand)

1. Go to <https://discord.com/developers/applications> → **New Application** → name it "Lorekeeper".
2. **General Information:** copy the **Application ID** into `.env` as `DISCORD_APPLICATION_ID`.
3. **Bot** tab:
   - **Reset Token** → copy into `.env` as `DISCORD_TOKEN`. It is shown once. Never commit or log it; if it leaks, reset it.
   - Leave **Public Bot** on (**decided**: public from the start, so Discord can provide the install link; see 3.3).
   - Under **Privileged Gateway Intents**, turn on **Message Content Intent**. Leave Presence and Server Members off; Phase 1 doesn't need them.
4. Create your **demo server** in the Discord app, enable Developer Mode (User Settings → Advanced), right-click the server → **Copy Server ID** → `DISCORD_DEV_GUILD_ID`.

Message Content is a privileged intent. Bots in fewer than 100 servers just switch it on. Bigger bots need verification and Discord's approval (PLAN.md ground rule 1).

### 3.2 Gateway intents

| Intent | Why |
|---|---|
| `Guilds` | Server and channel info, and slash command interactions in servers |
| `GuildMessages` | `messageCreate`, `messageUpdate`, `messageDelete`, `messageDeleteBulk` in server channels |
| `MessageContent` (privileged) | Without it, `message.content` is empty for messages that don't mention the bot |

Also enable discord.js **partials** `Message` and `Channel`. After a restart, edits and deletes of old messages aren't in the cache; with partials, discord.js still emits the event, carrying at least the message ID and channel.

```ts
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  partials: [Partials.Message, Partials.Channel],
});
```

### 3.3 Inviting the bot

**Decided:** the bot is public, and Discord provides the install link. The scopes and permissions are set once in the Developer Portal, on the **Installation** tab:

- **Installation Contexts:** Guild Install on, User Install off (Lorekeeper only works inside servers).
- **Install Link:** Discord Provided Link.
- **Default Install Settings → Guild Install:** the scopes and permissions below.

Copy the install link from that tab, or use **Add App** on the bot's profile in Discord. Anyone with the link can add the bot to their server.

A private bot can't have an install link: Discord rejects it with "Private application cannot have a default authorization link". If the bot is ever made private, set Install Link to None and invite with a hand-built URL instead:

```
https://discord.com/oauth2/authorize?client_id=<APPLICATION_ID>&scope=bot+applications.commands&permissions=66560
```

- **Scopes:** `bot` (joins as a bot user) and `applications.commands` (slash commands).
- **Permissions for Phase 1:** View Channels (1024) + Read Message History (65536) = **66560**. That's all ingestion and backfill need. Replies to slash commands don't need Send Messages.
- **Later:** add Send Messages (2048) and Embed Links (16384) when the Daily Ping posts on its own (Phase 4), giving 84992.

### 3.4 Registering slash commands

Commands are registered with a REST call, not on every bot start (it's rate limited and slow to propagate globally). Plan a small script, `apps/bot/scripts/register-commands.ts`, run by hand:

- **Development:** register to the demo server only: `PUT /applications/{app_id}/guilds/{guild_id}/commands` (`Routes.applicationGuildCommands`). It takes effect immediately.
- **Production:** register globally: `PUT /applications/{app_id}/commands` (`Routes.applicationCommands`).
- `PUT` replaces the whole command list, so the script is idempotent.
- Commands are server-only (`contexts: [Guild]`), so `guild_id` is always present.
- Admin-only commands set `default_member_permissions` to Manage Server. The bot checks `interaction.memberPermissions` again before acting, because server owners can override command permissions.

Phase 1 commands (Decided):

| Command | Who | What |
|---|---|---|
| `/ask <question>` | everyone | Answer from the server's history (3.8) |
| `/lore-channel add #channel` | Manage Server only | Opt a channel in; starts its backfill |
| `/lore-channel remove #channel` | Manage Server only | Opt a channel out; its stored messages and chunks are deleted |
| `/opt-out` | everyone | Stop Lorekeeper using your messages in this server (3.9) |
| `/forget-me` | everyone | Delete everything stored from you, in every server (3.9) |

### 3.4a Slash commands arrive over the gateway

Discord can deliver interactions in two ways: over the gateway connection the bot already holds, or as HTTP POSTs to an "Interactions Endpoint URL" set in the Developer Portal. **Lorekeeper uses the gateway only.** Leave the Interactions Endpoint URL field empty: if it is set, Discord stops sending interactions over the gateway. The bot opens an outgoing WebSocket to Discord and everything comes in on it, so the bot needs no public address, no domain and no open port (see [No domain](#no-domain)).

### 3.5 Live events: receive and enqueue only

The bot process does no database work and no AI work. Each handler validates the event, builds a small job payload and adds it to a BullMQ queue. The worker does the rest.

| Discord event | Queue | Job name | Job ID (idempotency) |
|---|---|---|---|
| `messageCreate` | `ingest` | `message-create` | `msg-<messageId>` |
| `messageUpdate` | `ingest` | `message-edit` | `edit-<messageId>-<editedTimestamp>` |
| `messageDelete` | `ingest` | `message-delete` | `delete-<messageId>` |
| `messageDeleteBulk` | `ingest` | `message-delete` (one per ID) | `delete-<messageId>` |
| `/ask` | `interactive` | `ask` | `ask-<interactionId>` |
| `/forget-me` | `interactive` | `forget-me` | `forget-<interactionId>` |
| `/opt-out` | `interactive` | `opt-out` | `optout-<interactionId>` |
| `/lore-channel add` / `remove` | `interactive` | `channel-opt-in` / `channel-opt-out` | `channel-<interactionId>` |
| backfill | `bulk` | `backfill-page` | `backfill-<channelId>-<beforeId or "start">` |
| bot `ready` (startup) | `bulk` | `catch-up` | `catchup-<startup timestamp>` |

Notes:
- BullMQ ignores `add()` when a job with the same ID still exists, which handles duplicate gateway events. Completed jobs are removed after a while, so the worker's writes are idempotent too: upsert by Discord message ID. Both layers together give PLAN.md's "idempotent jobs".
- Job IDs use `-` and always have a prefix. BullMQ rejects custom IDs that contain `:` (it uses `:` in its Redis keys) and IDs that are plain integers, so a bare Discord message ID wouldn't work either.
- The bot skips messages from bots and webhooks (`message.author.bot`) and DMs.
- **The bot never touches the database** (Decided). Every command, including `/lore-channel` and `/opt-out`, is acknowledged by the bot and carried out by the worker, which then edits the reply (same pattern as `/ask`, 3.8). The bot checks Manage Server for `/lore-channel` before enqueuing.
- **Which channels count:** the bot doesn't know which channels are opted in (that's in the database). It enqueues messages from every channel it can see, and the worker drops jobs for channels that aren't opted in and for authors who have opted out. The cost: message text from non-opted channels sits briefly in Redis. If you'd rather avoid that, the bot can keep a cached list of opted-in channel IDs in a Redis key written by the worker.
- **Missed events (Decided):** if the bot is offline longer than Discord's resume window, those events are lost; nothing can prevent that. When the bot starts (`ready`), it adds one `catch-up` job. The worker then, for each opted-in channel, fetches messages *after* the newest stored message ID (`GET /channels/{id}/messages?after=<id>&limit=100`, paging forward until a page has fewer than 100) and ingests them like live messages. Snowflake IDs are time-ordered, so "newest stored ID" is the last timestamp received. Edits and deletes made while the bot was down are not caught (accepted).

### 3.6 Backfill: paginated, rate-limited, resumable

Discord returns history 100 messages at a time: `GET /channels/{id}/messages?limit=100&before=<id>`, newest first.

Design (Decided: backfill runs in the worker):

1. An admin runs `/lore-channel add #channel`. The worker marks the channel opted in and adds a `backfill-page` job for it to the `bulk` queue.
2. The worker processes **one page per job**:
   - reads the channel's cursor (`backfill_before_id`) from Postgres,
   - fetches 100 messages before it (`channel.messages.fetch({ limit: 100, before })` or the REST call),
   - upserts them (skipping bots and authors who have opted out in this server) and queues them for chunking,
   - in **one transaction**, saves the oldest ID as the new cursor, or sets `backfill_done = true` when a page has fewer than 100 messages,
   - writes the next `backfill-page` job to the `outbox` table in that same transaction (see [Reliability and caching](#reliability-and-caching)); the relay puts it on the queue.
3. **Rate limits:** discord.js's REST client reads Discord's rate-limit headers and waits automatically on 429s. On top of that, the `bulk` worker uses a BullMQ limiter (e.g. at most 1 page per second) and concurrency 1 per channel, so backfill never starves live traffic.
4. **Resumable:** the cursor is in Postgres and the next job is in Redis. After a crash or restart, the worker carries on from the last saved cursor. Re-fetching a page is harmless because writes are upserts.
5. Live messages arriving during backfill are handled by the `ingest` queue; overlap is fine because of the upserts.

PLAN.md's diagram shows the history API going through the bot. Here the worker fetches history instead, so it also needs the bot token (REST only, no gateway connection). The bot process does nothing but receive and enqueue, and backfill state sits next to the database.

### 3.7 Edits and deletes

PLAN.md ground rule 5 requires these.

- **Edit:** the worker updates `messages.content` and `edited_at` (only if the edit is newer than what's stored), finds the chunks containing that message through `chunk_messages`, rebuilds their text and re-embeds them.
- **Delete:** the worker wipes the message content and sets `deleted_at` (a tombstone row), deletes that message's rows in `discord_events` (keeping only the delete event, without content), clears the server's LLM cache, then rebuilds or removes the affected chunks. The tombstone stops a late `message-create` or a backfill page from bringing the message back.
- **Later phases:** generated content (lore entries, oaths, Daily Ping) records which messages it used; deleting a message flags or removes that content.

### 3.8 `/ask`: acknowledge within 3 seconds, answer from the worker

1. **Bot**, inside the handler, immediately replies with `interaction.reply({ content: "Doro is remembering…" })` (wording from PLAN.md). This has to happen within 3 seconds or Discord shows "The application did not respond".
2. **Bot** adds an `ask` job to the `interactive` queue with: `guildId` (taken from the interaction, never from user input), `channelId`, `userId`, the question, and the **interaction token**.
3. **Worker** (at most `AI_CONCURRENCY` `/ask` jobs at once) embeds the question, runs the vector search filtered by `guild_id`, builds the layered prompt (core rules + hard-coded persona + core rules), checks the LLM cache, and on a miss calls the model (through the circuit breaker) and stores the answer in the cache. It then formats the answer with message links (`https://discord.com/channels/<guild>/<channel>/<message>`).
4. **Worker** edits the original reply through the interaction webhook: `PATCH /webhooks/{application_id}/{interaction_token}/messages/@original` (discord.js: `rest.patch(Routes.webhookMessage(appId, token), { body, auth: false })`). This is an **outgoing** call from the worker to Discord. It needs no bot token (the interaction token is the credential) and no public address on our side.

Constraints:
- The interaction token is valid for **15 minutes**. If the job hasn't finished by then, the reply can't be edited. Keep `/ask` jobs short and give them a timeout (e.g. 10 minutes).
- **On failure or timeout** (e.g. Ollama is down), the worker edits the reply to the Decided in-character line: *"The Archivist has misplaced the scrolls. Try again shortly."* The real error goes to the logs, never to Discord.
- The token is a short-lived credential: don't log job payloads, and remove `ask` jobs when they finish (`removeOnComplete`, `removeOnFail`).
- `/lore-channel`, `/opt-out` and `/forget-me` use the same pattern: the bot acknowledges, the worker acts and edits the reply.

### 3.9 Consent: `/opt-out` and `/forget-me`

**Decided:** everyone is opted in by default; opting out is the only consent action. This differs from PLAN.md ground rule 3 (listed in section 1 as outdated). Admins still choose the channels (`/lore-channel`, ground rule 2), so nothing is read until a channel is opted in.

| | `/opt-out` | `/forget-me` |
|---|---|---|
| Scope | The server it is used in | Every server |
| Stored messages | That person's messages in that server are deleted, and the chunks containing them are rebuilt without them (or removed if empty) | All their messages in every server are deleted, and affected chunks rebuilt or removed |
| Future messages | Dropped by the worker in that server | Dropped in every server where they had data, plus the current one (it also records an opt-out there), so collection doesn't quietly start again |
| Generated content (Phase 4+) | Entries that used their messages go back to the review queue | Entries that used their messages are deleted |
| What stays | One `member_opt_outs` row (server ID + user ID) so the opt-out can be honoured | The `member_opt_outs` rows, for the same reason; no message content |

Both commands also delete the person's rows in `discord_events`, remove their jobs from the dead-letter (failed) lists, and clear the LLM cache of every affected server. `/lore-channel remove` does the same for that channel's events and failed jobs, and clears the server's cache.

There is no command to opt back in, because opting out is the only consent action. A way back (e.g. `/opt-in`) would be a new decision for later.

### 3.10 Later: Discord OAuth2 for the dashboard (Phase 2, brief)

- **Flow:** OAuth2 authorization code flow with PKCE (Discord's docs recommend it). The dashboard sends the user to `https://discord.com/oauth2/authorize` with scopes `identify guilds`, a `state` value (CSRF protection for the login) and the registered redirect URI. The Fastify API exchanges the code for tokens at `https://discord.com/api/oauth2/token`.
- **Redirect URI without a domain:** in local mode it is `http://localhost:3000/auth/callback`. Next.js forwards `/api/*` to Fastify, so the dashboard and the API share one origin and cookies just work. For cloud mode, see [No domain](#no-domain).
- **Admin check:** `GET /users/@me/guilds` returns each server with the user's permission bits. The user may manage a server only if they have Manage Server (`0x20`) or Administrator (`0x8`) there *and* the bot is in it. Check this on every request, scoped by `guild_id`.
- **Storage:** refresh tokens encrypted at field level (PLAN.md; key from an env var). Session in an `HttpOnly`, `SameSite=Lax` cookie, `Secure` whenever the dashboard is served over HTTPS. State-changing requests need a CSRF token.
- **Portal:** add the redirect URI under OAuth2 → Redirects. The URI must match exactly what the API sends.

### 3.11 Environment variables

| Variable | Used by | Phase | Secret |
|---|---|---|---|
| `DISCORD_TOKEN` | bot, worker (REST for backfill) | 1 | Yes |
| `DISCORD_APPLICATION_ID` | bot, worker, register script | 1 | No |
| `DISCORD_DEV_GUILD_ID` | register script (dev) | 1 | No |
| `DATABASE_URL` | worker, api, Prisma CLI | 1 | Yes (has password) |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | docker compose | 1 | Password yes |
| `REDIS_URL` | bot, worker, api | 1 | Yes if it has a password |
| `AI_PROVIDER` | worker | 1 | No. App-wide chat provider: `ollama` in Phase 1 |
| `AI_MODEL` | worker | 1 | No. App-wide chat model, e.g. `llama3.1:8b` |
| `AI_API_KEY` | worker | 1 (empty for Ollama) | Yes, for hosted providers |
| `AI_BASE_URL` | worker | 1 | No. Ollama: `http://localhost:11434/v1`; empty for hosted providers |
| `EMBED_BASE_URL` | worker (embeddings) | 1 | No. Host and port of the embedding server you provide |
| `EMBED_MODEL` | worker (embeddings) | 1 | No |
| `AI_CONCURRENCY` | worker | 1 | No. Max `/ask` model calls at once, across all workers (default 1) |
| `LLM_CACHE_TTL_SECONDS` | worker | 1 | No. Lifetime of cached LLM answers (default 86400) |
| `DISCORD_CLIENT_SECRET` | api (OAuth2) | 2 | Yes |
| `DISCORD_OAUTH_REDIRECT_URI` | api | 2 | No. Local: `http://localhost:3000/auth/callback` |
| `SESSION_SECRET` | api | 2 | Yes |
| `ENCRYPTION_KEY` | api (refresh-token encryption) | 2 | Yes |

Phase 1 variables are in `.env.example` with placeholder values. Each app parses its env vars with a Zod schema at startup and exits with a clear error if one is missing. Changing `AI_*` takes effect after restarting the worker.

## No domain

**Decided:** Lorekeeper has no domain name, and nothing in this plan needs one.

- **Discord traffic is outgoing only.** The bot connects out to Discord's gateway (WebSocket); slash commands arrive on that connection, so the Interactions Endpoint URL stays empty (3.4a). The worker calls Discord's REST API (history, editing replies with the interaction token). Discord never calls us, so there are no incoming webhooks and no public endpoint for Discord.
- **Local mode:** everything is on `localhost`. The dashboard is `http://localhost:3000`, and the OAuth2 redirect URI is `http://localhost:3000/auth/callback`. Browsers treat `localhost` as a secure context, so the login works without HTTPS.
- **Discord's redirect URI rules:** Discord's OAuth2 docs (checked 2026-12-10) only say the `redirect_uri` must match one registered for the app. They don't state any scheme or host restrictions, and all their examples use HTTPS. `http://localhost` is commonly used for development; confirm it when you register it in the portal.

**Cloud mode (Phase 6): how admins reach the dashboard without a domain.** The bot, worker and API need no inbound access at all. Only the dashboard does.

| Option | URL | HTTPS / `Secure` cookies | OAuth redirect URI | Notes |
|---|---|---|---|---|
| **A. CloudFront default domain** (recommended) | `https://dxxxx.cloudfront.net` | Yes, with CloudFront's own certificate | `https://dxxxx.cloudfront.net/auth/callback` | A normal HTTPS link friends can open. CloudFront sits in front of the ALB (ideally a private ALB through a CloudFront VPC origin). New AWS service, so **Open** |
| B. Tailscale | `https://<machine>.<tailnet>.ts.net` via `tailscale serve` | Yes, with Tailscale's certificate | that `ts.net` URL | Only people in your tailnet can reach it; each admin installs Tailscale. Running it inside Fargate is extra work. New tool, so **Open** |
| C. SSH / SSM port forward | `http://localhost:3000` on the admin's machine | Not needed (`localhost`) | the same `localhost` URI as local mode | No public exposure at all, but each admin needs AWS access. Fine if only you use the dashboard |
| D. ALB DNS name | `http://xxx.elb.amazonaws.com` | **No.** ACM can't issue a certificate for AWS's ALB name, so it is plain HTTP | plain-HTTP URI | Login codes and session cookies would cross the internet unencrypted, and `Secure` cookies can't be used. **Not recommended** |

Recommendation: **A (CloudFront default domain)** when friends use the dashboard, **C** if only you do. Decide in Phase 6; until then, local mode needs nothing.

## Reliability and caching

**Decided** (round 5): keep Redis; add a concurrency limit, catch-up on startup, the outbox pattern, a dead-letter queue, a circuit breaker, an exact-match LLM cache and a raw event log. A semantic cache is a Phase 3 experiment. None of these needs a new library.

### Model concurrency: `AI_CONCURRENCY`

- The `interactive` queue's worker runs with `concurrency: AI_CONCURRENCY`, and the queue gets `queue.setGlobalConcurrency(AI_CONCURRENCY)`, so the limit holds even with several worker processes.
- Extra `/ask` jobs wait in Redis. Their reply already says "Doro is remembering…", and the 15-minute interaction-token limit (3.8) still applies, so the `/ask` timeout stays.
- Phase 4 adds model calls on `bulk` (extractors, Daily Ping). Those will share the same model server, so they'll need their own small limit; decide then.

### Outbox pattern

Problem: the worker (or, from Phase 2, the API) saves something to Postgres and must also queue a job. If it crashes between the two, the change exists without its job, or the job runs for a change that was rolled back.

- **Table** `outbox`: `id` (bigserial), `guild_id`, `queue`, `job_name`, `job_id`, `payload` (jsonb, **IDs only, never message text**), `created_at`, `sent_at` (nullable).
- **Write:** in the same Prisma transaction as the data change (`prisma.$transaction`), insert the outbox row.
- **Relay:** a loop in the worker, every ~500 ms: `SELECT … WHERE sent_at IS NULL ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED` (raw SQL), `queue.add(job_name, payload, { jobId })`, then set `sent_at`. If the relay crashes after `add` but before `sent_at`, the row is sent again, and the BullMQ job ID makes that harmless. Sent rows older than a day are deleted.
- **Used for:** `/lore-channel add` → first backfill page, each backfill page → next page, catch-up pages, and Phase 2 API actions. The **bot doesn't use it**: it has no database and no data change to keep in step with, so it adds jobs to BullMQ directly.

### Dead-letter queue

BullMQ already moves a job that has used up its retries into the queue's **failed** list; that list is the dead-letter queue.

| Queue | Retries | Kept when failed |
|---|---|---|
| `ingest`, `bulk` | 5 attempts, exponential backoff from 2 s | Yes, for 7 days (`removeOnFail: { age: 604800 }`) |
| `interactive` (`/ask` etc.) | 1 attempt (a user is waiting, and the token expires) | No: the payload contains the interaction token. The error is logged without the payload, and the user gets the failure line |

- A small script, `apps/worker/scripts/dead-letters.ts`, lists, retries or deletes failed jobs (`queue.getFailed()`, `job.retry()`, `job.remove()`). The dashboard can show them in Phase 2.
- Failed `ingest` jobs contain message text, so `/opt-out`, `/forget-me`, message deletes and `/lore-channel remove` also remove matching failed jobs (filter `getFailed()` by author, message or channel ID).

### Circuit breaker (model calls)

Hand-written, about 40 lines, state in Redis so every worker process shares it:

- **Closed** (normal): count consecutive model errors and timeouts in a Redis key.
- **Open:** after 5 failures in a row, set `ai:breaker:open` with a 30-second expiry. While it's open, `/ask` jobs skip the model and reply with the in-character failure line, and the worker pauses the `bulk` queue (`queue.pause()`).
- **Half-open:** when the key expires, the next call is a trial. Success resets the count and resumes `bulk`; failure opens the breaker again.
- The thresholds (5 failures, 30 s) are constants in code. They can become env vars if you ever need to tune them.
- Embedding calls use a second breaker with the same logic (`embed:breaker:open`), since embeddings can live on a different server.

### LLM cache (exact match, Redis)

- **Key:** `llmcache:<guildId>:<sha256 of model + full prompt + generation settings>`. The full prompt includes the core rules, the persona and the retrieved messages, so the cache hits only when the question **and** the retrieved context are identical. An edited or newly added message that changes retrieval simply misses.
- **Value:** the answer text and its citations. **TTL:** `LLM_CACHE_TTL_SECONDS` (default 24 h).
- **Where:** checked in the worker after retrieval and before the model call. Retrieval and embedding still run on every `/ask`; the cache saves the model call, which is the slow and costly part. Phase 4 extractors use the same helper.
- **Clearing (Decided):** any message delete, `/lore-channel remove`, `/opt-out` or `/forget-me` deletes all of that server's cache keys (`SCAN MATCH llmcache:<guildId>:*` + `UNLINK`), so a cached answer never quotes removed content. Persona changes (Phase 2) don't need clearing because the persona is part of the key.
- Redis runs with `noeviction` for BullMQ, so the TTL is what bounds the cache's size.

### Semantic cache (Phase 3 experiment)

Reuse an answer when a new question is *very similar* to a recent one, matched by embedding distance, in the same server. It can return an answer based on older context, so it is a measured experiment, not a default: record the hit rate and whether faithfulness drops in the README. Storage (a pgvector table or Redis 8's vector search) is decided then. It is cleared on the same events as the exact cache.

### Raw event log

- **Table** `discord_events`: `id` (bigserial), `guild_id`, `channel_id`, `message_id`, `author_id`, `type` (`create` / `edit` / `delete`), `payload` (jsonb: the job payload as received), `received_at`. Indexes on `message_id`, `author_id`, `channel_id`.
- **Write:** the `ingest` worker appends the event (after the channel and opt-out filters) in the same transaction that applies it to `messages`. Backfill and catch-up pages are logged as `create` events too.
- **Rebuild:** a `rebuild` script replays a server's or channel's events in order into fresh `messages` and chunks. Use it after changing chunking or the embedding model, with no Discord calls.
- **Append-only, except for privacy:** a message delete removes that message's earlier events (keeping a content-free `delete` event, so a replay keeps the tombstone). `/opt-out`, `/forget-me` and `/lore-channel remove` delete events by author or channel. Without this the log would break ground rules 4 and 5.

## 4. Directory layout

**Decided:** pnpm-workspace monorepo. Tree, with **(skeleton)** marking what exists now and the rest planned:

```
lorekeeper/
├── package.json                 (skeleton) root scripts: typecheck, test
├── pnpm-workspace.yaml          (skeleton) apps/* and packages/*
├── tsconfig.base.json           (skeleton) strict settings shared by all packages
├── docker-compose.yml           (skeleton) local dev: postgres+pgvector, redis
├── .env.example                 (skeleton) placeholders, copy to .env
├── .gitignore                   (skeleton)
├── docs/
│   ├── PLAN.md
│   ├── SETUP_PLAN.md            this file
│   └── adr/                     Phase 6: one ADR per design decision
├── apps/
│   ├── bot/                     (skeleton: package.json) discord.js gateway process
│   │   ├── scripts/register-commands.ts
│   │   └── src/
│   │       ├── main.ts          create client, attach handlers, log in
│   │       ├── core/            env.ts (Zod), discord-client.ts, queues.ts (BullMQ Queue instances)
│   │       └── features/
│   │           ├── ingest/      message create/update/delete handlers → enqueue
│   │           ├── ask/         /ask command definition + handler (ack, enqueue)
│   │           ├── channels/    /lore-channel add|remove (Manage Server check) → enqueue
│   │           └── consent/     /opt-out and /forget-me → enqueue
│   ├── worker/                  (skeleton: package.json) BullMQ workers
│   │   └── src/
│   │       ├── main.ts          one Worker per queue, with concurrency and limits
│   │       ├── core/            env.ts, discord-rest.ts, ai-models.ts (provider setup)
│   │       └── features/
│   │           ├── ingest/      upsert message, chunking.ts, embedding.ts, edit/delete handling
│   │           ├── backfill/    backfill-page job
│   │           ├── ask/         retrieval.ts, prompt.ts (core rules, fixed in code), answer.ts
│   │           └── consent/     forget-me job
│   ├── api/                     (skeleton: package.json) Fastify
│   │   └── src/
│   │       ├── main.ts          build app, register routes, listen
│   │       ├── core/            env.ts, auth (Phase 2), errors
│   │       ├── routes/          health-routes.ts, then one <feature>-routes.ts each (thin)
│   │       └── features/        business logic the routes call
│   └── web/                     Phase 2: Next.js dashboard
├── packages/
│   ├── db/                      (skeleton) Prisma
│   │   ├── prisma.config.ts     (skeleton) schema + migrations paths, DATABASE_URL
│   │   ├── prisma/schema.prisma (skeleton) generator + datasource only, for now
│   │   ├── prisma/migrations/   created by the first `migrate dev`
│   │   └── src/
│   │       ├── client.ts        PrismaClient with the pg adapter
│   │       └── <area>.ts        data-access functions; every one takes guildId
│   └── shared/                  planned: queue names, job payload Zod schemas, job ID helpers
│       └── src/queues.ts
└── infra/                       Phase 6: terraform/ for AWS
```

Rules this follows:
- **core vs features:** each app has `src/core/` (env, clients, connections) and `src/features/<feature>/` (logic). Routes live in `apps/api/src/routes/` and stay thin: parse with Zod, call a feature function, return.
- **One data-access layer:** all Prisma queries live in `packages/db/src/`. Every function takes `guildId` and filters by it, so no caller can forget the tenant filter. The apps never build their own `where` without it.
- **Shared contracts:** bot and worker agree on queue names and job payloads through `packages/shared`, validated with Zod on both sides.
- **Tests sit next to the code:** `chunking.ts` + `chunking.test.ts`.
- **File names:** kebab-case (`register-commands.ts`, `health-routes.ts`).
- **No empty folders:** a folder is created when its first real file is.
- **Local dev runs on the host:** only Postgres and Redis run in Docker. Each app starts from its own terminal with `pnpm dev:bot`, `pnpm dev:worker` or `pnpm dev:api` (`node --watch --env-file=../../.env src/main.ts`: restarts on save, reads the root `.env`, no extra library). The AI model server is not part of the app; `AI_BASE_URL` and `EMBED_BASE_URL` point at a host and port you provide.
- **Whole app in Docker later:** Dockerfiles for bot, API and worker plus app services in `docker-compose.yml` come once the apps have code, so the whole thing can be moved as one.

## 5. Database migrations

**Decided:** Prisma, migrations run **by hand only**. Nothing runs migrations automatically: not app startup, not a compose service.

### 5.1 Files

- `packages/db/prisma/schema.prisma`: the models. The source of truth for tables Prisma understands.
- `packages/db/prisma/migrations/<timestamp>_<name>/migration.sql`: plain SQL, committed to git, applied in order. You can (and for pgvector must) edit these before applying them.
- `packages/db/prisma.config.ts`: Prisma 7 keeps the connection URL here, not in the schema. It loads the repo-root `.env` if there is one.

### 5.2 Everyday workflow (local)

```bash
# 1. Edit packages/db/prisma/schema.prisma
# 2. Create the migration SQL without applying it, so you can read it first:
pnpm --filter @lorekeeper/db migrate:create --name add_messages
# 3. Read (and if needed edit) prisma/migrations/<timestamp>_add_messages/migration.sql
# 4. Apply it to your local database and regenerate the client:
pnpm --filter @lorekeeper/db migrate:dev
# 5. Commit schema.prisma and the new migration folder together.
```

- `migrate dev` is for your **local** database only. It uses a temporary "shadow database" to detect drift, and may offer to **reset** (wipe) the database if the history doesn't match. Never point it at a shared or production database.
- After pulling someone else's migrations: `pnpm --filter @lorekeeper/db migrate:dev` (applies them) and `pnpm --filter @lorekeeper/db generate` (refreshes the client).
- `prisma migrate reset` wipes the **local** database and replays every migration. Useful to check migrations apply cleanly from scratch.
- Don't use `prisma db push` beyond throwaway experiments: it changes the database without creating a migration.

### 5.3 Other environments (test DB, cloud)

```bash
DATABASE_URL=<target database URL> pnpm --filter @lorekeeper/db migrate:deploy
pnpm --filter @lorekeeper/db migrate:status   # what's applied, what's pending
```

`migrate deploy` only applies committed migrations, in order. It never generates SQL, never resets and doesn't use a shadow database. In Phase 6 you run it by hand (or from a manually triggered CI job) before deploying new app versions. Take a database snapshot first.

### 5.4 pgvector

Prisma has no built-in vector type, so pgvector needs three manual pieces:

**1. Enable the extension: the very first migration.**

```bash
pnpm --filter @lorekeeper/db migrate:create --name enable_pgvector
```

With no model changes this creates an empty `migration.sql`. Put this in it, then run `migrate:dev`:

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

The `pgvector/pgvector` Docker image has the extension installed; this statement turns it on in the database. On AWS RDS, pgvector is available as an extension as well. The skeleton doesn't use Prisma's `postgresqlExtensions` preview feature: the plain SQL migration is enough, and keeps the schema free of preview flags.

**2. The column: `Unsupported("vector(768)")`.**

```prisma
embedding      Unsupported("vector(768)")?   // nomic-embed-text has 768 dimensions
embeddingModel String @map("embedding_model")
```

- Prisma creates the column in the migration, but the generated client **can't read or write it**. Make it optional (`?`) so normal `create()` calls still work, then set it with raw SQL.
- The size is tied to the embedding model (PLAN.md: fixed per deployment). Changing the model means a migration plus a re-index job.

**3. Writes and search: `$executeRaw` / `$queryRaw`.**

```ts
// Store an embedding (vector passed as a '[0.1,0.2,...]' string and cast).
await prisma.$executeRaw`
  UPDATE chunks SET embedding = ${JSON.stringify(vector)}::vector
  WHERE id = ${chunkId} AND guild_id = ${guildId}`;

// Search: always filtered by guild_id.
const hits = await prisma.$queryRaw<ChunkHit[]>`
  SELECT id, text, 1 - (embedding <=> ${JSON.stringify(queryVector)}::vector) AS score
  FROM chunks
  WHERE guild_id = ${guildId} AND embedding IS NOT NULL
  ORDER BY embedding <=> ${JSON.stringify(queryVector)}::vector
  LIMIT ${k}`;
```

- Always use the **tagged template** form. Prisma turns `${}` into bound parameters. Never use `$queryRawUnsafe` with anything that came from a user or a message.
- `<=>` is cosine distance, so the score is `1 - distance`.
- These functions live in `packages/db/src/` with a `guildId` parameter, like every other query. Prisma's TypedSQL (`.sql` files + `prisma generate --sql`) can type these results later if you want.

**HNSW index (PLAN.md puts it in Phase 6; it can come earlier).** Create it in its own hand-written migration (`migrate:create --name add_chunk_embedding_hnsw_index`):

```sql
CREATE INDEX chunks_embedding_hnsw_idx ON chunks USING hnsw (embedding vector_cosine_ops);
```

- Prisma can't describe this index in `schema.prisma`. A later `migrate dev` may therefore generate a `DROP INDEX chunks_embedding_hnsw_idx`. That's one reason to always use `migrate:create` and read the SQL: delete that line if it appears.
- An HNSW index plus a `guild_id` filter can return fewer than `k` rows, because the index finds nearest neighbours first and the filter is applied afterwards. pgvector's iterative scans (`SET hnsw.iterative_scan = relaxed_order`) fix this; check it with the recall@k eval in Phase 3.

### 5.5 Conventions

- **Tables:** Prisma models are PascalCase and singular (`Message`); map them to snake_case plural tables (`@@map("messages")`). Fields are camelCase mapped to snake_case (`guildId String @map("guild_id")`). Raw SQL then reads naturally and matches PLAN.md's `guild_id`.
- **`guild_id` on every table** that holds server data, and as the first column of the main index (`@@index([guildId, ...])`).
- **Discord IDs** (snowflakes) are stored as `String` (TEXT). They don't fit in a JS `number`, and Prisma's `BigInt` returns `bigint`, which `JSON.stringify` can't handle.
- **Timestamps** use `@db.Timestamptz(3)`.
- **Migration names:** snake_case, verb first, one topic each: `enable_pgvector`, `add_messages`, `add_chunk_embedding_hnsw_index`.

### 5.6 Review checklist (before every `migrate:dev`)

- [ ] Read `migration.sql`. Does it do only what you meant?
- [ ] No `DROP TABLE`, `DROP COLUMN` or column type change unless planned, with a data plan.
- [ ] No unexpected `DROP INDEX` of the hand-made HNSW index.
- [ ] New `NOT NULL` columns on tables with data have a default or a backfill step.
- [ ] Every new table with server data has `guild_id` and an index starting with it.
- [ ] Hand-written SQL (extensions, vector indexes) sits in its own migration.
- [ ] It applies from scratch: `prisma migrate reset` locally, then the tests pass.
- [ ] `schema.prisma` and the migration folder are in the same commit.
- [ ] **Never edit a migration that has already been applied anywhere.** Prisma stores checksums; write a new migration instead.

### 5.7 Rollback: fix forward

Prisma has no "down" migrations. The plan:

- **Normal case:** to undo a change, write a **new** migration that reverses it, then `migrate deploy` it. `prisma migrate diff` can draft the SQL between two schema states.
- **A migration failed halfway on a target DB:** fix the cause, then mark it with `prisma migrate resolve --rolled-back <migration_name>` (after undoing any partial changes by hand) and deploy the corrected migration. Or use `--applied` if you finished it by hand.
- **Data safety:** take a snapshot before every `migrate deploy` to a real environment (`pg_dump` locally, an RDS snapshot in AWS). Restoring a snapshot is the last resort.
- **Locally:** `prisma migrate reset` is fine. Local data can be rebuilt from Discord by backfilling again.

### 5.8 Proposed Phase 1 tables (revised, still a proposal)

These are **only a proposal**, revised after your round-2 answers. `schema.prisma` has no models until you approve them.

| Table | Columns (main ones) | Purpose |
|---|---|---|
| `guilds` | `id` (snowflake, PK), `name`, `joined_at` | Servers the bot is in |
| `channels` | `id` (PK), `guild_id`, `name`, `opted_in` (default false), `backfill_before_id` (nullable), `backfill_done`, `updated_at` | Channel opt-in via `/lore-channel` (ground rule 2) and the backfill cursor |
| `member_opt_outs` | `guild_id` + `user_id` (PK), `opted_out_at` | People who used `/opt-out` (or `/forget-me`) in a server. No row = opted in (the default) |
| `messages` | `id` (snowflake, PK), `guild_id`, `channel_id`, `author_id`, `content`, `reply_to_id`, `created_at`, `edited_at`, `deleted_at` | Raw messages, needed to rebuild chunks after edits and deletes. Index `(guild_id, channel_id, created_at)` and `(author_id)` for opt-out and `/forget-me` |
| `chunks` | `id` (uuid, PK), `guild_id`, `channel_id`, `text`, `embedding vector(768)` (nullable), `embedding_model`, `first_message_at`, `last_message_at` | Conversation chunks for retrieval |
| `chunk_messages` | `chunk_id` + `message_id` (PK), `guild_id` | Which messages are in which chunk: used for citations, edits, deletes, opt-out and `/forget-me` |
| `discord_events` | `id` (bigserial, PK), `guild_id`, `channel_id`, `message_id`, `author_id`, `type`, `payload` (jsonb), `received_at` | Raw event log ([Reliability and caching](#raw-event-log)) |
| `outbox` | `id` (bigserial, PK), `guild_id`, `queue`, `job_name`, `job_id`, `payload` (jsonb, IDs only), `created_at`, `sent_at` | Outbox pattern ([Reliability and caching](#outbox-pattern)) |

What changed from the first proposal: `member_consents` (opt-in) became `member_opt_outs` (opt-out). There is no table for AI settings: the provider, model, API key and base URL are app-wide env vars (section 1), and there are no per-server cost caps.

There's no persona table in Phase 1: the persona is hard-coded (PLAN.md Phase 1). Persona versions and question history are Phase 2 tables.

## 6. Phase 1 build order

Goal (PLAN.md): `/ask` answers questions about the demo server in character, with correct message links.

**Step 0: tools and local services**
1. Install Node 24+ (you have 26) and pnpm (`npm install -g pnpm@12`). Corepack is no longer bundled with recent Node.
2. `cp .env.example .env` and fill in the Discord values and a local Postgres password (in both `POSTGRES_PASSWORD` and `DATABASE_URL`). Leave `AI_PROVIDER=ollama`.
3. `docker compose up -d` (Postgres and Redis). Point `AI_BASE_URL` / `EMBED_BASE_URL` at your model server and make sure the models named in `AI_MODEL` and `EMBED_MODEL` are available there (for Ollama: `ollama pull nomic-embed-text` and `ollama pull llama3.1:8b`, or whatever fits your hardware).
4. `pnpm install`. If pnpm reports ignored build scripts, run `pnpm approve-builds` and approve the Prisma packages.
5. `pnpm --filter @lorekeeper/db generate` and `pnpm typecheck`.
6. From Step 5 on, start each app in its own terminal: `pnpm dev:bot`, `pnpm dev:worker`, `pnpm dev:api` (each needs its `src/main.ts`, written in Steps 5, 6 and 11).

**Step 1: Discord application and demo server.** Section 3.1 and 3.3. Invite the bot to the demo server only.

**Step 2: scripted demo server.** Decide what to plant (PLAN.md open question) and how to post it. Options: post it yourself and with friends, or a script that posts through channel webhooks with a different display name per "character". Never through a user account (no self-bots). Webhook messages count as bot messages, so the webhook option also needs a rule for ingesting them in the demo server (and for how consent applies to made-up characters). Posting them yourself avoids both.

**Step 3: database.** First migration `enable_pgvector` (5.4), then the approved Phase 1 tables (5.8) as `add_ingestion_tables`. Write `packages/db/src/client.ts` and the guild-scoped data-access functions.

**Step 4: shared queue contracts.** `packages/shared/src/queues.ts`: the queue names `interactive` / `ingest` / `bulk`, one Zod schema per job payload, and job ID helpers (`messageJobId(id)` → `msg-<id>`).

**Step 5: bot.** Env parsing, client with intents and partials (3.2), `register-commands.ts` (3.4), message event handlers that enqueue (3.5), and command handlers that acknowledge and enqueue (`/ask`, `/lore-channel`, `/opt-out`, `/forget-me`). No database access. Check: messages in the demo server appear as jobs in Redis.

**Step 6: worker, ingestion and channels.** The `/lore-channel` jobs (set `opted_in`; on remove, delete that channel's messages and chunks). A worker on `ingest`: drop messages from channels that aren't opted in and from authors who have opted out, upsert the message, chunk, embed with Ollama (`@ai-sdk/openai-compatible`), store the vector with `$executeRaw`. Chunking: group by reply chain, or by time gaps in a channel (e.g. a new chunk after 10 minutes of silence). Embedding the latest chunk again when it grows is fine. Check: chunks with embeddings appear in Postgres, with `guild_id` set.

**Step 7: edits and deletes** (3.7), the raw event log, and catch-up on startup (3.5).

**Step 8: outbox and backfill.** The `outbox` table and its relay, then backfill (3.6) in the worker, started by `/lore-channel add` through the outbox.

**Step 9: `/opt-out` and `/forget-me`** (3.9).

**Step 10: `/ask` in the worker** (3.8). The app-wide chat model from `AI_PROVIDER` / `AI_MODEL`, retrieval with `$queryRaw` filtered by `guild_id`, the layered prompt with core rules fixed in code (message content wrapped and labelled as data, never instructions), the hard-coded Archivist persona, and the refusal from PLAN.md when nothing relevant is found. The answer, or the failure line, goes back by editing the interaction reply.

**Step 10a: reliability.** `AI_CONCURRENCY` on the `interactive` queue, retry and failed-job settings per queue plus the `dead-letters.ts` script, the circuit breakers, and the exact-match LLM cache with per-server clearing.

**Step 11: API.** Fastify with a health route (`GET /health`: checks Postgres and Redis). In Phase 1 the API is thin; it grows in Phase 2.

**Step 12: tests (Vitest).**
- Chunking: time gaps, reply chains, edits rebuilding a chunk.
- Permissions / tenancy: data-access functions called with server A's ID never return server B's rows, including vector search.
- Idempotency: the same `message-create` job processed twice → one row and one chunk entry.
- Edit and delete: the tombstone stops a later create from bringing a message back.
- `/opt-out`: the person's messages in that server are gone from `messages`, chunks and `chunk_messages`; their messages in another server are untouched; new messages from them in that server are dropped.
- `/forget-me`: none of the person's messages remain in any server, and new messages are dropped.
- `/lore-channel`: refused without Manage Server; removing a channel deletes only that channel's data.
- `/ask` failure: when the model call throws or times out, the reply is edited to the in-character failure line.
- Outbox: a rolled-back transaction leaves no outbox row; a row sent twice gives one job.
- Circuit breaker: after 5 failures `/ask` gets the failure line without calling the model, and `bulk` is paused; a success after the cool-down closes it.
- LLM cache: the same prompt calls the model once; a different retrieved context misses; a message delete, `/opt-out` or `/forget-me` clears only that server's keys.
- Raw event log: a replay rebuilds the same messages; deleted messages and opted-out authors don't come back.
- Catch-up: messages newer than the newest stored one are ingested; older ones are not fetched again.
- Endpoints: `fastify.inject()` against the health route.
- Database tests use a separate `lorekeeper_test` database in the same Postgres container, migrated with `migrate deploy`. Discord and Ollama calls are mocked with `vi.mock`.

**Done when:** `/ask` in the demo server returns an in-character answer with correct message links, and "I don't know" for things never discussed.

## 7. Later phases (brief)

- **Phase 2: dashboard + personas.** `apps/web` (Next.js) with Discord OAuth2 (3.10) handled by the Fastify API, on `localhost` (see [No domain](#no-domain)). Field encryption for refresh tokens (node:crypto AES-256-GCM recommended in place of Fernet; decide then). Tables for persona versions and question history. No model tab: the provider stays app-wide in env vars; add an `@ai-sdk/*` package when you switch `AI_PROVIDER` to a hosted provider. Capability flags per configured model pick between agent and fixed pipeline. Tests for "server A's admin can't edit server B's persona or channels".
- **Phase 3: evals + guardrail + tracing.** Golden set and persona/model evals (Evalite recommended), run in GitHub Actions with a score threshold. Prompt-injection guardrail with Vitest tests. Tracing through the AI SDK's OpenTelemetry output to Logfire's Node SDK.
- **Phase 4: lore features + agent.** `generateObject` with Zod schemas for `LoreEntry`, `Oath`, `FAQEntry`. Tools and a sub-agent with the AI SDK. Daily Ping as a BullMQ job scheduler (repeatable job) on `bulk`, spread across the hour. The LangGraph.js + Langfuse comparison.
- **Phase 5: MCP server.** `@modelcontextprotocol/sdk` exposing `search_lore` and one prompt, reusing `packages/db` search (still guild-scoped).
- **Phase 6: production.** `infra/terraform`: ECS Fargate (api, bot, worker), RDS Postgres with pgvector, ElastiCache for Redis, `AI_*` and other secrets from Secrets Manager, dashboard access per [No domain](#no-domain). `migrate deploy` by hand before each release. RDS Proxy, HNSW index, `prom-client` metrics, k6 load test, autoscaling on BullMQ queue depth, ADRs in `docs/adr/`.

## Decisions

Closed:

| # | Question | Answer |
|---|---|---|
| D1 | Where does backfill run? | Worker: one page per `bulk` job, cursor in Postgres; the bot has no database access (3.6) |
| D2 | Phase 1 tables / AI settings | Not approved as first proposed. The AI provider and model are app-wide, in env vars, switched by restart; no per-server provider, model, key, base URL or cost cap. Tables revised in 5.8 |
| D3 | Channel opt-in before the dashboard | `/lore-channel add #channel` / `remove`, Manage Server only |
| D4 | Person consent | Everyone in by default; `/opt-out` is the only consent action (3.9) |
| D5 | AI SDK provider for Ollama | `@ai-sdk/openai-compatible` at Ollama's `/v1` |
| D6 | `/ask` failure text | "The Archivist has misplaced the scrolls. Try again shortly." |
| D7 | Domain | None. Gateway interactions only; nothing needs a domain ([No domain](#no-domain)) |
| D10 | Local dev | Postgres + Redis in Docker; bot, worker, API from a terminal each; whole app in Docker later; the model server is provided by you (host and port) |
| D11 | Reliability | Keep Redis. `AI_CONCURRENCY`, catch-up on startup, outbox, dead-letter queue, circuit breaker, exact LLM cache cleared per server, raw event log; semantic cache as a Phase 3 experiment ([Reliability and caching](#reliability-and-caching)) |

Still open:

| # | Question | Recommended | When |
|---|---|---|---|
| D8 | Approve the revised Phase 1 tables in 5.8 (now including `discord_events` and `outbox`)? | As revised | Before Step 3 |
| D9 | How do admins reach the dashboard in cloud mode without a domain? | CloudFront default `*.cloudfront.net` URL (new AWS service), or an SSH/SSM tunnel if only you use it | Phase 6 |
