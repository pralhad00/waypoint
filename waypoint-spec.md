# Waypoint: Product and Technical Spec

> Written for Claude Code. Read this whole file before writing code. Where something is marked **Assumption**, build it as described and list it in your final summary so the owner can confirm or change it.

---

## 1. What Waypoint is

Waypoint is a study roadmap and progress tracker. The user pastes a YouTube playlist (a course), sets a deadline, and the app turns the playlist into a roadmap of topics. The app then works out how many hours per day the user needs to study to finish by the deadline, and tracks progress with checkboxes.

The core value is **a realistic, honest study plan based on the deadline and the remaining work**, not just a list of checkboxes.

### Guiding principles (follow these everywhere)

1. **The user is in charge.** The app only shows where the user is. It never blocks, forces or locks anything. No "you must stop", no "course locked", no "done for today" gate.
2. **One formula, no replanning engine.** Falling behind, getting ahead, checking a video, deleting a topic: everything just changes the remaining study time or the remaining study days, and the daily number is recomputed from those. There is no separate rescheduling feature.
3. **Derive, don't store.** Never store computed values (daily hours, progress %, days left). Compute them from the stored data every render.
4. **Keep it simple.** If a feature adds complexity the owner did not ask for, leave it out and mention it in the summary.

---

## 2. Tech stack

- **Vite + React + TypeScript** (no backend, no database).
- **Tailwind CSS** for layout. Visual design is decided later, so use clean, neutral styling and keep colors, spacing and fonts in one central place (Tailwind theme or CSS variables) so a restyle is easy.
- **React Router** for routes.
- **State:** one store (Zustand with `persist`, or React context plus `useReducer`) that holds the whole `AppData` object and saves it to `localStorage`. Pick one and keep it simple.
- **Vitest** for unit tests of the pure logic in `src/lib/plan.ts`.
- **APIs called straight from the browser:** YouTube Data API v3 and OpenRouter (OpenAI-compatible). Keys are stored in the browser's localStorage under `waypoint:keys` (see section 3), not in `.env`.
- Ask before adding any other dependency.

### Suggested structure

```
src/
  lib/
    plan.ts          // pure timing logic (no React, no localStorage)
    dates.ts         // local-date helpers
    youtube.ts       // playlist fetching + duration parsing
    ai.ts            // AI client + prompt + response validation
    storage.ts       // load/save/export/import/migrate for AppData
    keys.ts          // load/save API keys from localStorage (waypoint:keys)
    types.ts
  store/             // app store
  pages/             // Today, Dashboard, Course, Settings, AddCourse
  components/
```

---

## 3. Data model

All dates are **local-date strings** `"YYYY-MM-DD"` (never UTC timestamps for deadlines) to avoid timezone bugs. Timestamps like `completedAt` are ISO strings.

```ts
type ISODate = string; // "YYYY-MM-DD", local date

interface AppData {
  version: 1;
  settings: Settings;
  courses: Course[];          // order = array order, `order` field kept in sync
  optionalTasks: OptionalTask[];
}

interface Settings {
  dailyGoalHours: number;         // constant goal, e.g. 3. Tracker only.
  overallDeadline: ISODate | null;
  studyMultiplier: number;        // default 1.5
}

interface Course {
  id: string;                     // crypto.randomUUID()
  name: string;                   // user can edit; defaults to playlist title
  playlistId: string | null;
  playlistUrl: string | null;
  order: number;                  // study order, 0 = first
  startDate: ISODate;             // default: today
  deadline: ISODate;
  topics: Topic[];                // in roadmap (playlist) order
}

interface Topic {
  id: string;
  videoId: string | null;         // null for manually added topics
  originalTitle: string;          // exact YouTube title, always kept
  title: string;                  // AI-cleaned title, falls back to originalTitle
  description: string;            // truncated to ~1000 chars
  durationSeconds: number;        // video length. Manual topics: user enters minutes
  completedAt: string | null;     // ISO timestamp, null = not done
  notTodayDate: ISODate | null;   // set when user clicks "Not today"
  mustKnow: MustKnowItem[];
  ai: { status: "pending" | "loading" | "done" | "failed"; error?: string };
  tasks: TopicTask[];
}

interface MustKnowItem {
  id: string;
  text: string;
  needsReview: boolean;           // "I don't know this properly" flag. Never affects timing.
}

interface TopicTask {
  id: string;
  text: string;
  estimatedMinutes: number;       // required, default 30
  completedAt: string | null;
}

interface OptionalTask {
  id: string;
  text: string;
  estimatedMinutes?: number;      // optional, display only
  done: boolean;
}

```

