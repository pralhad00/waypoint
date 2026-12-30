# Waypoint Design System — design.md

**Authority:** This file is the UI source of truth (per CLAUDE.md working rules).
Product truth lives in `PRODUCT.md`; behavioral behavior in `waypoint-spec.md`.
The original "Zarss" dashboard reference is a historical source of inspiration
only — per `PRODUCT.md`, the current visual world is **not binding** and is open
to redesign.

---

## 1. Current state (honest assessment)

- **The app is dark-first**, a single-column tool: fixed top navbar, one
  `max-w-[960px]` content column, rounded card modules.
- **Live WebGL background:** `src/components/ui/light-shader.tsx` renders a
  full-viewport, fixed-position mesh-drift shader (`#101010` ↔ `#3A3A3A`),
  film grain, and a cursor-following spotlight behind all content
  (`App.tsx` renders it `fixed inset-0 -z-10`).
- **Raw-CSS styling only (P0 fixed):** until 2026-10-29, all design tokens in
  `tailwind.config.js` were **never loaded** under Tailwind v4 (missing
  `@config`). Pages were styled only by the hand-written rules in
  `src/index.css` (checkboxes, inputs, buttons, scrollbars, focus ring).
  All custom utility classes (`bg-surface-card-base`, `text-heading-1`, …)
  were silently no-ops. The token layer is now declared in `@theme` inside
  `index.css` and utilities generate for real. `App.css` is dead Vite
  scaffold and unused.
- **Spacing scale deliberately untouched:** the legacy config overrode
  Tailwind's default spacing (`p-4 → 4px`, `p-8 → 8px`), contradicting the
  card padding actually used by pages. The default scale (4 → 16px, 8 → 32px)
  is authoritative; tokens were ported without any `--spacing-*` overrides.

---

## 2. Color tokens (active)

| Token | Hex | Role |
|---|---|---|
| `--color-surface-canvas` | `#121316` | Global canvas / body background |
| `--color-surface-card-base` | `#1c1d22` | Cards, navbar |
| `--color-surface-card-hover` | `#25272e` | Interactive hover panels |
| `--color-surface-card-high` | `#2f313a` | Inputs, dropdowns, progress tracks |
| `--color-border-subtle` | `rgba(255 255 255 / 6%)` | Hairline dividers, card borders |
| `--color-accent-primary-green` | `#34d399` | Primary accent, progress fill, focus |
| `--color-accent-neon-mint` | `#4ade80` | Active data highlight |
| `--color-accent-gold-yellow` | `#facc15` | Warnings, attention |
| `--color-accent-muted-cyan` | `#2dd4bf` | Info, secondary data |
| `--color-accent-soft-coral` | `#fb7185` | Danger, overdue |
| `--color-text-primary` | `#ffffff` | Headings, values |
| `--color-text-secondary` | `#9ca3af` | Labels, metadata |
| `--color-text-muted` | `#6b7280` | Tertiary captions |

Semantic aliases (`--color-bg`, `--color-surface`, `--color-accent`, …) mirror
the tokens in `:root` and are consumed by raw CSS rules only.

**Shader palette (fixed canvas):** colors `#101010`, `#3A3A3A`; grain `0.158`;
soft blur `0.0156`; drift `0.028`; cursor spotlight mode 4 (glow), radius `0.351`.
Modify in `UNIFORMS` inside `light-shader.tsx`.

---

## 3. Typography (active)

Base body: 14px, `Inter` → `Plus Jakarta Sans` → `Outfit` stack. Type scale
generates utilities `text-display-1 … text-badge`:

| Utility | Size | Weight | Line height | Tracking |
|---|---|---|---|---|
| `text-display-1` | 32px | 700 | 1.2 | `-0.02em` |
| `text-heading-1` | 24px | 600 | 1.3 | — |
| `text-heading-2` | 18px | 600 | 1.3 | — |
| `text-subheading` | 14px | 500 | 1.5 | — |
| `text-body` | 14px | 400 | 1.5 | — |
| `text-small` | 12px | 400 | 1.5 | — |
| `text-badge` | 11px | 600 | 1.5 | — |

