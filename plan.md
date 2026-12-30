# Waypoint Full-Stack Migration Plan

This is the working plan for turning Waypoint from a browser-only localStorage app into a
self-hosted full-stack app: Vite React client + Express TypeScript server + Postgres or
Supabase, with no login. `todo.md` tracks the tasks of the current phase only and is rewritten
when a phase starts.

## Phase Status

| Phase | Name | Status |
|-------|------|--------|
| 1 | Workspace split (client / server / shared) | Done |
| 2 | Server foundation + local Postgres provisioning | Done |
| 3 | Supabase adapter + data copy | Done |
| 4 | REST API + client cut-over + setup wizard | Done |
| 5 | Server-side YouTube + AI queue | Done |
| 6 | Packaging, docs, deployment notes | Done |

Update the table as phases start and finish. Every phase ends with a green build, green tests,
and a short note in `todo.md` describing what was verified.

## Locked Decisions

- **Stack:** existing Vite + React + TypeScript + Tailwind client; Express + TypeScript server;
  npm workspaces (`client/`, `server/`, `shared/`).
- **Database:** local Postgres through `pg`, or Supabase through `@supabase/supabase-js`
  (Project URL + `service_role` key). Same tables on both.
- **Both configured:** one active database at a time, switchable in Settings. A copy tool moves
  data to the other database.
- **Auth:** none. Open-source, self-hosted, single-user, one dataset per install.
- **Config:** server-side `.waypoint/config.json` written by the in-app `/setup` wizard. API
  keys never reach the browser. `.waypoint/` is gitignored.
- **Local Postgres:** app-managed cluster. No Docker. Detect `initdb` / `pg_ctl` / `psql`; if
  missing show the OS install command and a Retry button. Setup asks for a name (database and
  data folder, default `waypoint`) and a password (prefilled `postgres`). Data lives in
  `.waypoint/pg/<name>`. Starts with the server, stops on graceful shutdown.
- **OS support:** Windows, macOS and Linux equally for the local Postgres scripts.
- **Supabase:** server-only access. Browser never calls Supabase directly.
- **YouTube + AI:** moved to the server using keys from config. AI queue status persists in the
  database; `loading` resets to `pending` when the server restarts.
- **Data movement:** JSON export/import in the app, `npm run db:copy`, raw SQL migrations.
- **Old data:** start fresh. No localStorage migration.
- **Hermes:** out of scope for this migration. The REST API uses stable IDs and ISO timestamps
  so a local Hermes agent can call it later.

## Repository Layout

```
package.json            workspaces + root scripts (dev, build, test, lint, db:copy)
scripts/
  dev.mjs               starts API + Vite together (no extra dependency)
  db-copy.ts            copies all data between local Postgres and Supabase
client/                 Vite React app (current src/, index.html, public/, configs)
  src/                  pages, components, hooks, lib (ai/youtube/keys removed in phase 5)
server/
  src/
    index.ts            Express entry, SPA fallback, local PG lifecycle hooks
    config.ts           read/write .waypoint/config.json, masked output
    db/
      types.ts          Database adapter interface + row types
      pg.ts             PgAdapter (local Postgres, SQL)
      supabase.ts       SupabaseAdapter (supabase-js)
      migrate.ts        migration runner (schema_migrations)
      local-pg.ts       detect binaries, initdb, pg_ctl start/stop, createdb
      copy.ts           copy all tables from one adapter to another
    routes/             /api/v1 route modules
    services/           youtube.ts, ai.ts, ai-queue.ts
  migrations/
    001_init.sql
  test/                 supertest + adapter contract tests
shared/
  types.ts, dates.ts, plan.ts (+ tests)
.waypoint/              gitignored: config.json, pg/<name>/
```

## Config File (`.waypoint/config.json`)

```jsonc
{
  "activeDb": "local",                 // "local" | "supabase"
  "local": { "name": "waypoint", "password": "...", "port": 5432 },
  "supabase": { "url": "https://xxx.supabase.co", "serviceRoleKey": "...", "dbUrl": null },
  "keys": { "youtubeApiKey": "", "aiProvider": "openrouter", "aiApiKey": "", "aiBaseUrl": "", "aiModel": "" }
}
```

- Path overridable with `WAYPOINT_CONFIG`; `PORT` and `HOST` env vars override the server
  listener (default `127.0.0.1:3001`).
- API never returns secrets; config responses mask them (`hasKey: true`, last 4 chars at most).
- File written with owner-only permissions where the OS supports it.

## Database Schema (both backends)