**API Keys (stored separately from AppData):**
```ts
interface ApiKeys {
  youtubeApiKey: string;
  openRouterApiKey: string;
  aiModel: string;                // e.g. "openai/gpt-4o-mini"
}
```

Storage:
- The whole `AppData` is saved as one JSON string under the key `waypoint:data:v1`.
- API keys are saved as one JSON string under the key `waypoint:keys` (never included in AppData export/import).
- Wrap reads and writes in try/catch. If storage is empty or corrupt, start with an empty app and do not crash.

---

## 4. Core logic (`src/lib/plan.ts`, pure functions, fully unit tested)

### 4.1 Study time

- `topicStudyMinutes(topic) = (durationSeconds / 60) * settings.studyMultiplier`
  A 60-minute video counts as 90 study minutes (multiplier 1.5).
- A topic task counts as its `estimatedMinutes` (no multiplier).

### 4.2 Remaining study time for a course

```
remainingMinutes(course) =
    sum of topicStudyMinutes for topics where completedAt == null
  + sum of estimatedMinutes for topic tasks where completedAt == null
```

Deleting a topic or task removes it from the totals. Adding one adds it. Optional tasks and "needs review" flags are **never** part of this.

### 4.3 Study days left

```
studyDaysLeft(course, today) = number of dates d where
    max(today, course.startDate) <= d <= course.deadline
```

- Today counts as a study day.
- If the deadline is today, `studyDaysLeft = 1`.

### 4.4 Required hours per day

```
if remainingMinutes == 0                 -> status "complete"
else if studyDaysLeft == 0               -> status "overdue" (show no daily number)
else requiredHoursPerDay = remainingMinutes / 60 / studyDaysLeft
```

- Show hours rounded to 1 decimal.
- **Unrealistic warning:** if `requiredHoursPerDay > 6` (constant `WARN_HOURS_PER_DAY = 6`), show a plain warning that finishing by the deadline may be difficult. Warning only, never blocking.
- **Overdue** is information only: show "Overdue" and keep everything usable.

### 4.5 Current course

The current course is the **first course (by `order`) whose remaining time is greater than 0**. The daily number on Today is calculated for the current course only. Other courses show their own deadline and progress but no daily number is required for them.

The user is **never** restricted to the current course: every checkbox in every course always works. When the current course reaches 0 remaining, the next course automatically becomes current.

### 4.6 Progress percent

```
progress(course) = completedMinutes / totalMinutes
```
where completed and total both include topics and topic tasks (same minutes as above). Overall progress is the same formula across all courses. If total is 0, show 0%.

### 4.7 Today's topic list

Goal: show roughly enough topics to cover today's required hours, in roadmap order. It is a guide, not a limit.

```
requiredToday = requiredHoursPerDay * 60  (minutes), for the current course
list = []; sum = 0
for each incomplete topic of the current course, in roadmap order:
    if topic.notTodayDate == today: mark as "skipped" (shown grayed, in place), do NOT count it, continue
    add to list; sum += topicStudyMinutes(topic)
    if sum >= requiredToday: stop        // the topic that crosses the line is included (no splitting videos)
always include at least one topic if any incomplete non-skipped topic exists
```

- "Up next" = the next 3 incomplete, non-skipped topics after today's list.
- Show a line such as "Today's topics: 2.2h of 2.1h needed".
- `notTodayDate` only matters when it equals today's date, so "Not today" resets automatically tomorrow.

### 4.8 Daily goal tracker (separate from the plan)

- `studiedTodayMinutes` = sum of study minutes of topics (and estimated minutes of topic tasks) whose `completedAt` is today (local date).
- Shown as a bar: "1.5h of 3h goal". It is **display only** and never changes any plan calculation or deadline.
- Unchecking a topic clears `completedAt`, so it stops counting.

### 4.9 Timeline marker (used on the Dashboard)

For a course with `startDate`, `deadline`:

```
totalStudyDays   = calendar days from startDate to deadline inclusive
elapsedStudyDays = calendar days from startDate up to and including yesterday
expectedProgress = elapsedStudyDays / totalStudyDays   (clamped 0..1; 1 if deadline passed)
actualProgress   = progress(course)
```

Overall timeline uses earliest course start to `settings.overallDeadline`, and overall progress.

### 4.10 Worked examples (turn these into unit tests)

1. 50h of video, multiplier 1.5, 25 study days left: remaining 75h, required **3.0 h/day**.
2. Same course, 3 days pass with no study (22 study days left): required **3.4 h/day** (75 / 22 = 3.41).
3. Topics total 24h video, one 2h topic done, 17 study days: remaining 22h x 1.5 = 33h, required **1.9 h/day**.
4. Deadline yesterday with remaining work: status `overdue`, no daily number.
5. All topics and tasks done: status `complete`.
6. A topic task of 30 minutes added to an unfinished topic raises remaining time by 30 minutes.