Use `tabular-nums` (built-in) for all changing numbers.

---

## 4. Radius, elevation, motion

| Utility | Value |
|---|---|
| `rounded-card` | 16px |
| `rounded-card-lg` | 24px (page cards) |
| `rounded-input` | 12px (inputs) |
| `rounded-btn` / `rounded-pill` | 9999px (buttons, pills, tracks) |

Shadows (ambient, not drop): `shadow-card` `0 4px 20px -2px rgb(0 0 0 / 50%)`,
`shadow-card-hover`; focus ring tokens `shadow-focus`.

**Motion rules:** transitions limited to color/background/border/opacity,
`120ms ease-out`; progress fills animate width `120ms`; reduced-motion users
get instant transitions. No layout-animating motion today.

---

## 5. Layout

- **Chrome:** fixed top navbar (`h-16` mobile / `h-20` desktop, `z-50`,
  solid `bg-surface-card-base`, bottom hairline). Brand "Waypoint" + map-pin
  glyph in a green tile; nav pills; avatar placeholder right.
- **Content:** `max-w-[960px] mx-auto`, page scaffold
  `pt-20 px-4 sm:px-6 pb-12` (clears the fixed nav; mobile-first).
- **Surfaces:** cards `bg-surface-card-base rounded-[24px]`, padding `p-6`–`p-10`;
  inner rows `rounded-[16px] p-4`.
- **Status pills:** `rounded-full`, `bg-{accent}/15` tint + accent text,
  `text-badge`.

---

## 6. Component inventory

| Component | Notes |
|---|---|
| `NavBar` (components/NavBar.tsx) | fixed top, pill nav links, active `bg-accent-primary-green/15 text-accent-primary-green` |
| `Button` | pill radius, primary = green; sizes via prop |
| `Input` / raw CSS inputs | 12px radius, `surface-card-high` fill, focus ring green (3px 15% glow) |
| `Checkbox` (raw CSS) | 20px circular pills, checked = green + dark check mark |
| `ProgressBar` | 4px pill track; variants default/success/warning/danger; label + `%` below |
| `TimelineBar` | 6px track; green actual fill; 2px white **expected-progress marker** overhangs the track ±4px; start/end labels |
| `EmptyState` | centered message inside card, optional action button |
| `ConfirmDialog` | destructive pattern on `surface-card-base` panel |
| `Notice` | inline feedback strip |
| `ShaderBackground` (ui/) | fixed full-app WebGL canvas, `-z-10` |

---

## 7. Data visualization language

- Progress over charts: **no bar-chart/donut metaphor** — forward-march bars.
- Allowed data colors: green family for positive, gold for attention, coral for
  negative. Chart text is always `text-primary`/`text-secondary` on track
  `surface-card-high`.
- The timeline marker (planned vs actual) is the signature Waypoint element;
  keep it legible against any future background.

---

## 8. Accessibility baseline (binding)

From `PRODUCT.md`: **WCAG 2.1 AA contrast for every token pairing.**
- `:focus-visible` on `*`: 2px solid green outline, 2px offset (never removed).
- All dates/numbers/changeable figures: `tabular-nums`.
- Labels, roles, and `aria-*` already present on progress bars and milestones
  (keep them through any redesign).
- ≥480px usable width, no horizontal scroll at any supported width.
- `prefers-reduced-motion` honored (transitions off).
- Text over the shader canvas must still meet AA: reserve solid or ≥90%-opacity
  surfaces underneath body copy, or dim/grain down the shader.

---

## 9. Redesign program — direction recorded 2026-10-29

