import type {
  Course,
  Topic,
  Settings,
  ISODate,
  DailyHoursResult,
  TimelineMarkerResult,
  OverallTimelineResult,
  TodaysTopicResult,
} from './types';

import { studyDaysInRange, addDays, localDateFromTimestamp } from './dates';

/** Warning threshold: if required hours/day > this, show a warning (UI only) */
export const WARN_HOURS_PER_DAY = 6;

/** Calculate study minutes for a topic: (durationSeconds / 60) * studyMultiplier */
export function topicStudyMinutes(topic: Topic, settings: Settings): number {
  return (topic.durationSeconds / 60) * settings.studyMultiplier;
}

/** Sum of incomplete topic study minutes + incomplete task estimated minutes */
export function remainingMinutes(course: Course, settings: Settings): number {
  let total = 0;

  for (const topic of course.topics) {
    if (topic.completedAt === null) {
      total += topicStudyMinutes(topic, settings);
    }
    // Incomplete tasks count even when their topic video is already done
    for (const task of topic.tasks) {
      if (task.completedAt === null) {
        total += task.estimatedMinutes;
      }
    }
  }

  return total;
}

/** Study days left for a course from today (or course.startDate if future) to deadline */
export function studyDaysLeft(
  course: Course,
  today: ISODate
): number {
  const start = today > course.startDate ? today : course.startDate;
  if (start > course.deadline) return 0;
  return studyDaysInRange(start, course.deadline);
}

/** Required hours per day for a course */
export function requiredHoursPerDay(
  course: Course,
  today: ISODate,
  settings: Settings
): DailyHoursResult {
  const remaining = remainingMinutes(course, settings);
  if (remaining === 0) {
    return { hours: 0, status: 'complete' };
  }
  const daysLeft = studyDaysLeft(course, today);
  if (daysLeft === 0) {
    return { hours: 0, status: 'overdue' };
  }
  const hours = remaining / 60 / daysLeft;
  return { hours: Math.round(hours * 10) / 10, status: 'ok' };
}

/** Find the current course: first by order with remaining > 0 */
export function currentCourse(
  courses: Course[],
  settings: Settings
): Course | null {
  const sorted = [...courses].sort((a, b) => a.order - b.order);
  for (const course of sorted) {
    if (remainingMinutes(course, settings) > 0) {
      return course;
    }
  }
  return null;
}

/** Total study minutes of a course (all topics + all tasks) */
function courseTotalMinutes(course: Course, settings: Settings): number {
  let total = 0;
  for (const topic of course.topics) {
    total += topicStudyMinutes(topic, settings);
    for (const task of topic.tasks) total += task.estimatedMinutes;
  }
  return total;
}

/** Completed study minutes of a course (done topics + done tasks) */
function courseCompletedMinutes(course: Course, settings: Settings): number {
  let completed = 0;
  for (const topic of course.topics) {
    if (topic.completedAt !== null) completed += topicStudyMinutes(topic, settings);
    for (const task of topic.tasks) {
      if (task.completedAt !== null) completed += task.estimatedMinutes;
    }
  }
  return completed;
}

/** Progress percentage for a course (completed / total) */
export function progress(course: Course, settings: Settings): number {
  const total = courseTotalMinutes(course, settings);
  if (total === 0) return 0;
  return courseCompletedMinutes(course, settings) / total;
}

/** Overall progress across all courses, in minutes (spec 4.6) */
export function overallProgress(courses: Course[], settings: Settings): number {
  let completed = 0;
  let total = 0;
  for (const course of courses) {
    total += courseTotalMinutes(course, settings);
    completed += courseCompletedMinutes(course, settings);
  }
  if (total === 0) return 0;
  return completed / total;
}

/** Today's topic list for the current course */
export function todaysTopicList(
  course: Course,
  today: ISODate,
  settings: Settings
): TodaysTopicResult[] {
  const dailyResult = requiredHoursPerDay(course, today, settings);
  if (dailyResult.status !== 'ok') return [];

  const requiredToday = dailyResult.hours * 60; // minutes
  const result: TodaysTopicResult[] = [];
  let sum = 0;

  for (const topic of course.topics) {
    if (topic.completedAt !== null) continue;
    if (topic.notTodayDate === today) {
      result.push({ topic, skipped: true });
      continue;
    }
    result.push({ topic, skipped: false });
    sum += topicStudyMinutes(topic, settings);
    if (sum >= requiredToday) break;
  }

  // Always include at least one non-skipped topic if any exist
  const hasNonSkipped = result.some((r) => !r.skipped);
  if (!hasNonSkipped) {
    for (const topic of course.topics) {
      if (topic.completedAt === null && topic.notTodayDate !== today) {
        result.push({ topic, skipped: false });
        break;
      }
    }
  }

  return result;
}

/** Study minutes completed today for a course */
export function studiedTodayMinutes(
  course: Course,
  today: ISODate,
  settings: Settings
): number {
  let total = 0;
  for (const topic of course.topics) {
    if (topic.completedAt !== null && localDateFromTimestamp(topic.completedAt) === today) {
      total += topicStudyMinutes(topic, settings);
    }
    for (const task of topic.tasks) {
      if (task.completedAt !== null && localDateFromTimestamp(task.completedAt) === today) {
        total += task.estimatedMinutes;
      }
    }
  }
  return total;
}

/** Timeline marker data for a course */
export function timelineMarker(
  course: Course,
  today: ISODate,
  settings: Settings
): TimelineMarkerResult {
  const totalStudyDays = studyDaysInRange(course.startDate, course.deadline);
  const yesterday = addDays(today, -1);
  const elapsedEnd = yesterday < course.deadline ? yesterday : course.deadline;
  const elapsedStudyDays = studyDaysInRange(course.startDate, elapsedEnd);
  const expectedProgress = totalStudyDays === 0 ? 1 : Math.min(1, elapsedStudyDays / totalStudyDays);
  // progress() is a completed/total ratio, so the multiplier cancels anyway —
  // but read the real settings rather than a hardcoded value.
  const actualProgress = progress(course, settings);

  return {
    totalStudyDays,
    elapsedStudyDays,
    expectedProgress: Math.round(expectedProgress * 1000) / 1000,
    actualProgress: Math.round(actualProgress * 1000) / 1000,
  };
}

/** Overall timeline from the earliest course start to settings.overallDeadline (spec 4.9) */
export function overallTimeline(
  courses: Course[],
  today: ISODate,
  settings: Settings
): OverallTimelineResult | null {
  if (!settings.overallDeadline || courses.length === 0) return null;

  const startDate = courses.reduce(
    (min, c) => (c.startDate < min ? c.startDate : min),
    courses[0].startDate
  );
  const deadline = settings.overallDeadline;
  const yesterday = addDays(today, -1);
  const elapsedEnd = yesterday < deadline ? yesterday : deadline;
  const totalStudyDays = studyDaysInRange(startDate, deadline);
  const elapsedStudyDays = studyDaysInRange(startDate, elapsedEnd);
  const daysLeft = studyDaysInRange(today > startDate ? today : startDate, deadline);
  const expectedProgress =
    totalStudyDays === 0 ? 1 : Math.min(1, elapsedStudyDays / totalStudyDays);
  const actualProgress = overallProgress(courses, settings);

  return {
    totalStudyDays,
    elapsedStudyDays,
    expectedProgress: Math.round(expectedProgress * 1000) / 1000,
    actualProgress: Math.round(actualProgress * 1000) / 1000,
    daysLeft,
  };
}