---

## 5. Screens

Top navigation bar with: **Today, Dashboard, Settings** (plus an "Add course" button). Use a top bar, not a left sidebar, because the owner often uses the app in a half-screen window. The layout must work from about 480px wide up to large desktop, with cards stacking to one column when narrow and no horizontal scrolling.

**First launch:** if there are no courses, open directly on the Add Course form. If all courses are complete, Today shows an "All courses complete" state.

### 5.1 Today

Top to bottom:

1. **Header:** today's date, current course name, required hours per day and study days left (or the overdue / unrealistic warning).
2. **Daily goal bar:** "X h of Y h goal" (section 4.8).
3. **Today's study**: the list from 4.7. Each row has:
   - a **checkbox** (mark done),
   - the topic title and video time,
   - an expandable **must-know list**: read-only short keyword reminders (2–3 words each), with a "study later" dot per item — **no checkbox, no paragraphs** (user decision 2026-10-29, see §9.2),
   - a **Not today** button. A skipped topic appears grayed out in place with a **Start** button that clears `notTodayDate`.
   - Clicking the title opens that topic on the Course page.
4. **Up next:** the next 3 topics.
5. **Optional tasks:** a simple separate to-do list (add, check, delete, optional minutes). Lower priority, display only, uses the overall deadline for context, and affects no calculation.

### 5.2 Dashboard

- **Overall:** progress bar, plus "N days left" and the overall deadline date (from settings; if unset, show a prompt to set it).
- **Course cards**, one per course, in study order: name, completion %, deadline, days left, and a status badge (Current / Up next / Complete / Overdue). Clicking a card opens the Course page.
- **Timeline bars** (one per course and one overall): a single horizontal bar spanning start to deadline.
  - The whole bar is shown faded.
  - A solid colored fill from the left shows **actual progress** (section 4.9).
  - A **vertical marker** shows **where you should be today** (expected progress).
  - Fill past the marker = ahead, fill short of it = behind. Add a tiny text label, no judgmental wording.

### 5.3 Course page (`/course/:id`)

Reachable by clicking a course card (Dashboard) or a topic title (Today).

- **Header:** course name, progress bar, deadline, remaining study time, daily number if it is the current course.
- **Topic list** in roadmap order, each with:
  - checkbox, title (AI-cleaned; show `originalTitle` on expand), video duration, link to the YouTube video;
  - expandable **must-know list**: read-only items (AI output, short keyword phrases, no sentences) with a "study later" dot per item — the user cannot add/edit/delete items (user decision 2026-10-29, see §9.2);
  - AI status: `pending` / `loading` / `failed` with a **Retry** button (and a manual "Generate" button for manually added topics);
  - **Tasks** on the topic: add, edit, check, delete, each with estimated minutes (default 30). These count toward timing.
  - delete topic (with confirmation).
- **Add topic** manually: title, duration in minutes.
- **Study later view:** a filter or section listing every must-know item marked "study later" in this course (renamed from "needs review"; same stored `needsReview` flag — user decision 2026-10-29).
- **Delete course** (with confirmation). If it was the current course, the next one takes over.

### 5.4 Settings

- Daily goal hours.
- Overall deadline.
- Per-course: name, deadline, start date, and move up / move down to change study order.
- **API keys** (new section):
  - YouTube API key (masked, show/hide toggle, clear button)
  - OpenRouter API key (masked, show/hide toggle, clear button)
  - AI model name (text input, e.g. "openai/gpt-4o-mini")
  - Keys are saved to `waypoint:keys` in localStorage, never included in JSON export.
  - If any key is missing, show a notice linking to this section.
- **Export JSON** and **Import JSON** (section 8).
- Deadline sanity checks are **warnings only**: a course deadline earlier than the previous course's, or later than the overall deadline, shows a notice but is still allowed.

### 5.5 Add Course form

Fields: **playlist link**, **course name** (prefilled from playlist title), **deadline** (date input), **start date** (default today, editable).

Flow on **Generate**:
1. Extract the playlist ID from the `list=` parameter (also accept a bare playlist ID).
2. Fetch playlist info and all videos (section 9.1). Show progress text: "Reading playlist...", then "Building your plan...".
3. Create the course with all topics (`ai.status = "pending"`), save, navigate to the Today page.
4. Start AI generation in the background (section 9.2).