Ground rules (unchanged):
- Redesign via Impeccable flow: code-led for Operate surfaces; design-hook
  (`impeccable detect`) after every UI edit pass, critique after each pass,
  build + tests green before moving on.
- Steps are gated 1-by-1 with user go-ahead (CLAUDE.md working rules).
- No new dependencies without asking.

**Decision log (user-answered via questionnaire):**
- [x] Direction — **Bolder editorial** (hero-scale type, stronger visual voice)
- [x] Palette — **Charcoal + green** (evolve current tokens, deepen canvas, keep green)
- [x] Shader role — **Ambient** (dimmed; solid content support, not a co-star)
- [x] Surfaces — **Flat borderless** (no card fills; hairline dividers + spacing only)
- [x] Typography — **Editorial condensed** (large compressed sans display headings)
- [x] Motion — **Expressive** (springy micro-interactions, animated progress on
  mount, shader-coupled moments; always honoring `prefers-reduced-motion`)
- [x] Target order — **Dashboard first**, then the whole site
- [x] Strictness — **AA in content** (main content strict; decorative may trade
  contrast for drama)

**Decision log append 2026-10-29 (AI / must-know, user-answered):**
- [x] Generation trigger — AI (titles + must-know) runs **only when the user
  clicks Generate Roadmap** on Add Course; no per-topic bulk buttons, Retry
  exists solely to recover failed topics.
- [x] Must-know shape — **short keyword reminders, 2–3 words each**, never
  sentences or paragraphs; any number the topic needs (2–6).
- [x] Must-know interaction — **read-only**; the user cannot add/edit/delete.
  Marking is via a small **study-later dot** (deliberately not a checkbox):
  hollow by default, fills gold when toggled; marked items surface in the
  course **Study later** view and as a small indicator next to the topic.
  The old "needs review" checkbox wording is retired (stored flag is reused,
  no data migration).

**Decision log append 2026-10-29 (Course detail pass — CSS layering fix):**
- [x] Tailwind v4 cascade rule adopted project-wide: legacy raw CSS (buttons,
  links, inputs, checkboxes, scrollbars, focus, selection) now lives in
  `@layer base` in `index.css`. Unlayered author CSS beats ALL layered
  utilities, which had silently broken every `text-*` color, padding, and size
  utility on buttons and links (primary buttons rendered as blank green
  pills app-wide; links forced green with hover underline). Base defaults
  never fight enterprise utilities again. `white-space: nowrap` added to
  button base so pill labels never wrap.
- [x] Course detail migrated to the flat editorial language: masthead +
  display-scale standing block (progress %, remaining, required, days left),
  hairline-divided topic rows, collapsed-by-default must-know & tasks,
  inline add-topic and add-task rows (blocking `prompt()` dialog removed),
  AI status as plain text + loader instead of pill badges, YouTube link
  reduced to an icon-only control. Verified rendered at 480px / 1440px.

**Decision log append 2026-10-29 (Settings pass):**
- [x] Settings migrated to the flat editorial language: display-scale
  masthead, three sections (Plan / API keys / Data) as flat preference rows —
  label + description left, control + action right, hairline dividers, no
  section card fills. `SettingField` keeps the user-decided explicit
  draft → Save → "Saved ✓" interaction (stacks under the label on mobile).
- [x] Data section buttons are now REAL per spec §Export/Import: Export
  downloads a version 1 JSON backup (`waypoint-backup-YYYY-MM-DD.json`,
  keys excluded); Import accepts plain AppData or the zustand-persist wrapped
  file, validates version and shape, and restores via `setAllData` with a
  status line; Reset asks ConfirmDialog then calls store `reset()`. Backup
  import resyncs SettingField drafts via the existing store-value effect.
  Verified live: save flow, download, corrupt-file error, round-trip,
  reset dialog.

### What the recorded direction changes concretely

