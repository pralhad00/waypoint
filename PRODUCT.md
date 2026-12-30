# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary: the project owner** — a self-directed student working through YouTube courses (e.g. long multi-hour programming playlists) against a hard deadline, often studying in a half-screen browser window alongside other work. Owner use is first priority; the app is being built so friends and other students can use it too with no setup beyond API keys.
- Secondary users share the same shape: a student who wants an honest daily hours number and a topic-level roadmap, not an adaptive planner.

## Product Purpose

Waypoint turns a YouTube playlist into a study roadmap and progress tracker. The user pastes a playlist, sets a deadline, and the app computes the hours per day required to finish — updating honestly as work is checked off, skipped, or added. Success means: the Daily number is always realistic and trustworthy, progress tracking is one-click cheap, and the app never blocks, gates, or shames the user. The core value is a realistic, honest study plan derived from deadline and remaining work — not a list of checkboxes.

## Positioning

A "derive, don't store" timing engine: every number (daily hours, progress %, days left) is recomputed from raw stored facts (video durations, the books one checkpoint `completedAt`, one constant multiplier) on every render. There is no rescheduling engine, no REPLanning feature, no streaks — checking a box simply changes the inputs and the daily number updates. Neighboring study trackers lock content, gamify, or cache stale plans; Waypoint cannot truthfully be copied on its stubborn simplicity: one formula, full user freedom, zero blocking.

## Operating Context

- Run entirely in the browser; used on desktop at ~480px up to large screens; the half-screen window (~half of ~1440+px width) is the primary viewport.
- All data lives in the browser: `waypoint:data:v1` (full AppData) and `waypoint:keys` (API keys) in localStorage.
- API keys are entered in Settings, never in `.env`, and never leave the browser. YouTube Data API v3 is called directly from the browser, as is OpenRouter (OpenAI-compatible).
- Internet access only for the two APIs (playlist fetch and AI topic enrichment); no account, no server.
- Backup is manual JSON export/import in Settings.

## Capabilities and Constraints

Confirmed capabilities (from waypoint-spec.md, implemented in src/):

- Add Course from a YouTube playlist URL (or bare playlist ID): fetches playlist info, all videos paginated, ISO-8601 durations; skips private/deleted videos and reports the count.
- Per-course timing: `requiredHoursPerDay = remainingMinutes / 60 / studyDaysLeft`, rounded to 1 decimal; statuses `complete` / `overdue` / `ok`; warn (never block) when the required number exceeds 6 h/day.
- Study time model: video minutes × studyMultiplier (default 1.5) + unfinished topic-task minutes (multiplier 1).
- Today page: header (date, current course, daily number, days left, warnings), daily-goal bar (display only, never feeds the plan), today's topic list with "Not today" skip (auto-resets next day) and expandable must-know lists, "Up next" 3 topics, optional separate to-do list.
- Current course = first course by order with remaining time > 0; the daily number is computed for it only; every course's checkboxes always work; no scheduled replanning logic.
- Course page: topic list in roadmap order, must-know lists (add/edit/delete, "needs review" flag), per-topic tasks with estimated minutes (default 30), manual topic add (title + minutes), delete with confirmation, AI status with Retry / manual Generate.
- Dashboard: overall progress, course cards with status badges (Current / Up next / Complete / Overdue), timeline bars with a vertical "expected today" marker.
- Settings: daily goal, overall deadline, per-course name/deadline/start dates and manual reorder (move up/down), masked API keys with show/hide/clear, export/import versioned JSON backup; deadline sanity checks are warnings only.
- AI enrichment (OpenRouter): per-video readable title + 3–6 must-know items, batched, current course first, defensive parsing, fully usable while pending or failed; must-know flags and optional tasks NEVER affect timing.

Technical constraints:

- All dates are local-date strings `"YYYY-MM-DD"` (never UTC timestamps); recompute "today" on focus and at midnight rollover.
- No backend, no database, no accounts; Vite + React 19 + TypeScript + Tailwind CSS v4 + React Router 7 + Zustand (persist); Vitest for pure-logic tests in src/lib/plan.ts.
- Pure logic is isolated in `src/lib/` (no React, no localStorage in plan.ts); worked examples in spec §4.10 are unit-tested.
- localStorage unavailable/full → visible warning + offer export; corrupt data → start empty, never crash.
- Keys live under `waypoint:keys` in localStorage and are masked in the UI, and are never exported/imported.

Deliberately undecided / explicitly out of scope (do not add without the owner asking): rescheduling/replanning engine, accounts/auth/sync, captions/transcripts, notifications, streaks/gamification/calendar views.

## Brand Commitments

- **Name "Waypoint" is confirmed binding** (user-confirmed 2026-10-29). A favicon.svg (public/) exists alongside the name.
- The incumbent visual world is **explicitly not binding**: the current Zarss-inspired dark theme (DESIGN.MD, token set in src/index.css, WebGL shader background) may be preserved, extended, or replaced by later visual work — the name is the only confirmed identity commitment.
- Voice: plain, factual, non-judgmental UI copy (warn, never scold or block).

## Evidence on Hand

- `waypoint-spec.md` — complete authoritative product/technical spec (data model, formulas + worked examples, screen behaviors, edge cases).
- `src/lib/plan.test.ts`, `dates.test.ts`, `storage.test.ts` — unit tests pinning the timing formulas.
- `route`-complete implementation across src/pages (Today, Dashboard, Course, Settings, AddCourse) with store and lib logic.
- No marketing copy, testimonials, screenshots, or external case material — future work must fabricate none.

## Product Principles

1. **The user is in charge.** Show where they are; never block, gate, or lock. Unchecked topics keep their time; overdue is information, not an error state.
2. **One formula, no replanning engine.** Every mutation just changes the remaining-time or remaining-days inputs; the daily number is recomputed. Adding a scheduler feature is out of scope by design.
3. **Derive, don't store.** Never persist computed values (daily hours, progress, days left); compute every render.
4. **Simplicity over features.** A feature that adds complexity the owner didn't ask for is left out and mentioned, not snuck in.
5. **Honesty over encouragement.** The numbers reflect reality, including bad news (behind schedule, unrealistic deadline) — plainly labeled, never dressed up.

## Accessibility & Inclusion

- Baseline demanded by the spec: real `<label>`s, visible focus, keyboard- and touch-friendly controls, responsive from ~480px with single-column stacking and no horizontal scroll.
- **User-confirmed addition (2026-10-29): target WCAG 2.1 AA for color contrast** — every token pairing (text on surfaced backgrounds, accent-on-dark badge text, marker/fill iconography) must verify at AA (4.5:1 normal text / 3:1 large text and UI states) rather than passing by STYle alone.