Errors to show in plain language: invalid link, playlist private / not found / empty, deadline in the past, network or quota error from YouTube. **If YouTube API key is missing, show a plain message: "Add your YouTube API key in Settings to fetch playlists" with a link to Settings.** Warn (do not duplicate silently) if a course with the same `playlistId` already exists and let the user choose to continue anyway.

No review screen. Unwanted videos are deleted later on the Course page. Video titles are not editable on this form.

Optional small touch: after the link is read, show a line under the deadline such as "42 videos, 36.5h study time, about 2.1h/day", so a bad deadline is noticed early.

---

## 7. Responsive and layout rules

- Works at about 480px and up. Desktop-friendly, but the primary use case is a half-screen window.
- Top navigation, single-column stacking on narrow widths, no horizontal scroll.
- Touch- and keyboard-friendly checkboxes and buttons. Real `<label>`s, visible focus.
- Centralize colors, spacing and typography so the later visual redesign only touches the theme.

---

## 8. JSON export and import

- **Export:** a button in Settings downloads `waypoint-backup-YYYY-MM-DD.json` containing the full `AppData` (including must-know lists and flags). **Never include API keys** (they are stored separately under `waypoint:keys`).
- **Import:** a file picker in Settings. Steps: read the file, validate the shape (a schema library like zod is fine, or manual checks), check `version`, run migrations if the version is older, show a confirmation ("This replaces your current data: N courses. Continue?"), then replace the stored data and the app reconfigures itself from it.
- Invalid or unreadable file: show an error and leave current data untouched.
- Keep a `version` number from day one so later changes can migrate old backups.

---

## 9. APIs

### 9.1 YouTube Data API v3 (called from the browser)

- `playlists.list` (`part=snippet`, `id=PLAYLIST_ID`) for the playlist title.
- `playlistItems.list` (`part=snippet,contentDetails`, `maxResults=50`, follow `nextPageToken` until finished) for `videoId`, `title`, `description`, `position`.
- `videos.list` (`part=contentDetails`, up to 50 comma-separated ids per call) for the ISO 8601 `duration`.
- Parse durations like `PT1H2M3S` (hours, minutes and seconds optional; also tolerate a day part) into seconds.
- **Skip** videos whose title is "Private video" or "Deleted video", or that are missing from `videos.list`. Tell the user how many were skipped.
- Truncate stored descriptions to about 1000 characters.
- Handle quota exceeded, invalid key and network errors with clear messages.
- **Read the YouTube API key from `waypoint:keys` in localStorage.** If missing, the Add Course form shows a message linking to Settings.

### 9.2 AI step (sub-topics / must-know)

Purpose: for each video, return a **readable title** and a short **must-know list**. There are no captions or transcripts. Input is only the course name, the video title and the (truncated) description, so the AI relies on those plus its own knowledge of the topic.