1. **Surfaces.** Content sections drop `bg-surface-card-base rounded-[24px]`
   card fills. Structure comes from `border-b border-border-subtle` hairlines,
   generous whitespace, and type scale. Progress **tracks** keep the
   `surface-card-high` pill (they are data visualization, not surfaces).
   `surface-card-*` tokens remain for **form controls only** (inputs, selects,
   dialog panels, navbar) where a bounded surface aids affordance and AA.
2. **Background.** Canvas goes flat charcoal under the shader; shader dimmed
   (lower brightness/saturation, heavier vignette or an overlay) so it reads as
   depth behind the AA-bearing content, never as texture under body copy.
3. **Typography.** Editorial display built from the **existing stack** (user
   decision 2026-10-29: no font download): heavier display weights (700–800),
   tighter tracking (→ -0.03em), larger display scale for page headers and
   metric numerals; body stays a 14px workhorse. The "condensed" read comes
   from scale contrast + tight leading, not a compressed face.
4. **Motion.** Progress fills animate width on mount (staggered), lists reveal
   with subtle stagger, hover states spring rather than fade.
   All gated behind `prefers-reduced-motion: no-preference`.
5. **Status language.** Badges migrate from tinted pills to flat text + hairline
   or glyph treatments so they don't reintroduce card fills through the back door;
   coral stays reserved for overdue/danger.

### Migration order

Dashboard ✅ → Today ✅ → Course detail ✅ → Forms & onboarding (AddCourse ✅, Settings ✅) →
NavBar & global chrome (NavBar ✅ 2026-10-29; ConfirmDialog and Notice card
treatments remain to be migrated).

**Decision log append 2026-10-29 (AddCourse pass):**
- [x] AddCourse migrated to the flat editorial language: display-scale
  masthead, fields as flat preference rows (label + hint left, control right,
  hairline dividers — same language as Settings), and a bottom-aligned
  Generate-roadmap row inside the form (real `<form>`, Enter submits from any
  field). The old bottom Cancel button was replaced by a top Back link
  (CoursePage pattern, still navigates to Today).
