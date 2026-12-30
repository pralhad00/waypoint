import { describe, it, expect } from 'vitest';
import {
  topicStudyMinutes,
  remainingMinutes,
  studyDaysLeft,
  requiredHoursPerDay,
  currentCourse,
  progress,
  todaysTopicList,
  studiedTodayMinutes,
  timelineMarker,
  overallProgress,
  overallTimeline,
  WARN_HOURS_PER_DAY,
} from './plan';
import type { Course, Topic, TopicTask, Settings } from './types';

const defaultSettings: Settings = {
  dailyGoalHours: 3,
  overallDeadline: null,
  studyMultiplier: 1.5,
};

function createTopic(overrides: Partial<Topic> = {}): Topic {
  return {
    id: 'topic-1',
    videoId: 'vid-1',
    originalTitle: 'Test Video',
    title: 'Test Video',
    description: '',
    durationSeconds: 3600, // 60 min
    completedAt: null,
    notTodayDate: null,
    mustKnow: [],
    ai: { status: 'pending' },
    tasks: [],
    ...overrides,
  };
}

function createCourse(overrides: Partial<Course> = {}): Course {
  return {
    id: 'course-1',
    name: 'Test Course',
    playlistId: null,
    playlistUrl: null,
    order: 0,
    startDate: '2025-01-01',
    deadline: '2025-01-31',
    topics: [],
    ...overrides,
  };
}

