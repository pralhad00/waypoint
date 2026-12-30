import type { AppData, Topic } from '../../shared/types';

export function emptyData(): AppData {
  return {
    version: 1,
    settings: { dailyGoalHours: 3, overallDeadline: null, studyMultiplier: 1.5 },
    courses: [],
    optionalTasks: [],
  };
}

const topic = (overrides: Partial<Topic>): Topic => ({
  id: 'topic',
  videoId: 'vid',
  originalTitle: 'Original title',
  title: 'Clean title',
  description: 'Description',
  durationSeconds: 3600,
  completedAt: null,
  notTodayDate: null,
  mustKnow: [{ id: 'mk1', text: 'Keyword', needsReview: false }],
  ai: { status: 'done' },
  tasks: [{ id: 'task1', text: 'Practice', estimatedMinutes: 30, completedAt: null }],
  ...overrides,
});

export function sampleData(): AppData {
  return {
    version: 1,
    settings: { dailyGoalHours: 2.5, overallDeadline: '2025-06-30', studyMultiplier: 1.5 },
    courses: [
      {
        id: 'c1',
        name: 'Course 1',
        playlistId: 'PL1',
        playlistUrl: 'https://youtube.com/playlist?list=PL1',
        order: 0,
        startDate: '2025-01-01',
        deadline: '2025-03-01',
        topics: [
          topic({ id: 't1' }),
          topic({
            id: 't2',
            videoId: null,
            completedAt: '2025-01-10T10:00:00.000Z',
            notTodayDate: '2025-01-11',
            ai: { status: 'failed', error: 'boom' },
            mustKnow: [],
            tasks: [
              { id: 'task2', text: 'Second', estimatedMinutes: 45, completedAt: '2025-01-10T11:00:00.000Z' },
            ],
          }),
        ],
      },
      {
        id: 'c2',
        name: 'Course 2',
        playlistId: null,
        playlistUrl: null,
        order: 1,
        startDate: '2025-03-02',
        deadline: '2025-05-01',
        topics: [
          topic({
            id: 't3',
            durationSeconds: 0,
            originalTitle: 'Manual',
            title: 'Manual',
            description: '',
            ai: { status: 'pending' },
            mustKnow: [],
            tasks: [],
          }),
        ],
      },
    ],
    optionalTasks: [
      { id: 'o1', text: 'Read', estimatedMinutes: 20, done: false },
      { id: 'o2', text: 'Watch', done: true },
    ],
  };
}