- [x] Preview is a standing block, not a card: playlist title · video counts
  (skipped count in gold inline) as the lead line, the required h/day as
  `text-display-2` (the page's opening number), supporting video/study time
  and days-left right-aligned like the Course standing block, `wp-rise` on
  mount, and >6h/deadline warnings as flat gold/coral text (Notice reserved
  for form-level errors).
- [x] Empty/waiting state is a hairline-bordered block with copy that adapts
  to idle / fetching / error, replacing the card-filled EmptyState shell.
- [x] Verified rendered at 480px and 1440px (incl. live recompute, >6h
  warning, error strip); `scrollWidth` = 480 at mobile; build + 85 tests +
  `impeccable detect` green.

**Decision log append 2026-10-29 (NavBar pass — user-confirmed choices):**
- [x] Bar surface — **flat + hairline**: solid card fill dropped; the bar is
  transparent over the dimmed shader with one bottom hairline. Heights
  unchanged (h-16 mobile / h-20 desktop).
- [x] Active state — **flat text + green dot**: tinted pills retired; the
  active link is white text with a 5px green dot that fades/grows in on route
  change (`wp-dot-pop`, decelerating curve, `prefers-reduced-motion` safe).
  Inactive links are `text-secondary` → white on hover, color only.
- [x] Underline bleed fixed: the `@layer base` `a:hover` underline is
  suppressed inside NavBar/brand/CTA via `no-underline` so nav links and
  button-pills never inherit text-link affordances. In-content text links
  (Settings) keep the base green link treatment.
- [x] Avatar placeholder — **removed** (no accounts by design per PRODUCT.md;
  dead chrome out). Add Course stays as the right-side green anchor, and its
  nowrap guard keeps the label on one line.
- [x] `impeccable detect` findings on this pass: bounce easing -> replaced
  with the project's decelerating curve; `overused-font` (Inter base stack)
  stands — the 2026-10-29 "no font download" decision wins the warning.

**Decision log append 2026-10-29 (Dashboard course folders — user-directed):**
- [x] The one-per-row flat course list was replaced, at the user's direction,
  by **glass folder cards** (community "glass-folder-cards" component,
  stored at `src/components/ui/glass-folder-cards.tsx`, self-contained
  React-only with generated back-panel art). The flat editorial pages stay
  flat; the folder is the one place with drawn objects, per the user's brief.
- [x] Waypoint additions to the component (keeps it otherwise verbatim):
  `progress` (0–100) renders a thin animated track + fill + `NN%` above the
  title on the front glass; `accent` colors the fill (green, coral when
  overdue); `meta` accepts a ReactNode so the second line carries the
  colored status word (blue default focus ring stands from the component).
- [x] Four custom art recipes matched to the palette + status language:
  green streak = Current, teal streak = Up next, coral marble = Overdue,
  brass streak = Complete. `tone="dark"` glass on the charcoal canvas;
  per-course art seed from `hashString(course.id)`.
- [x] Contents = the course's topics as sheets (title + minutes); opening a
  folder leans the glass and fans the sheets; picking a sheet or
  `··· → Open course` navigates to the course page. Staggered assembly
  entrance (`appearDelay = 120ms × index`).
- [x] Grid: 1 / 2 / 3 columns (480px / ~1024 / wide), folders `width={300}`.
  Overall progress section and key-figures strip on the page are unchanged.
- [x] Verified live: closed/hover/open states, sheet click → course page,
  `···` menu, 480px + 1440px renders; `scrollWidth` = 480 at mobile;
  build + 85 tests green. Detector: two `bounce-easing` advisories stand —
  the pasted folder design's own spring (user-directed use).

**Decision log append 2026-10-29 (glass-folder fixes — user-reported):**
- [x] **Pixelated/blurred artwork fixed:** the art canvas was painted under a
  `min(1.5, dpr)` cap, which starved high-DPI displays and zoom (painting at
  ~1.32 vs the ~2.2 device-pixels needed → visible pixelation). Density is
  now `max(1, min(dpr, 3) × k)` — never smaller than the layout size, honest
  on any display scaling; sheet art ceiling raised 1.25 → 2. Backing store
  verified 364×296 (was 321×261 at dpr 1).
- [x] **Single-click open:** the back-panel strip above the glass had no hit
  target, so the most natural click on the folder did nothing (verified dead
  live). Added `.gf-open-hit` — full folder body, clipped to the folder path,
  under the files/front glass, `aria-hidden` (the front-glass hit stays the
  labelled toggle) — rendered only while closed.
- [x] Closed topic sheets are now `pointer-events: none` so their visible
  tops can't swallow the click meant for the folder (they were interactive
  while closed and could select stray clicks).
- [x] Regressions checked live: front glass still toggles open/close, sheet
  click still navigates, `···` menu still navigates; build + 85 tests green.

**Decision log append 2026-10-30 (Course topics-row cleanup):**
- [x] Topic rows consolidated to a fixed anatomy: title + YouTube icon left, one
  right-aligned meta cluster (`NN min · N must-know · N tasks`, with the
  expander chevrons living inside that cluster), then a single quiet
  right-aligned action group (`Not today` / `Delete`; `Start` for skipped
  topics). The filled green "Start" pill is retired — a state change renders as
  green text, not a headline CTA, so the page's only filled pills stay in the
  nav.
- [x] AI failure copy de-noised: the raw provider error
  (`finish_reason: length, model: …`) no longer renders inline; the row shows
  one short honest line (`AI couldn't generate this topic`) + inline Retry, with
  the technical detail moved to the Retry button's tooltip. `Retry failed (N)`
  in the Topics header dropped its filled pill for the flat text treatment, and
  `Add topic` stays filled only when the list is empty.
