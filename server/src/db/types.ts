import type { AppData, Course, OptionalTask, Settings, Topic } from '../../../shared/types';

export type SettingsPatch = Partial<Settings>;
export type CoursePatch = Partial<
  Pick<Course, 'name' | 'playlistId' | 'playlistUrl' | 'order' | 'startDate' | 'deadline'>
>;
export type TopicPatch = Partial<Omit<Topic, 'id'>>;
export type OptionalTaskPatch = Partial<Omit<OptionalTask, 'id'>>;

/**
 * Storage contract shared by the local Postgres adapter and the Supabase adapter.
 * One contract test suite runs against both.
 */
export interface Database {
  /** Throws when the database cannot be reached. */
  ping(): Promise<void>;
  /** Applies pending migrations. Idempotent. */
  migrate(): Promise<void>;
  close(): Promise<void>;

  /** Full ordered snapshot. */
  getState(): Promise<AppData>;
  /** Replaces everything in one transaction. */
  replaceAll(data: AppData): Promise<void>;

  updateSettings(patch: SettingsPatch): Promise<Settings>;

  /** Inserts a course and all of its topics. */
  insertCourse(course: Course): Promise<void>;
  updateCourse(id: string, patch: CoursePatch): Promise<Course | null>;
  deleteCourse(id: string): Promise<void>;
  reorderCourses(ids: string[]): Promise<void>;

  /** Appends the topic at the end of its course. */
  insertTopic(courseId: string, topic: Topic): Promise<void>;
  updateTopic(id: string, patch: TopicPatch): Promise<Topic | null>;
  deleteTopic(id: string): Promise<void>;

  insertOptionalTask(task: OptionalTask): Promise<void>;
  updateOptionalTask(id: string, patch: OptionalTaskPatch): Promise<OptionalTask | null>;
  deleteOptionalTask(id: string): Promise<void>;
}
