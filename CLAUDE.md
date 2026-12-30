# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Waypoint is a study roadmap and progress tracker. Users paste a YouTube playlist (a course), set a deadline, and the app turns the playlist into a roadmap of topics with a calculated daily study schedule.

**Tech Stack:**
- Vite + React + TypeScript
- Tailwind CSS for styling
- React Router for routing
- Zustand (or React Context + useReducer) for state management with localStorage persistence
- Vitest for unit testing pure logic in `src/lib/plan.ts`

## Folder Structure

```
src/
  lib/           // Pure logic (no React, no localStorage)
    plan.ts      // Core timing calculations (study time, progress, daily hours)
    dates.ts     // Local-date helpers (YYYY-MM-DD strings)
    youtube.ts   // YouTube Data API v3 playlist fetching + duration parsing
    ai.ts        // AI client + prompt + response validation
    storage.ts   // Load/save/export/import/migrate to localStorage
    types.ts     // TypeScript interfaces
  store/         // App store (Zustand or Context + useReducer)
  pages/         // Page components: Today, Dashboard, Course, Settings, AddCourse
  components/    // Reusable UI components
  test/          // Test setup and utilities
```

## Key Specifications

- **Dates**: All dates are local-date strings `"YYYY-MM-DD"` (never UTC timestamps)
- **Storage**: Entire `AppData` saved as JSON under key `waypoint:data:v1`
- **APIs**: YouTube Data API v3 and OpenRouter called directly from browser (keys entered in Settings, stored in localStorage under `waypoint:keys`)
- **No backend, no database**

## Common Commands

```bash
# Development
npm run dev          # Start dev server
npm run build        # Type-check and build for production
npm run preview      # Preview production build

# Testing
npm test             # Run all tests (vitest run)
npm test -- --watch  # Run tests in watch mode
npm test src/lib/plan.test.ts  # Run single test file

# Linting
npm run lint         # Run oxlint
```

## API Keys

Keys are entered manually on the Settings page and stored in the browser's
localStorage under `waypoint:keys` (see `src/lib/keys.ts`):
- `youtubeApiKey` - YouTube Data API v3 key
- `openRouterApiKey` - OpenRouter API key
- `aiModel` - AI model identifier (default `openai/gpt-4o-mini`)

No `VITE_*` environment variables are used at runtime. Never hardcode keys or
commit real keys; the app reads them from localStorage, not from `.env`.

## Core Logic (src/lib/plan.ts)

Pure functions for:
- `topicStudyMinutes(topic)` - video duration × studyMultiplier
- `remainingMinutes(course)` - sum of incomplete topics + tasks
- `studyDaysLeft(course, today)` - calendar days between start/deadline inclusive
- `requiredHoursPerDay(course, today)` - remaining / studyDaysLeft
- `progress(course)` - completed / total minutes
- `todaysTopicList(course, today)` - topics covering required daily hours

See spec section 4 for full formulas and worked examples (which become unit tests).

## Screens (Routes)

- `/` - Today page (daily study view)
- `/dashboard` - Dashboard (overall progress, course cards, timeline bars)
- `/course/:id` - Course page (topic list, must-know, tasks)
- `/settings` - Settings (goals, deadlines, export/import)
- `/add-course` - Add Course form (playlist link, name, deadline, start date)

## Development Notes

- Run `npm run dev` to verify the dev server starts
- Run `npm run build` to verify TypeScript compiles and Vite builds
- Run `npm test` to verify Vitest runs (currently no tests written yet)
- The folder structure is scaffolded per the spec; lib files are empty placeholders
- Visual design is deferred - use clean, neutral Tailwind styling with centralized theme

## Working Rules

- Follow `waypoint-spec.md` for behavior and `design.md` for every piece of UI
- Work one step at a time. Finish a step, run build and tests, report, then stop and wait
- Never start the next step without my go-ahead
- No new dependencies without asking
- All colors, spacing and radii come from the design tokens. No raw hex in components