- [x] Tasks panel tightened: task rows are single-line (checkbox · text ·
  `N min` meta · muted icon-only delete, coral on hover), and the always-visible
  add-task input + button pair collapsed behind one `+ Add task` line; the
  composer opens as a real `<form>` (Enter submits from the input, which
  autofocuses and stays focused between adds). Topics with zero tasks open
  straight into the composer.
- [x] Verified rendered at 480px (`scrollWidth` = 480) and 1440px incl. expanded
  must-know + tasks, open composer, and the failure row; Enter-submit flow live.
  Build + 85 tests green; `impeccable detect` empty on this pass.

**Decision log append 2026-10-30 (Floating notch navbar):**
- [x] NavBar geometry rebuilt as the older-iPhone-notch silhouette at the
  user's direction: a top-hung bar on **88% of the viewport** (centered), large
  rounded bottom corners (`22px` ≤640px / `30px` ≥640px via `--wp-round`), and
  concave **horn flares** at the outer ends that curve tangentially from the
  viewport top edge into the bar's side walls. Horns are two absolutely
  positioned spans (`.wp-nav-horn-l/r`, index.css `@layer components`)
  painting a radial-gradient arc — translucent inside, 1px `border-subtle`
  hairline band tracing the curve, then the same fill as the body — so the
  flares match the body silhouette exactly. Radii are CSS vars swapped by a
  media query; the bar hides nothing else. Heights unchanged (h-16 / h-20), so
  every page's top offset still clears the navigation.
- [x] Blur: the bar (and horns) carry `backdrop-filter: blur(16px)` over the
  surface fill at 72% alpha (`--wp-nav-bg`, card-base tint) — a frosted pane,
  NOT liquid glass: no inner highlight, no specular edge, no tint shadow.
  Content sliding under the bar blurs behind it; with the previous solid fill
  the page text bled through the nav, which read badly. `pointer-events`
  stays off on the full-width wrapper and on inside the bar, so dead space
  beside the tab never blocks page clicks.
- [x] Silhouette verified live at 1440px and 480px (`scrollWidth` = 480):
  top state, scrolled state (blur over passing content), and nav-link clicks
  all confirmed; build + 85 tests green; `impeccable detect`: only the
  long-standing `overused-font` advisory stands, per the recorded
  "no font download" decision.

**Decision log append 2026-10-30 (NavBar slim-down + hang-in):**
- [x] Height trimmed at the user's direction: the bar row is now `h-14`
  (56px) mobile / `h-16` (64px) desktop, from h-16 / h-20. Page top offsets
  (`pt-28`) were deliberately left untouched — the freed pixels read as
  breathing room; revisit page padding only if the gap feels tall.
