import type { AppData } from '../../../shared/types';
import type { Database } from './types';

export interface CopyCounts {
  courses: number;
  topics: number;
  optionalTasks: number;
}

export function countData(data: AppData): CopyCounts {
  return {
    courses: data.courses.length,
    topics: data.courses.reduce((sum, course) => sum + course.topics.length, 0),
    optionalTasks: data.optionalTasks.length,
  };
}

/** Replaces everything on target with a snapshot of source. */
export async function copyData(
  source: Database,
  target: Database
): Promise<{ data: AppData; counts: CopyCounts }> {
  const data = await source.getState();
  await target.migrate();
  await target.replaceAll(data);
  return { data, counts: countData(data) };
}