- **Provider:** OpenRouter (https://openrouter.ai/api/v1/chat/completions), OpenAI-compatible format.
- Put the AI call behind a single function in `src/lib/ai.ts` so the provider can be swapped.
- **Read the OpenRouter API key and model name from `waypoint:keys` in localStorage.** If missing, AI generation shows a message linking to Settings.
- **One topic per request (user decision 2026-10-29):** send each topic as its own tiny JSON-in/JSON-out request, strictly sequential (never parallel), for the current course's next topics first. Small free LLMs reliably break when many topics must come back as one JSON array. Rate-limit errors back off once; fatal errors (bad key, no credits) stop the queue early; any other per-topic failure is marked `failed` and the queue continues.
- **Free-tier pacing (2026-10-29):** OpenRouter caps `:free` models at 20 requests/minute and 50 requests/day (failed attempts count), so the sequential queue paces at ~3.5s between requests. Implication: playlists longer than ~50 topics cannot fully generate in one day on a free key — retried later via per-topic Retry / "Retry failed (N)".
- **Diagnostics (2026-10-29):** an unusable response stores the real cause in the topic's error — `finish_reason` (`length` means reasoning tokens exhausted the budget; the Settings model must be a NON-reasoning model, e.g. the default `google/gemma-4-31b-it:free`), plus a short raw-content snippet for unparseable JSON. Temporary `console.info('[AI] raw…')` debug line remains until generation is confirmed stable.
- **Prompt (adapt as needed):**

  > You help a student plan their study. Course: "{courseName}". For each video below, return a short readable title and a "must-know" list: short keyword phrases, each just 2 or 3 words naming the key ideas of that video. No sentences, no explanation. Include any number of items the video actually needs, between 2 and 6. Use only the title, description and your general knowledge of the subject. Do not invent claims about what the video says. Respond with JSON only, no markdown, in this shape: `[{"videoId": "...", "title": "...", "mustKnow": ["...", "..."]}]`

- Parse the response defensively (strip code fences, `JSON.parse` in try/catch, check every `videoId` came back). On failure, mark those topics `ai.status = "failed"`, keep `originalTitle` as the title, and show a Retry button. The app must be fully usable while AI is pending or failed.
- Save results into the topic immediately (so nothing is generated twice) and persist.
- **No** "covered in the video" vs "not in the video" labels. Just the plain must-know list. Items are **short keyword reminders (2–3 words, never sentences or paragraphs)** — any number the topic needs, clamped to ≤6 items and ≤40 characters on parse.
- **Generation trigger (user decision 2026-10-29):** must-know lists are generated when the user clicks **Generate Roadmap** on Add Course (the pipeline runs in the background exactly once from that click). No separate AI trigger exists anywhere else; per-topic Refresh/Retry exists only to recover failed topics.
- **Must-know lists are read-only** (user decision 2026-10-29): the user cannot add, edit or delete items. The only interaction per item is the **"study later" dot** (same stored `needsReview` flag, renamed in the UI) — a small hollow dot that fills gold when toggled; flagged items surface in the course's Study later view and as a small indicator next to the topic. It is explicitly *not* a checkbox.

---

## 10. Local storage keys

- `waypoint:data:v1` — full `AppData` JSON (courses, settings, optional tasks). Used for export/import.
- `waypoint:keys` — API keys JSON (`{ youtubeApiKey, openRouterApiKey, aiModel }`). **Never exported or imported.**
- No `.env` file needed. No `VITE_` variables. All keys are entered in the Settings page and stored in the browser.

---

## 11. Edge cases checklist

- Course with zero valid videos: block creation with a clear message.
- Very large playlists (100+ videos): paginate, and keep the UI responsive during AI generation.
- Dates: always compare local-date strings. Recompute "today" when the tab regains focus and at midnight rollover.
- Unchecking a topic restores its time to the remaining total.
- Deleting the last remaining topic of a course leaves progress at 0% (no divide-by-zero).
- Deadline today with work left: `studyDaysLeft = 1`, so the full remaining amount shows as today's need (warn if above 6h).
- Start date in the future: study days count from the start date.
- `localStorage` unavailable or full: show a visible warning that data will not be saved, and offer export.
- Importing a backup replaces everything after confirmation.
- Missing YouTube API key: Add Course form shows message linking to Settings.
- Missing OpenRouter API key or model: AI generation shows message linking to Settings.

---

## 12. Suggested build order

1. Scaffold Vite + React + TS + Tailwind + Router. Add `types.ts`, `dates.ts`, `storage.ts`, `keys.ts`, store, `.gitignore`.
2. Implement `plan.ts` and unit tests (all examples in 4.10). Do this before any UI.
3. `youtube.ts` (reading key from `waypoint:keys`) and the Add Course form with a real playlist.
4. Course page (topics, checkboxes, tasks, add and delete topic).
5. Today page (list logic, Not today / Start, optional tasks, daily goal bar).
6. Dashboard (cards, overall progress, timeline bars with marker).
7. Settings (goal, deadlines, order, **API keys section**) and JSON export / import.
8. AI generation (`ai.ts` using OpenRouter), background queue, statuses, retry, manual edit.
9. Responsive pass at 480px, 768px and desktop, and the edge cases in section 11.
10. README with setup steps (keys entered in Settings, running locally).

---

## 13. Out of scope for now

- Visual design and branding (a separate step later).
- Accounts, login, a database and syncing between devices (the JSON backup is the workaround).
- Captions or transcripts.
- Notifications and reminders.
- Streaks, gamification, calendar views.
- A rescheduling or "replan" feature (deliberately excluded).

---

## 14. Assumptions to confirm

Build these as written and list them in your final summary:

1. **Skipped topics and Today's list:** a topic marked "Not today" does not count toward today's hours, so the next topic is pulled in to fill the day.
2. **Timing includes topic tasks:** a topic's incomplete tasks add to remaining time, and a course is complete only when all topics and tasks are done.
3. **Warning threshold:** 6 hours per day is the "may be difficult" limit.
4. **Timeline start:** each course's timeline starts at its own `startDate`.
5. **Deadline order checks** are warnings, never blockers.
6. **API keys in localStorage:** keys are stored in `waypoint:keys` (masked in UI, never exported). If the user clears browser data, they re-enter keys in Settings.
7. **OpenRouter as AI provider:** uses OpenAI-compatible `/chat/completions` endpoint.