- `settings` — singleton row `id = 1`: `daily_goal_hours`, `overall_deadline`, `study_multiplier`
- `courses` — `id`, `name`, `playlist_id`, `playlist_url`, `position`, `start_date`, `deadline`
- `topics` — `id`, `course_id`, `position`, `video_id`, `original_title`, `title`, `description`,
  `duration_seconds`, `completed_at`, `not_today_date`, `ai` jsonb, `must_know` jsonb, `tasks` jsonb
- `optional_tasks` — `id`, `text`, `estimated_minutes`, `done`, `position`
- `schema_migrations` — `version`, `applied_at`

`must_know` and `tasks` stay JSON on the topic row: small, ordered, always saved with the topic.
No `user_id` columns (single-user install).

## API Surface (`/api/v1`)

- **Setup/config**
  - `GET /setup/status` — configured?, active DB, schema applied?
  - `POST /setup/test-db` — test local or Supabase credentials
  - `POST /setup/config` — save DB config and keys; creates/starts local cluster when local chosen
  - `GET /setup/local-pg` — binary detection + install command for current OS
  - `POST /setup/local-pg/init` — create/start local cluster + run migrations
  - `GET /config` — masked config
  - `PUT /config/keys` — update AI/YouTube keys
  - `POST /config/active-db` — switch active database
  - `POST /config/copy` — copy active data to the other configured database
- **Data**
  - `GET /state` — full `AppData` snapshot (initial load)
  - `PUT /settings`
  - Courses: `POST /courses`, `PATCH /courses/:id`, `DELETE /courses/:id`, `POST /courses/reorder`
  - Topics: `POST /courses/:id/topics`, `PATCH /topics/:id`, `DELETE /topics/:id`,
    `POST /topics/:id/complete`, `POST /topics/:id/uncomplete`, `POST /topics/:id/not-today`,
    `POST /topics/:id/must-know/:itemId/review`, add/edit/delete must-know items
  - Topic tasks: `POST /topics/:id/tasks`, `PATCH /topics/:id/tasks/:taskId`,
    `DELETE /topics/:id/tasks/:taskId`, complete/uncomplete
  - Optional tasks: `POST /optional-tasks`, `PATCH /optional-tasks/:id`, `DELETE /optional-tasks/:id`
- **Backup**
  - `GET /backup/export`, `POST /backup/import` (validate + replace in one call; client confirms first)
- **YouTube / AI**
  - `POST /youtube/playlist`
  - `POST /topics/:id/generate`
  - `POST /courses/:id/generate-pending`
  - `POST /courses/:id/retry-failed`
  - `GET /courses/:id/ai-status`
- All request bodies validated with zod. Errors return `{ error: string, details?: ... }`.

## Local Postgres Flow

1. `GET /setup/local-pg` checks PATH and common install dirs:
   - Windows: `C:\Program Files\PostgreSQL\<ver>\bin`
   - macOS: Homebrew `opt/postgresql@*/bin`, `/Applications/Postgres.app/...`
   - Linux: `/usr/lib/postgresql/*/bin`, `/usr/local/pgsql/bin`
2. If missing, return a copyable install command per OS (winget / brew / apt) and the wizard
   shows it with a Retry button. The server never runs an installer.
3. `POST /setup/local-pg/init` with `{ name, password }`:
   - validate name (`[a-z0-9_-]{1,32}`) and non-empty password
   - `initdb -D .waypoint/pg/<name> -U postgres --pwfile=<temp> --auth=scram-sha-256 -E UTF8`
   - pick port 5432 if free else next free port
   - `pg_ctl -D ... -o "-p <port>" -w start`, `createdb -h 127.0.0.1 -p <port> -U postgres <name>`
   - run migrations, save config, set `activeDb = "local"`
   - on failure remove any half-created data dir
4. Server boot: if config is valid, ensure local Postgres is running when it is active or
   configured (start via `pg_ctl` if not running). On SIGINT/SIGTERM stop the cluster with
   `pg_ctl stop -m fast` only if this server started it.

## Supabase Flow

1. Setup asks for Project URL and `service_role` key, tests with a simple query.
2. Schema: if user also provides the Supabase Postgres connection string (optional field), the
   server runs migrations through `pg`. Otherwise setup shows the SQL with a Copy button and a
   "Check schema" button.
3. RLS stays enabled with no policies; the service_role key bypasses it. Keys stay server-side.

## Server AI + YouTube

- Move prompt building, response parsing/validation, provider defaults and batching from
  `client/src/lib/ai.ts` to `server/src/services/ai.ts`; keys come from config.
