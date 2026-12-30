# Waypoint

A self-hosted study roadmap and progress tracker. Paste a YouTube playlist, set a deadline, and
Waypoint turns it into a roadmap of topics with a calculated daily study schedule.

It is a single-user app: the Express server owns the database, API keys and AI generation queue;
the browser talks only to that server.

## Requirements

- Node.js 22+ and npm
- One database, either:
  - **Local Postgres** managed by Waypoint. You need PostgreSQL binaries (`initdb`, `pg_ctl`,
    `psql`) on the machine; the app never installs them for you. Install with:
    - Windows: `winget install -e --id PostgreSQL.PostgreSQL.17`
    - macOS: `brew install postgresql@17`
    - Linux (Debian/Ubuntu): `sudo apt install postgresql`
  - **Supabase**: a project URL and `service_role` API key. To let the server run migrations,
    also provide the project's Postgres connection string.
- API keys (entered in the setup wizard, stored on the server only):
  - **YouTube Data API v3** key: create a project in [Google Cloud Console](https://console.cloud.google.com/apis/credentials), enable "YouTube Data API v3", and create an API key.
  - **AI provider** key/model: OpenRouter, OpenAI, Anthropic, Groq, or a local Ollama/LM Studio/custom OpenAI-compatible server.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the development servers (API on port 3001 + Vite on port 5173):
   ```bash
   npm run dev
   ```
3. Open <http://localhost:5173>. The first visit redirects to `/setup`:
   - Choose and configure the database. Local Postgres asks for a cluster name (default
     `waypoint`) and superuser password (default `postgres`); its data lives in
     `.waypoint/pg/<name>` and the cluster starts with the server and stops when the server
     shuts down gracefully. Existing clusters are reused.
   - Enter your API keys.
4. Add a course from **Add Course**. Videos are fetched server-side through YouTube, and the
   server's background queue generates AI titles and must-know lists one topic at a time.

Server configuration (database details and keys) is saved to `.waypoint/config.json`, which is
gitignored and never sent to the browser. Keys are masked in API responses and in the UI.

## Commands

```bash
npm run dev       # Start API + Vite together (scripts/dev.mjs)
npm run build     # Build shared, client and server workspaces
npm start         # Start the production server (serves API + built client)
npm test          # Run shared, client and server tests (Vitest)
npm run lint      # Run Oxlint
npm run db:copy   # Copy all data between the two configured databases
```

## Production

```bash
npm run build
npm start
```

The production server serves `client/dist` with an SPA fallback for non-`/api` routes, so deep
links such as `/course/<id>` and `/setup` work. Open <http://127.0.0.1:3001> by default.

Environment variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Interface the production/dev API listens on |
| `PORT` | `3001` | API port (Vite proxies `/api` here in dev) |
| `WAYPOINT_CONFIG` | `.waypoint/config.json` | Path to the server config file and local Postgres directory parent |
| `WAYPOINT_PG_BIN` | auto-detected | Extra directory to search first for PostgreSQL binaries |

### Deployment notes

- **There is no login.** Anyone who can reach the server has full access to your data and can
  change API keys. Bind to `127.0.0.1` (the default), or put it behind a private network or a
  reverse proxy with authentication.
- The browser never talks to Supabase directly; all database access and API keys stay on the
  server.
- On shutdown the server stops only the local Postgres cluster it started itself. A cluster
  started manually (for example by `pg_ctl`) is left running.
- In-flight AI generation is persisted per topic. If the server stops mid-generation,
  interrupted topics are reset to `pending` on the next start and can be regenerated from the
  course page.

## Data, copy and backup

- **Export/Import**: the Settings page can export the whole dataset as JSON (no keys) and import
  it back.
- **Switch/copy databases**: Settings lets you configure both local Postgres and Supabase,
  copy the dataset from one to the other, and choose the active database.
- **CLI copy**:
  ```bash
  npm run db:copy
  npm run db:copy -- --from local --to supabase
  npm run db:copy -- --from supabase --to local
  ```
  Copying replaces the target database's contents with the source's (courses, topics,
  optional tasks).

## Features

- **Add Course**: paste a YouTube playlist link, set a deadline, and Waypoint creates the
  roadmap; AI titles/must-knows arrive progressively in the background.
- **Today**: today's study topics, optional tasks and daily goal progress.
- **Course**: full topic list with AI titles, must-know concepts, tasks, manual editing, and
  per-topic/bulk generation with retry for failed topics.
- **Dashboard**: overall progress, course cards and timeline bars comparing actual vs expected
  progress.
- **Settings**: daily goal, study multiplier, API keys, database management,
  export/import.

## Project Structure

```
client/            React + Vite frontend (Tailwind, React Router, Zustand)
server/            Express + TypeScript API
  src/
    routes/        REST endpoints (/api/v1/...)
    db/            pg + Supabase adapters, DatabaseManager, local Postgres lifecycle
    services/      YouTube, AI client, AI generation queue
    config.ts      .waypoint/config.json + keys
  migrations/      Raw SQL migrations for Postgres/Supabase
  test/            Vitest tests (fake Supabase + real local Postgres)
shared/            Pure logic shared by client and server (plan, dates, types, youtube)
scripts/           dev.mjs, db-copy.ts
.waypoint/         Created at runtime: config.json and app-managed Postgres data (gitignored)
```

## License

MIT
