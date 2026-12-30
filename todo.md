# TODO — Phase 6: Packaging, docs, deployment notes

Current phase: **Phase 6 — Packaging, docs, deployment notes**
Plan: see `plan.md`. This file lists only the current phase. When this phase is verified, replace
the whole file with the checklist for the next phase.

## Phase 6 checklist

- [x] `scripts/dev.mjs` runs API + Vite together (no extra dependency); root `npm run dev` uses it.
- [x] `npm run build` builds client + server; production server serves `client/dist` with SPA
      fallback for non-`/api` routes (and a working production `npm start`).
- [x] README rewrite: requirements, setup (local Postgres install commands per OS, Supabase,
      keys), dev/build/prod, deploy notes (`HOST`, `PORT`, `WAYPOINT_CONFIG`, no-login warning),
      data copy/backup.
- [x] `.gitignore` additions, `.env` cleanup, remove stale `public/_redirects` note/file if
      superseded.
- [x] Verify: production build started and exercised (`/`, deep link `/course/x`, `/setup`,
      `/api/v1/health`); `scripts/dev.mjs` starts both processes; `npm test`, `npm run build`,
      `npm run lint` (no errors).

## Verification log

- Phase 1: workspaces in place; `shared` 61 tests, `client` 34 tests pass; `npm run build`
  succeeds (`client/dist`); `npm run lint` no errors; `npm run dev` returned HTTP 200 on 5173.
- Phase 2: server workspace builds (`tsc`), server tests 30/30 (config, setup routes, adapter
  contract against real local Postgres, local cluster create -> migrate -> write/read -> stop ->
  start -> data kept); root `npm run build` and `npm run lint` pass.
- Phase 3: SupabaseAdapter passes the shared database contract (mocked PostgREST client),
  schema SQL + check/migrate routes added, copy round-trip pg -> fake supabase -> pg preserves
  every entity, copy route tested; server tests 50/50; root build + lint pass.
- Phase 4: `DatabaseManager`, full REST data routes with zod validation, AI/YouTube proxy routes,
  client API module + queue-backed store (no localStorage data/keys), `/setup` wizard with local
  Postgres or Supabase branch, Settings database/keys/backup sections, `SyncWarning`.
  Tests: shared 72/72, client 6/6, server 76/76 (10 files); root `npm run build` and
  `npm run lint` pass with 0 errors. Live browser flow against a fresh app-managed local Postgres:
  unconfigured `/` redirected to `/setup` -> created local PG (defaults `waypoint`/`postgres`) ->
  saved API key and saw masked hint in Settings -> added course/topic/task via UI -> completed
  topic/task -> reload persisted from server -> added optional task + saved daily goal -> exported
  JSON (no keys) -> reset (server data cleared) -> imported backup (all restored and persisted) ->
  `/setup` while configured shows notice + Back to Settings -> YouTube error path through server
  proxy shown in Add Course -> copy/switch with unreachable Supabase shows friendly errors and
  keeps active DB local -> forced write failure shows SyncWarning; Reload from server restores
  server truth. Test artifacts (`.waypoint`) and dev servers cleaned up after verification.
- Phase 5: server owns YouTube + AI generation. New `server/src/services/ai-queue.ts` (single
  worker queue: per-topic status persistence `pending` -> `loading` -> `done`/`failed`, 3.5s
  pacing, selective retries for malformed output, rate-limit backoff, fatal key/credit stop that
  fails remaining queued topics, boot-time `resetLoadingTopics`). Routes: kept
  `POST /youtube/playlist`, `POST /ai/test`; added `POST /topics/:id/generate`,
  `POST /courses/:id/generate-pending`, `POST /courses/:id/retry-failed`,
  `GET /courses/:id/ai-status`; removed `POST /ai/generate`. Client cut over to the new routes
  with store-level polling while busy (`syncCourseTopics`, no write-back), removed
  `client/src/lib/ai.ts` and `client/src/lib/youtube.ts` (provider UI constants + `/ai/test`
  moved to `client/src/lib/aiProviders.ts`), Add Course no longer batches AI calls client-side.
  Tests: shared 72/72, client 6/6, server 92/92 (11 files; new `ai-queue.test.ts` covers queue
  order, persistence, manual must-know preservation, dedupe, selective retry, rate-limit backoff,
  non-fatal failure, fatal stop, routes, ai-status busy/idle, YouTube route key/validation, boot
  reset; `ai-service.test.ts` adds OpenAI + custom provider checks). `npm run build` passes;
  `npm run lint` 0 errors (pre-existing warnings only). Live browser flow (isolated temp config +
  local PG on 5434, stub YouTube/AI via fetch preload, ports 3101/5273): setup local PG with
  custom AI provider -> Add Course UI via stub playlist (3 videos) -> queue generated normal topic,
  auto-retried invalid-JSON topic, and left a non-fatal failed topic -> Course page "Retry failed
  (1)" succeeded -> second course via UI (fatal 401 key error) failed both queued topics ->
  "Retry failed (2)" succeeded -> manual "Hang Topic" stayed loading while server was killed mid-
  call -> restart logged `reset 1 interrupted AI topic(s) to pending`, UI reload showed the pending
  Generate button, and generation finished done. Only console errors were two expected 502s
  during the server restart. Repo `.waypoint/` (user's running local data) was not touched; temp
  test cluster stopped and test config isolated in temp.
- Phase 6: completed. `scripts/dev.mjs` spawns the API (`tsx watch`) and Vite together and shuts
  both down on exit; root `npm run dev` uses it (stdin is shared only when attached to a TTY so an
  inherited pipe cannot stall Vite). `server/src/static.ts` + `clientDist` in `createApp` serve
  `client/dist` with SPA fallback for non-`/api` routes; `npm start` runs the server with `tsx`.
  README rewritten for the full-stack app (requirements, local Postgres per-OS install commands,
  Supabase, keys, dev/build/prod, `HOST`/`PORT`/`WAYPOINT_CONFIG`/`WAYPOINT_PG_BIN`, no-login
  warning, export/import, `db:copy`). Removed empty `.env` and stale `client/public/_redirects`;
  added `*.tsbuildinfo` to `.gitignore`. New `server/test/static.test.ts`. Tests: shared 72/72,
  client 6/6, server 94/94 (12 files); `npm run build` passes; `npm run lint` 0 errors (warnings
  only). Production verification (`npm start`, temp config, port 3201): `/api/v1/health` 200,
  `/`, `/setup`, `/course/x`, `/dashboard` 200 SPA HTML, `/assets/index-*.js` 200, `/api/v1/nope`
  404 JSON. Dev verification (`node scripts/dev.mjs`, temp config, port 3205): API health 200,
  Vite served the app on the next free port (5174), and killing the script freed both ports.
  The user's running dev servers (3001/5173) and `.waypoint/` were left untouched; temp config
  removed.
