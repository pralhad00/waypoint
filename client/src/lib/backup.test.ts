import { describe, it, expect } from 'vitest';
import { parseBackup } from './backup';
import type { Settings } from '@shared/types';

const settings: Settings = { dailyGoalHours: 3, overallDeadline: null, studyMultiplier: 1.5 };

describe('parseBackup', () => {
  it('accepts a plain AppData backup and fills safe defaults', () => {
    const data = parseBackup(
      JSON.stringify({
        version: 1,
        settings: { dailyGoalHours: 2, overallDeadline: '2025-02-01', studyMultiplier: 1.5 },
        courses: [
          {
            name: 'Course',
            startDate: '2025-01-01',
            deadline: '2025-01-20',
            topics: [
              {
                title: 'T',
                durationSeconds: 600,
                ai: { status: 'loading' },
                tasks: [{ text: 'Task', estimatedMinutes: 15 }, { text: '' }, null],
              },
            ],
          },
        ],
      }),
      settings
    );
    expect(data.settings).toEqual({ dailyGoalHours: 2, overallDeadline: '2025-02-01', studyMultiplier: 1.5 });
    expect(data.courses).toHaveLength(1);
    expect(data.courses[0].topics).toHaveLength(1);
    expect(data.courses[0].topics[0].ai.status).toBe('pending');
    expect(data.courses[0].topics[0].tasks).toHaveLength(1);
    expect(data.courses[0].topics[0].tasks[0]).toMatchObject({ text: 'Task', estimatedMinutes: 15, completedAt: null });
    expect(data.optionalTasks).toEqual([]);
  });

  it('ignores legacy restDays from older backups', () => {
    const data = parseBackup(
      JSON.stringify({
        version: 1,
        courses: [],
        restDays: [{ id: 'r1', start: '2025-01-05', end: '2025-01-06' }],
      }),
      settings
    );
    expect(data).not.toHaveProperty('restDays');
    expect(data.courses).toEqual([]);
  });

  it('unwraps the zustand-persist wrapper', () => {
    const data = parseBackup(
      JSON.stringify({ state: { version: 1, courses: [], optionalTasks: [] }, version: 1 }),
      settings
    );
    expect(data.courses).toEqual([]);
    expect(data.settings).toEqual(settings);
  });

  it('rejects junk and wrong versions with a user-facing message', () => {
    expect(() => parseBackup('not json', settings)).toThrow(/valid Waypoint JSON/);
    expect(() => parseBackup('{"version":1,"courses":[null]}', settings)).toThrow(/invalid course data/);
    expect(() => parseBackup('{"version":1,"courses":[{"topics":[null]}]}', settings)).toThrow(/invalid course data/);
    expect(() => parseBackup('{"version":2,"courses":[]}', settings)).toThrow(/version 1/);
    expect(() => parseBackup('[]', settings)).toThrow(/no course data/);
  });
});
