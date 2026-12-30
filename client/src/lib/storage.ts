import type { AppData } from '@shared/types';

/** Default empty app data */
export function createEmptyAppData(): AppData {
  return {
    version: 1,
    settings: {
      dailyGoalHours: 3,
      overallDeadline: null,
      studyMultiplier: 1.5,
    },
    courses: [],
    optionalTasks: [],
  };
}
