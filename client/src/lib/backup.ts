import type {
  AppData,
  Course,
  MustKnowItem,
  OptionalTask,
  Settings,
  Topic,
  TopicTask,
} from '@shared/types';
import { todayISO } from '@shared/dates';

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function normalizeTopic(raw: Record<string, unknown>, key: string): Topic {
  const originalTitle = str(raw.originalTitle, str(raw.title, 'Untitled topic'));
  const aiRaw = isObj(raw.ai) ? raw.ai : {};
  // 'loading' belonged to a call that died with the old tab; treat it as pending.
  const status =
    aiRaw.status === 'done' || aiRaw.status === 'failed' ? aiRaw.status : 'pending';

  const mustKnow: MustKnowItem[] = arr(raw.mustKnow)
    .filter(isObj)
    .map((m, i) => ({
      id: str(m.id, `imported-mk-${key}-${i}`),
      text: str(m.text),
      needsReview: m.needsReview === true,
    }))
    .filter((m) => m.text.length > 0);

  const tasks: TopicTask[] = arr(raw.tasks)
    .filter(isObj)
    .map((t, i) => ({
      id: str(t.id, `imported-task-${key}-${i}`),
      text: str(t.text),
      estimatedMinutes: num(t.estimatedMinutes, 30),
      completedAt: typeof t.completedAt === 'string' ? t.completedAt : null,
    }))
    .filter((t) => t.text.length > 0);

  return {
    id: str(raw.id, `imported-topic-${key}`),
    videoId: typeof raw.videoId === 'string' ? raw.videoId : null,
    originalTitle,
    title: str(raw.title, originalTitle),
    description: str(raw.description),
    durationSeconds: Math.max(0, num(raw.durationSeconds, 0)),
    completedAt: typeof raw.completedAt === 'string' ? raw.completedAt : null,
    notTodayDate: typeof raw.notTodayDate === 'string' ? raw.notTodayDate : null,
    mustKnow,
    ai: status === 'failed'
      ? { status, error: str(aiRaw.error, 'No AI result') }
      : { status },
    tasks,
  };
}

/** Parse and validate a backup JSON string. Throws Error with a user-facing message. */
export function parseBackup(text: string, fallbackSettings: Settings): AppData {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Could not read that file. Is it a valid Waypoint JSON backup?');
  }

  // Accept both the plain AppData shape and the full zustand-persist wrapper.
  const data = isObj(raw) && isObj(raw.state) ? raw.state : raw;
  if (!isObj(data)) {
    throw new Error('This file has no course data. It may not be a Waypoint backup.');
  }
  if (data.version !== 1) {
    throw new Error('Unsupported backup version. This app only reads version 1 backups.');
  }
  if (!Array.isArray(data.courses)) {
    throw new Error('This file has no course data. It may not be a Waypoint backup.');
  }
  for (const c of data.courses) {
    if (!isObj(c) || !Array.isArray(c.topics) || !c.topics.every(isObj)) {
      throw new Error('This file has invalid course data.');
    }
  }

  const s = isObj(data.settings) ? data.settings : {};
  const settings: Settings = {
    dailyGoalHours: num(s.dailyGoalHours, fallbackSettings.dailyGoalHours),
    overallDeadline:
      typeof s.overallDeadline === 'string' ? s.overallDeadline : fallbackSettings.overallDeadline,
    studyMultiplier: num(s.studyMultiplier, fallbackSettings.studyMultiplier),
  };

  const today = todayISO();
  const courses: Course[] = (data.courses as Record<string, unknown>[]).map((c, index) => ({
    id: str(c.id, `imported-course-${index}`),
    name: str(c.name, 'Imported course'),
    playlistId: typeof c.playlistId === 'string' ? c.playlistId : null,
    playlistUrl: typeof c.playlistUrl === 'string' ? c.playlistUrl : null,
    order: num(c.order, index),
    startDate: str(c.startDate, today),
    deadline: str(c.deadline, today),
    topics: (c.topics as Record<string, unknown>[]).map((t, i) =>
      normalizeTopic(t, `${index}-${i}`)
    ),
  }));

  const optionalTasks: OptionalTask[] = arr(data.optionalTasks)
    .filter(isObj)
    .map((t, i) => ({
      id: str(t.id, `imported-optional-${i}`),
      text: str(t.text),
      ...(typeof t.estimatedMinutes === 'number' && Number.isFinite(t.estimatedMinutes)
        ? { estimatedMinutes: t.estimatedMinutes }
        : {}),
      done: t.done === true,
    }))
    .filter((t) => t.text.length > 0);

  return { version: 1, settings, courses, optionalTasks };
}