describe('plan', () => {
  describe('topicStudyMinutes', () => {
    it('calculates study minutes with multiplier 1.5', () => {
      const topic = createTopic({ durationSeconds: 3600 }); // 60 min video
      expect(topicStudyMinutes(topic, defaultSettings)).toBe(90); // 60 * 1.5
    });

    it('handles different multipliers', () => {
      const topic = createTopic({ durationSeconds: 3600 });
      const settings = { ...defaultSettings, studyMultiplier: 2 };
      expect(topicStudyMinutes(topic, settings)).toBe(120); // 60 * 2
    });

    it('passes raw minutes through at multiplier 1', () => {
      const topic = createTopic({ durationSeconds: 2700 }); // 45 min video
      expect(topicStudyMinutes(topic, { ...defaultSettings, studyMultiplier: 1 })).toBe(45);
    });

    it('handles manual topics with custom duration', () => {
      const topic = createTopic({ durationSeconds: 30 * 60 }); // 30 min
      expect(topicStudyMinutes(topic, defaultSettings)).toBe(45); // 30 * 1.5
    });
  });

  describe('remainingMinutes', () => {
    it('sums incomplete topic study minutes', () => {
      const course = createCourse({
        topics: [
          createTopic({ id: '1', durationSeconds: 3600, completedAt: null }), // 90 min
          createTopic({ id: '2', durationSeconds: 1800, completedAt: '2025-01-15T10:00:00Z' }), // done
          createTopic({ id: '3', durationSeconds: 5400, completedAt: null }), // 135 min
        ],
      });
      expect(remainingMinutes(course, defaultSettings)).toBe(225); // 90 + 135
    });

    it('includes incomplete task minutes', () => {
      const task: TopicTask = { id: 'task-1', text: 'Task 1', estimatedMinutes: 30, completedAt: null };
      const course = createCourse({
        topics: [
          createTopic({ id: '1', durationSeconds: 3600, completedAt: null, tasks: [task] }),
        ],
      });
      expect(remainingMinutes(course, defaultSettings)).toBe(120); // 90 + 30
    });

    it('excludes completed task minutes', () => {
      const task: TopicTask = { id: 'task-1', text: 'Task 1', estimatedMinutes: 30, completedAt: '2025-01-15T10:00:00Z' };
      const course = createCourse({
        topics: [
          createTopic({ id: '1', durationSeconds: 3600, completedAt: null, tasks: [task] }),
        ],
      });
      expect(remainingMinutes(course, defaultSettings)).toBe(90); // only topic
    });

    it('returns 0 when all done', () => {
      const course = createCourse({
        topics: [
          createTopic({ id: '1', durationSeconds: 3600, completedAt: '2025-01-15T10:00:00Z' }),
        ],
      });
      expect(remainingMinutes(course, defaultSettings)).toBe(0);
    });

    it('counts an open task even when its topic video is completed', () => {
      const task: TopicTask = { id: 'task-1', text: 'Practice', estimatedMinutes: 30, completedAt: null };
      const course = createCourse({
        topics: [
          createTopic({
            id: '1',
            durationSeconds: 3600,
            completedAt: '2025-01-15T10:00:00Z',
            tasks: [task],
          }),
        ],
      });
      expect(remainingMinutes(course, defaultSettings)).toBe(30);
    });
  });

  describe('studyDaysLeft', () => {
    it('counts inclusive calendar days from today to deadline', () => {
      const course = createCourse({ startDate: '2025-01-01', deadline: '2025-01-10' });
      // Jan 1-10 = 10 days
      expect(studyDaysLeft(course, '2025-01-01')).toBe(10);
    });

    it('starts from today if today > startDate', () => {
      const course = createCourse({ startDate: '2025-01-01', deadline: '2025-01-10' });
      // From Jan 5 to Jan 10 = 6 days
      expect(studyDaysLeft(course, '2025-01-05')).toBe(6);
    });

    it('returns 0 if start > deadline', () => {
      const course = createCourse({ startDate: '2025-01-15', deadline: '2025-01-10' });
      expect(studyDaysLeft(course, '2025-01-01')).toBe(0);
    });

    it('returns 0 if today > deadline', () => {
      const course = createCourse({ startDate: '2025-01-01', deadline: '2025-01-10' });
      expect(studyDaysLeft(course, '2025-01-15')).toBe(0);
    });

    it('deadline today = 1 day left', () => {
      const course = createCourse({ startDate: '2025-01-01', deadline: '2025-01-10' });
      expect(studyDaysLeft(course, '2025-01-10')).toBe(1);
    });
  });

  describe('requiredHoursPerDay', () => {
    it('returns complete when remaining is 0', () => {
      const course = createCourse({
        topics: [createTopic({ completedAt: '2025-01-15T10:00:00Z' })],
      });
      expect(requiredHoursPerDay(course, '2025-01-10', defaultSettings)).toEqual({ hours: 0, status: 'complete' });
    });

    it('returns overdue when no study days left but remaining > 0', () => {
      const course = createCourse({
        startDate: '2025-01-01',
        deadline: '2025-01-10',
        topics: [createTopic({ durationSeconds: 3600, completedAt: null })],
      });
      expect(requiredHoursPerDay(course, '2025-01-15', defaultSettings)).toEqual({ hours: 0, status: 'overdue' });
    });
  });

  // Worked examples from spec section 4.10
  describe('worked examples (spec 4.10)', () => {
    // Example 1: 50h of video, multiplier 1.5, 25 study days left: remaining 75h, required 3.0 h/day
    it('example 1: 50h video, multiplier 1.5, 25 study days -> 3.0 h/day', () => {
      const course = createCourse({
        startDate: '2025-01-01',
        deadline: '2025-02-10',
        topics: Array.from({ length: 50 }, (_, i) => createTopic({ id: `t${i}`, durationSeconds: 3600 })),
      });
      // 50 videos * 60 min = 3000 min video = 50h video
      // 50h * 1.5 = 75h study
      // 75h / 25 days = 3.0 h/day
      const remaining = remainingMinutes(course, defaultSettings);
      expect(remaining / 60).toBe(75); // 75h remaining
      // 2025-01-01 .. 2025-01-25 = 25 study days
      const plan = createCourse({ startDate: '2025-01-01', deadline: '2025-01-25', topics: course.topics });
      expect(requiredHoursPerDay(plan, '2025-01-01', defaultSettings)).toEqual({ hours: 3, status: 'ok' });
    });

    // Example 2: Same course, 3 days pass with no study (22 study days left): required 3.4 h/day
    it('example 2: 3 days pass, 22 study days left -> 3.4 h/day', () => {
      const course = createCourse({
        startDate: '2025-01-01',
        deadline: '2025-02-10',
        topics: Array.from({ length: 50 }, (_, i) => createTopic({ id: `t${i}`, durationSeconds: 3600 })),
      });
      const remaining = remainingMinutes(course, defaultSettings);
      const hoursPerDay = remaining / 60 / 22;
      expect(Math.round(hoursPerDay * 10) / 10).toBe(3.4);
      // 2025-01-01 .. 2025-01-22 = 22 study days
      const plan = createCourse({ startDate: '2025-01-01', deadline: '2025-01-22', topics: course.topics });
      expect(requiredHoursPerDay(plan, '2025-01-01', defaultSettings).hours).toBe(3.4);
    });

    // Example 3: Topics total 24h video, one 2h topic done, 17 study days: remaining 22h x 1.5 = 33h, required 1.9 h/day
    it('example 3: 24h video, one 2h done, 17 study days -> 1.9 h/day', () => {
      const course = createCourse({
        topics: [
          createTopic({ id: '1', durationSeconds: 2 * 3600, completedAt: '2025-01-15T10:00:00Z' }), // 2h done
          createTopic({ id: '2', durationSeconds: 22 * 3600, completedAt: null }), // 22h remaining
        ],
      });
      const remaining = remainingMinutes(course, defaultSettings);
      expect(remaining / 60).toBe(33); // 22h * 1.5 = 33h
      const hoursPerDay = 33 / 17;
      expect(Math.round(hoursPerDay * 10) / 10).toBe(1.9);
      // 2025-01-01 .. 2025-01-17 = 17 study days
      const plan = createCourse({ startDate: '2025-01-01', deadline: '2025-01-17', topics: course.topics });
      expect(requiredHoursPerDay(plan, '2025-01-01', defaultSettings).hours).toBe(1.9);
    });

    // Example 5: Deadline yesterday with remaining work: status overdue, no daily number
    it('example 5: deadline yesterday with work -> overdue', () => {
      const course = createCourse({
        startDate: '2025-01-01',
        deadline: '2025-01-10',
        topics: [createTopic({ durationSeconds: 3600, completedAt: null })],
      });
      const result = requiredHoursPerDay(course, '2025-01-11', defaultSettings);
      expect(result.status).toBe('overdue');
      expect(result.hours).toBe(0);
    });

    // Example 6: All topics and tasks done: status complete
    it('example 6: all done -> complete', () => {
      const course = createCourse({
        topics: [createTopic({ durationSeconds: 3600, completedAt: '2025-01-15T10:00:00Z' })],
      });
      const result = requiredHoursPerDay(course, '2025-01-10', defaultSettings);
      expect(result.status).toBe('complete');
    });

    // Example 7: A topic task of 30 minutes added to an unfinished topic raises remaining time by 30 minutes
    it('example 7: adding 30min task raises remaining by 30 min', () => {
      const task: TopicTask = { id: 'task-1', text: 'Task', estimatedMinutes: 30, completedAt: null };
      const course1 = createCourse({
        topics: [createTopic({ id: '1', durationSeconds: 3600, completedAt: null, tasks: [] })],
      });
      const course2 = createCourse({
        topics: [createTopic({ id: '1', durationSeconds: 3600, completedAt: null, tasks: [task] })],
      });
      const diff = remainingMinutes(course2, defaultSettings) - remainingMinutes(course1, defaultSettings);
      expect(diff).toBe(30);
    });
  });

  describe('currentCourse', () => {
    it('returns first course with remaining > 0', () => {
      const courses = [
        createCourse({ id: '1', order: 0, topics: [createTopic({ completedAt: '2025-01-15T10:00:00Z' })] }), // done
        createCourse({ id: '2', order: 1, topics: [createTopic({ completedAt: null })] }), // has work
        createCourse({ id: '3', order: 2, topics: [createTopic({ completedAt: null })] }), // has work
      ];
      expect(currentCourse(courses, defaultSettings)?.id).toBe('2');
    });

    it('returns null when all courses complete', () => {
      const courses = [
        createCourse({ id: '1', order: 0, topics: [createTopic({ completedAt: '2025-01-15T10:00:00Z' })] }),
      ];
      expect(currentCourse(courses, defaultSettings)).toBeNull();
    });
  });

  describe('progress', () => {
    it('calculates progress correctly', () => {
      const course = createCourse({
        topics: [
          createTopic({ id: '1', durationSeconds: 3600, completedAt: '2025-01-15T10:00:00Z' }), // 90 min done
          createTopic({ id: '2', durationSeconds: 3600, completedAt: null }), // 90 min remaining
        ],
      });
      expect(progress(course, defaultSettings)).toBe(0.5);
    });

    it('returns 0 when total is 0', () => {
      const course = createCourse({ topics: [] });
      expect(progress(course, defaultSettings)).toBe(0);
    });

    it('includes tasks in progress', () => {
      const task: TopicTask = { id: 't1', text: 'Task', estimatedMinutes: 30, completedAt: '2025-01-15T10:00:00Z' };
      const course = createCourse({
        topics: [
          createTopic({ id: '1', durationSeconds: 3600, completedAt: null, tasks: [task] }), // 90 + 30 = 120 total, 30 done
        ],
      });
      expect(progress(course, defaultSettings)).toBe(30 / 120); // 0.25
    });
  });

  describe('todaysTopicList', () => {
    it('returns empty when status not ok', () => {
      const course = createCourse({
        topics: [createTopic({ completedAt: '2025-01-15T10:00:00Z' })],
      });
      expect(todaysTopicList(course, '2025-01-10', defaultSettings)).toEqual([]);
    });

    it('includes topics up to required hours', () => {
      const course = createCourse({
        startDate: '2025-01-01',
        deadline: '2025-01-10', // 10 days
        topics: [
          createTopic({ id: '1', durationSeconds: 3600 }), // 90 min
          createTopic({ id: '2', durationSeconds: 3600 }), // 90 min
          createTopic({ id: '3', durationSeconds: 3600 }), // 90 min
        ],
      });
      // 10 study days, 270 min total = 27 min/day required
      // First topic (90 min) exceeds 27, so only first topic included
      const result = todaysTopicList(course, '2025-01-01', defaultSettings);
      expect(result.length).toBe(1);
      expect(result[0].topic.id).toBe('1');
      expect(result[0].skipped).toBe(false);
    });

    it('marks notToday topics as skipped', () => {
      const course = createCourse({
        startDate: '2025-01-01',
        deadline: '2025-01-10',
        topics: [
          createTopic({ id: '1', notTodayDate: '2025-01-01' }),
          createTopic({ id: '2' }),
        ],
      });
      const result = todaysTopicList(course, '2025-01-01', defaultSettings);
      expect(result[0].skipped).toBe(true);
      expect(result[0].topic.id).toBe('1');
      expect(result[1].skipped).toBe(false);
      expect(result[1].topic.id).toBe('2');
    });

    it('always includes at least one non-skipped topic', () => {
      const course = createCourse({
        startDate: '2025-01-01',
        deadline: '2025-01-10',
        topics: [
          createTopic({ id: '1', notTodayDate: '2025-01-01' }),
          createTopic({ id: '2', notTodayDate: '2025-01-01' }),
          createTopic({ id: '3' }),
        ],
      });
      const result = todaysTopicList(course, '2025-01-01', defaultSettings);
      const nonSkipped = result.filter((r) => !r.skipped);
      expect(nonSkipped.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('studiedTodayMinutes', () => {
    it('sums minutes for topics completed today', () => {
      const today = '2025-01-15';
      const course = createCourse({
        topics: [
          createTopic({ id: '1', durationSeconds: 3600, completedAt: `${today}T10:00:00Z` }), // 90 min
          createTopic({ id: '2', durationSeconds: 3600, completedAt: '2025-01-14T10:00:00Z' }), // yesterday
        ],
      });
      expect(studiedTodayMinutes(course, today, defaultSettings)).toBe(90);
    });

    it('includes completed tasks from today', () => {
      const today = '2025-01-15';
      const task: TopicTask = { id: 't1', text: 'Task', estimatedMinutes: 30, completedAt: `${today}T10:00:00Z` };
      const course = createCourse({
        topics: [createTopic({ id: '1', durationSeconds: 3600, completedAt: null, tasks: [task] })],
      });
      expect(studiedTodayMinutes(course, today, defaultSettings)).toBe(30);
    });

    it('groups completions by LOCAL date, not the UTC date inside the timestamp', () => {
      // 00:30 and 23:30 local time are stored in UTC and may carry another date.
      const earlyMorning = new Date(2025, 0, 15, 0, 30).toISOString();
      const lateNight = new Date(2025, 0, 15, 23, 30).toISOString();
      const course = createCourse({
        topics: [
          createTopic({ id: '1', durationSeconds: 3600, completedAt: earlyMorning }),
          createTopic({ id: '2', durationSeconds: 3600, completedAt: lateNight }),
          createTopic({
            id: '3',
            durationSeconds: 3600,
            tasks: [{ id: 't1', text: 'Task', estimatedMinutes: 30, completedAt: lateNight }],
          }),
        ],
      });
      expect(studiedTodayMinutes(course, '2025-01-15', defaultSettings)).toBe(90 + 90 + 30);
      expect(studiedTodayMinutes(course, '2025-01-14', defaultSettings)).toBe(0);
    });
  });

  describe('timelineMarker', () => {
    it('calculates expected and actual progress', () => {
      const course = createCourse({
        startDate: '2025-01-01',
        deadline: '2025-01-10',
        topics: [
          createTopic({ id: '1', durationSeconds: 3600, completedAt: '2025-01-15T10:00:00Z' }),
          createTopic({ id: '2', durationSeconds: 3600, completedAt: null }),
        ],
      });
      const result = timelineMarker(course, '2025-01-05', defaultSettings);
      // Jan 1-10 = 10 study days, Jan 1-4 = 4 elapsed (yesterday is Jan 4)
      expect(result.totalStudyDays).toBe(10);
      expect(result.elapsedStudyDays).toBe(4);
      expect(result.expectedProgress).toBe(0.4);
      expect(result.actualProgress).toBe(0.5);
    });
  });

  describe('overallProgress', () => {
    it('weighs by minutes and includes tasks, not topic counts', () => {
      const longDone = createTopic({ id: '1', durationSeconds: 10 * 3600, completedAt: '2025-01-15T10:00:00Z' });
      const shortOpen = createTopic({ id: '2', durationSeconds: 600, completedAt: null });
      const course = createCourse({ topics: [longDone, shortOpen] });
      // 10h video × 1.5 = 900 done; total = 900 + 15 = 915
      expect(overallProgress([course], defaultSettings)).toBeCloseTo(900 / 915);
      expect(progress(course, defaultSettings)).toBeCloseTo(900 / 915);
    });

    it('returns 0 with no courses or no minutes', () => {
      expect(overallProgress([], defaultSettings)).toBe(0);
      expect(overallProgress([createCourse({})], defaultSettings)).toBe(0);
    });
  });

  describe('overallTimeline', () => {
    it('spans earliest course start to overall deadline', () => {
      const c1 = createCourse({
        id: 'c1',
        startDate: '2025-01-01',
        deadline: '2025-01-10',
        topics: [createTopic({ id: '1', durationSeconds: 3600, completedAt: '2025-01-02T10:00:00Z' })],
      });
      const c2 = createCourse({
        id: 'c2',
        startDate: '2025-01-11',
        deadline: '2025-01-31',
        topics: [createTopic({ id: '2', durationSeconds: 3600, completedAt: null })],
      });
      const settings = { ...defaultSettings, overallDeadline: '2025-01-20' };
      // Jan 1..20 = 20 days. Elapsed to Jan 4 (yesterday) = 4 days.
      const result = overallTimeline([c1, c2], '2025-01-05', settings);
      expect(result).not.toBeNull();
      expect(result!.totalStudyDays).toBe(20);
      expect(result!.elapsedStudyDays).toBe(4);
      expect(result!.expectedProgress).toBeCloseTo(4 / 20, 2);
      expect(result!.actualProgress).toBeCloseTo(0.5, 3);
      expect(result!.daysLeft).toBe(16); // Jan 5..20 = 16 days

    });

    it('returns null without an overall deadline or courses', () => {
      const c1 = createCourse({});
      expect(overallTimeline([c1], '2025-01-05', defaultSettings)).toBeNull();
      expect(
        overallTimeline([], '2025-01-05', { ...defaultSettings, overallDeadline: '2025-02-01' })
      ).toBeNull();
    });

    it('clamps expected progress to 1 once the overall deadline has passed', () => {
      const c1 = createCourse({ startDate: '2025-01-01', deadline: '2025-01-31' });
      const settings = { ...defaultSettings, overallDeadline: '2025-01-10' };
      const result = overallTimeline([c1], '2025-02-01', settings);
      expect(result!.expectedProgress).toBe(1);
      expect(result!.daysLeft).toBe(0);
    });
  });

  describe('WARN_HOURS_PER_DAY', () => {
    it('is 6', () => {
      expect(WARN_HOURS_PER_DAY).toBe(6);
    });
  });
});