- Move playlist fetching from `client/src/lib/youtube.ts` to `server/src/services/youtube.ts`.
- In-process AI queue reads/writes topic `ai.status` in the active DB. On server boot, topics
  stuck in `loading` are reset to `pending`. Client polls `GET /courses/:id/ai-status` while
  generation is running.
- Client `keys.ts` is removed; Settings only edits keys through the server.

## Phases

Each phase: write its checklist into `todo.md`, finish every item, run the verification, update
the status table here, then rewrite `todo.md` for the next phase.

### Phase 1 — Workspace split

- Root npm workspaces: `client/`, `server/` (placeholder), `shared/`.
- Move frontend source/configs into `client/`.
- Move `types.ts`, `dates.ts`, `plan.ts` and their tests into `shared/`; add `@shared/*` alias
  in client TypeScript, Vite and Vitest configs.
- Root scripts: `dev`, `build`, `test`, `lint`.
- **Verify:** all existing tests pass under the new layout, production build succeeds, lint has
  no errors, existing client still runs on localStorage as before.

### Phase 2 — Server foundation + local Postgres

- Express app with `/api/v1` router, JSON error handler, `GET /api/v1/health`.
- `config.ts` read/write `.waypoint/config.json` (gitignore `.waypoint/`).
- `Database` adapter interface + `PgAdapter` + migration runner + `001_init.sql`.
- Local Postgres provisioner: OS detection, binary lookup, install command output, initdb,
  pg_ctl start/stop, port picking, cleanup on failure.
- Setup routes for status, test-db, local-pg detect/init, config save.
- **Verify:** `npm test` (server unit tests with fake adapter + real local-PG provisioner test on
  this machine: create -> connect -> write/read -> stop -> start -> data still there),
  `npm run build`, `npm run lint`.

### Phase 3 — Supabase adapter + data copy

- `SupabaseAdapter` implementing every `Database` method.
- Contract test suite run against `PgAdapter` (real local PG) and `SupabaseAdapter` (mocked
  client) with identical expectations.
- Migrations SQL for Supabase path, schema check.
- `copy.ts` + `POST /api/v1/config/copy` + `npm run db:copy`; local Postgres target writes inside one
  transaction, Supabase REST target is best-effort (documented in `supabase.ts`).
- **Verify:** contract tests pass for both adapters; copy round-trip test (pg -> fake supabase ->
  pg) preserves every entity; `npm run build`.

### Phase 4 — REST API + client cut-over + setup wizard

- All data routes listed above with zod validation and tests (supertest against fake adapter or
  real local PG).
- Client: API client, store loads from `GET /state`, store actions call endpoints; remove
  localStorage persist for data and keys.
- `/setup` wizard: database choice (local Postgres / Supabase) -> fields -> test -> create ->
  API keys -> done. `SetupGate` redirects to `/setup` until configured.
- Settings: database section (status, switch active DB, copy to other DB), keys edited through
  server, export/import through API, rest of page unchanged.
- **Verify:** tests pass; build passes; live browser flow against fresh local Postgres (setup ->
  add data -> refresh persisted -> switch/copy DB -> export/import); client lint no errors.

### Phase 5 — Server-side YouTube + AI queue

- Server YouTube service + `POST /youtube/playlist`.
- Server AI service (all providers, batching, retry/backoff) + queue + routes.
- Client calls those routes, polls status while busy; remove `client/src/lib/ai.ts`,
  `youtube.ts`, `keys.ts` and their tests (logic/coverage lives on server).
- **Verify:** server tests with mocked YouTube/AI; UI flow for add course, generate, retry,
  pending resume after server restart; `npm run build`, `npm test`, `npm run lint`.

### Phase 6 — Packaging, docs, deployment notes

- `scripts/dev.mjs` runs API + Vite together; `npm run build` builds client + server.
- Production server serves `client/dist` with SPA fallback for non-`/api` routes.
- README rewrite: requirements, setup (local Postgres install commands per OS, Supabase,
  keys), dev/build/prod, deploy notes (`HOST`, `PORT`, `WAYPOINT_CONFIG`, no-login warning),
  data copy/backup.
- `.gitignore` additions, `.env` cleanup, remove stale `public/_redirects` note if superseded.
- **Verify:** production build started and exercised (`/`, deep link `/course/x`, `/setup`,
  `/api/v1/health`); all tests pass; lint no errors.

## Out of Scope (This Migration)

- Hermes agent integration or API tokens (REST shape is ready for it).
- Multi-user accounts, profiles, public-hosting auth, per-user RLS.
- Automatic migration of existing localStorage data (start fresh).
- Docker-based local Postgres or OS service registration.