- [x] Geometry scaled with height: `--wp-round` 22→18px (mobile) / 30→24px
  (desktop), `--wp-horn` 12→10px / 18→14px, brand tile 32→28px, Add Course
  pill one padding step tighter (icon 16→14) with `active:scale-95` press
  feedback (the bar's only weighted control). NavItem padding untouched — the
  ~40px minimum tap target stands. Silhouette re-verified at 1440px and 480px
  (`scrollWidth` = 480): flares and bottom curvature keep the notch read at
  the slimmer height.
- [x] Authored moment — **hang-in entrance**: on mount the tab drops
  `translateY(-100%) → 0` over 520ms on the project curve
  (`cubic-bezier(0.22, 1, 0.36, 1)`), 120ms delayed so the existing
  active-dot pop (260ms) lands just after the bar settles; horns translate
  with the bar, so the whole silhouette arrives as one piece. Scoped as
  `.wp-nav-drop` under `prefers-reduced-motion: no-preference` — reduced
  motion verified live (`animationName: none`). Rejected alternatives
  (user-asked list): scroll-compress, magnetic CTA hover, dot-travel on
  route change; and per the user's constraint, NO rounded-box background-fill
  animation — the drop is the one animation the bar carries.
- [x] `impeccable detect` on this pass: only the standing `overused-font`
  advisory; build + 85 tests green.

**Decision log append 2026-10-30 (Study multiplier made visible — user-reported logic fix):**
- [x] **Diagnosis:** the multiplier was never dead in the math —
  `requiredHoursPerDay`, `remainingMinutes` (Dashboard), `studiedTodayMinutes`
  and the Add-course preview have always multiplied video minutes by the
  Settings value. What lied was every visible per-topic figure: Today's study
  rows, Up next, Course topic rows and Dashboard folder sheets printed the
  RAW video duration (`durationSeconds / 60`), so a 60-minute video read
  "60 min" while the plan charged 90 — the user correctly read that as "the
  1.5x is not working".
- [x] **Fix (user chose "just study minutes"):** every topic-level timing
  label now renders `Math.round(topicStudyMinutes(topic, settings))` — the
  exact figure the daily math counts — in Today's study rows, Up-next rows,
  Course topic rows and Dashboard sheet metas. The labels re-render when the
  multiplier changes (verified live: switching Settings to x2 moved the daily
  number 0.6h to 0.8h and the row minutes 68/135/90 to 90/180/120 on the same
  seed; Course rows now show 108/90/180/120, and Dashboard reads
  "7.3h remaining / At 2x study multiplier / 0.8h per day").
- [x] **Kept by design:** task minutes stay raw (multiplier 1, real-world
  estimates per spec); the daily-goal bar stays personal-goal-based (never
  multiplied); the Add-course preview keeps showing both figures ("Video
  time" vs "Study time (xN)") since it is about the playlist.
- [x] `timelineMarker()` read a hardcoded `studyMultiplier: 1.5` instead of
  real settings — harmless today (it computes a completed/total ratio the
  multiplier cancels out of) but a landmine if the marker ever shades by
  hours; it now reads the passed settings. `plan.test.ts` updated for the new
  signature and a new pin added: multiplier 1 passes raw minutes through.
- [x] Verified live at 1440px and 480px (`scrollWidth` = 480); build green,
  86 tests green; `impeccable detect` over the touched files: findings none.

**Decision log append 2026-10-31 (NavBar width cap + Waypoint wordmark):**
- [x] **Stop stretching at full screen (user-reported):** the floating tab
  followed `88%` of the viewport, so at 1440px+ it grew to ~1267px while the
  content column stayed capped at 960px — visibly wider than the page it
  floats over. The bar now carries `max-w-[960px]`, matching the content
  container exactly: verified live — bar measures 960px at 1440px viewport,
  centered (left = 240px, same width and center as the `Today` column), and
  still 704px (88%) at a 800px half-screen window, so the user's existing
  half-screen look is unchanged. Same silhouette, same heights; only the cap
  was added.
- [x] **Wordmark as the brand (user-provided public/logo.png):** the green
  pin tile + "Waypoint" caption is replaced by the white Waypoint wordmark
  image itself (it already says the name on transparency, made for dark
  surfaces). Rendered as an `img` at `h-6` mobile / `h-7` desktop (~72px wide
  at h-6), no-underline link home, focus ring preserved, `draggable={false}`.
  The image is the whole brand mark — no alt-text-only fallback needed — and
  the green accent in the W ties it to the existing token set.
- [x] **Favicon:** `index.html` now points the icon link at `/logo.png`
  (type `image/png`) instead of the old pin favicon.svg. Verified rendering
  live at 1440px, 800px and 480px (`scrollWidth` = 480): wordmark crisp on
  the frosted bar, links and CTA unaffected. Build green, 86 tests green,
  `impeccable detect` findings: none.

**Decision log append 2026-11-05 (Settings — multi-provider AI + API-keys-section pass):**
- [x] Multi-provider AI support (user-asked): AI calls route by a Settings
  `aiProvider` select — OpenRouter, OpenAI, Anthropic (Claude), Groq, Ollama,
  LM Studio, and custom OpenAI-compatible endpoints. OpenAI-protocol providers
  share one `/chat/completions` code path via configurable base URL; Anthropic
  is the sole special shape (`x-api-key`, text-block content). Keys live in
  `aiApiKey` (legacy `openRouterApiKey` migrates on read); Ollama/LM Studio are
  key-less and require none. Framer-motion untouched; no new dependencies.
- [x] API keys & AI section visual pass: the provider select is styled into the
  form-control family (`appearance-none`, drawn chevron, `rounded-input`,
  `surface-card-high` fill, green focus ring; options themed dark), the heading
  reads "API keys & AI", labels gained real `htmlFor`/`id` pairs, the Server
  URL row became a save-as-you-type row matching the key inputs, and the API
  key row disappears entirely when a local server (Ollama, LM Studio) is chosen.
- [x] Provider switch resets the stale base URL/model and prefills a working
  model suggestion per provider (custom prefill stays empty) — verified live:
  OpenRouter ⇄ Ollama ⇄ LM Studio ⇄ back, 1440px and 480px (`scrollWidth`
  untouched by overflow at mobile). Build + 98 tests green; `impeccable detect`
  findings: none on this pass.

**Decision log append 2026-10-30 (Today deep-link + Framer Motion micro-motion — user-directed):**
- [x] **Framer Motion installed** (`framer-motion`, first new dependency by
  user request; the app-level `MotionConfig reducedMotion="user"` in App.tsx
  supplies the reduced-motion path for every consumer). Shared vocabulary in
  `src/components/motion.tsx`: the project curve `[0.22, 1, 0.36, 1]`, the
  animate.md timing budgets (enter 300ms / exit 180ms / collapse 260ms), a
  `Collapse` block (height auto ⇄ 0 within `overflow-hidden`, so padding never
  animates) and `QuietPresence` (AnimatePresence with `initial={false}` —
  first render paints complete; no load choreography on this Operate surface).
- [x] **Today → topic deep link**, the feature ask: the masthead course name
  is now a real link to `/course/:id` (quiet underline-on-hover, arrow slides
  4px on hover); every Today's-study row carries a quiet **Open →** action
  linking to `/course/:id#topic-<id>`; Up-next rows are whole-row links with
  hover color feedback. CoursePage resolves the hash: smooth-scrolls the row
  into view (`scroll-mt-32` clears the fixed nav), flashes a green tint on it
  (`wp-flash`, 1.4s), and strips the hash so a refresh never re-flashes.
  Verified live: tint captured mid-fade (`rgba(52,211,153,0.082)` at 350ms),
  scroll landed, hash cleared.
- [x] **Micro-motion inventory** (all interaction-driven, none on load):
  height-collapse exits explain "Not today" removing a row from Today's study
  and its inverse when "Start" restores one; checking a topic settles a row
  out of the list while the daily-% number remounts with a small
  green→muted pulse (verified 0% → 75% with the row collapse); must-know
  panels and the Course page's tasks panel + add-task composer open and close
  with height animation (chevron rotation stays CSS); optional tasks, course
  tasks, and the topic list itself animate row add/remove. Today's
  "Start" pill aligned with the recorded Course-page decision (green text,
  not a filled CTA).
- [x] Reduced motion verified live under `MotionConfig` emulation: spatial
  animation suppressed (`transform: none`, no collapse sweep) while opacity
  and final state remain — content is never hidden by a failed animation.
  `wp-flash` deliberately stays active under reduce (a color fade IS the
  wayfinding message). Verified at 1440px and 480px (`scrollWidth` = 480):
  row anatomy intact, actions fit on one line on mobile. Build + 85 tests
  green; bundle grows to ~529kB minified with framer-motion (a larger-chunk
  note appears — acceptable at this app size). `impeccable detect`: only the
  standing `overused-font` advisory.
