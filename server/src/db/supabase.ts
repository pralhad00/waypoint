import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AppData, Course, OptionalTask, Settings, Topic } from '../../../shared/types';
import type {
  CoursePatch,
  Database,
  OptionalTaskPatch,
  SettingsPatch,
  TopicPatch,
} from './types';

interface SettingsRow {
  id: number;
  daily_goal_hours: number;
  overall_deadline: string | null;
  study_multiplier: number;
}

interface CourseRow {
  id: string;
  name: string;
  playlist_id: string | null;
  playlist_url: string | null;
  position: number;
  start_date: string;
  deadline: string;
}

interface TopicRow {
  id: string;
  course_id: string;
  position: number;
  video_id: string | null;
  original_title: string;
  title: string;
  description: string;
  duration_seconds: number;
  completed_at: string | null;
  not_today_date: string | null;
  ai: unknown;
  must_know: unknown;
  tasks: unknown;
}

interface OptionalRow {
  id: string;
  text: string;
  estimated_minutes: number | null;
  done: boolean;
  position: number;
}

interface PostgrestErrorLike {
  message: string;
}

interface SingleResponse<T> {
  data: T | null;
  error: PostgrestErrorLike | null;
}

function unwrap<T>(res: SingleResponse<T>, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data as T;
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

function toSettings(row: SettingsRow): Settings {
  return {
    dailyGoalHours: row.daily_goal_hours,
    overallDeadline: row.overall_deadline,
    studyMultiplier: row.study_multiplier,
  };
}

function toTopic(row: TopicRow): Topic {
  return {
    id: row.id,
    videoId: row.video_id,
    originalTitle: row.original_title,
    title: row.title,
    description: row.description,
    durationSeconds: row.duration_seconds,
    completedAt: row.completed_at as Topic['completedAt'],
    notTodayDate: row.not_today_date as Topic['notTodayDate'],
    ai: parseJson<Topic['ai']>(row.ai, { status: 'pending' }),
    mustKnow: parseJson<Topic['mustKnow']>(row.must_know, []),
    tasks: parseJson<Topic['tasks']>(row.tasks, []),
  };
}

function toCourse(row: CourseRow, topics: Topic[] = []): Course {
  return {
    id: row.id,
    name: row.name,
    playlistId: row.playlist_id,
    playlistUrl: row.playlist_url,
    order: row.position,
    startDate: row.start_date as Course['startDate'],
    deadline: row.deadline as Course['deadline'],
    topics,
  };
}

function toOptional(row: OptionalRow): OptionalTask {
  return {
    id: row.id,
    text: row.text,
    ...(row.estimated_minutes !== null ? { estimatedMinutes: row.estimated_minutes } : {}),
    done: row.done,
  };
}

function topicToRow(courseId: string, topic: Topic, position: number): Record<string, unknown> {
  return {
    id: topic.id,
    course_id: courseId,
    position,
    video_id: topic.videoId,
    original_title: topic.originalTitle,
    title: topic.title,
    description: topic.description,
    duration_seconds: topic.durationSeconds,
    completed_at: topic.completedAt,
    not_today_date: topic.notTodayDate,
    ai: topic.ai,
    must_know: topic.mustKnow,
    tasks: topic.tasks,
  };
}

const REQUIRED_TABLES = ['settings', 'courses', 'topics', 'optional_tasks'] as const;

export function createSupabaseAdapter(url: string, serviceRoleKey: string): SupabaseAdapter {
  const client = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return new SupabaseAdapter(client);
}

export class SupabaseAdapter implements Database {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async ping(): Promise<void> {
    const res = await this.client.from('settings').select('id').limit(1);
    if (res.error) throw new Error(`Supabase: ${res.error.message}`);
  }

  async migrate(): Promise<void> {
    for (const table of REQUIRED_TABLES) {
      const res = await this.client.from(table).select('*').limit(1);
      if (res.error) {
        throw new Error(
          `Supabase schema is missing or incomplete (table "${table}"). ` +
            `Run the schema SQL from GET /api/v1/setup/supabase/schema in the Supabase SQL editor. ` +
            `Detail: ${res.error.message}`
        );
      }
    }
  }

  async close(): Promise<void> {
    // Supabase REST keeps no connection open.
  }

  async getState(): Promise<AppData> {
    const [settingsRes, coursesRes, topicsRes, optionalRes] = await Promise.all([
      this.client.from('settings').select('*').eq('id', 1).maybeSingle(),
      this.client.from('courses').select('*').order('position', { ascending: true }).order('id', { ascending: true }),
      this.client
        .from('topics')
        .select('*')
        .order('course_id', { ascending: true })
        .order('position', { ascending: true })
        .order('id', { ascending: true }),
      this.client
        .from('optional_tasks')
        .select('*')
        .order('position', { ascending: true })
        .order('id', { ascending: true }),
    ]);

    const settingsRow = unwrap<SettingsRow | null>(settingsRes, 'Read settings');
    const courseRows = unwrap<CourseRow[] | null>(coursesRes, 'Read courses') ?? [];
    const topicRows = unwrap<TopicRow[] | null>(topicsRes, 'Read topics') ?? [];
    const optionalRows = unwrap<OptionalRow[] | null>(optionalRes, 'Read optional tasks') ?? [];

    const topicsByCourse = new Map<string, Topic[]>();
    for (const row of topicRows) {
      const list = topicsByCourse.get(row.course_id) ?? [];
      list.push(toTopic(row));
      topicsByCourse.set(row.course_id, list);
    }

    return {
      version: 1,
      settings: settingsRow
        ? toSettings(settingsRow)
        : { dailyGoalHours: 3, overallDeadline: null, studyMultiplier: 1.5 },
      courses: courseRows.map((row) => toCourse(row, topicsByCourse.get(row.id) ?? [])),
      optionalTasks: optionalRows.map(toOptional),
    };
  }

  // shortcut: Supabase REST has no multi-request transaction, so replaceAll is a
  // sequence of delete/insert calls; a failure mid-way can leave partial data.
  // Upgrade: wrap in a Postgres RPC function when atomic copy becomes mandatory.
  async replaceAll(data: AppData): Promise<void> {
    for (const table of ['topics', 'courses', 'optional_tasks']) {
      await this.check(this.client.from(table).delete().neq('id', ''), `Clear ${table}`);
    }
    await this.check(this.client.from('settings').delete().eq('id', 1), 'Clear settings');

    await this.check(
      this.client.from('settings').insert({
        id: 1,
        daily_goal_hours: data.settings.dailyGoalHours,
        overall_deadline: data.settings.overallDeadline,
        study_multiplier: data.settings.studyMultiplier,
      }),
      'Insert settings'
    );

    if (data.courses.length > 0) {
      await this.check(
        this.client.from('courses').insert(
          data.courses.map((course, index) => ({
            id: course.id,
            name: course.name,
            playlist_id: course.playlistId,
            playlist_url: course.playlistUrl,
            position: index,
            start_date: course.startDate,
            deadline: course.deadline,
          }))
        ),
        'Insert courses'
      );
      const topicRows = data.courses.flatMap((course) =>
        course.topics.map((topic, index) => topicToRow(course.id, topic, index))
      );
      if (topicRows.length > 0) {
        // Insert in chunks to stay below request payload limits on large playlists.
        for (let i = 0; i < topicRows.length; i += 200) {
          await this.check(this.client.from('topics').insert(topicRows.slice(i, i + 200)), 'Insert topics');
        }
      }
    }
    if (data.optionalTasks.length > 0) {
      await this.check(
        this.client.from('optional_tasks').insert(
          data.optionalTasks.map((task, index) => ({
            id: task.id,
            text: task.text,
            estimated_minutes: task.estimatedMinutes ?? null,
            done: task.done,
            position: index,
          }))
        ),
        'Insert optional tasks'
      );
    }
  }

  private async check(
    // Supabase query builders are thenable; awaiting them yields { error }.
    query: PromiseLike<{ error: PostgrestErrorLike | null }>,
    what: string
  ): Promise<void> {
    const res = await query;
    if (res.error) throw new Error(`${what}: ${res.error.message}`);
  }

  async updateSettings(patch: SettingsPatch): Promise<Settings> {
    const rowPatch: Record<string, unknown> = {};
    if (patch.dailyGoalHours !== undefined) rowPatch.daily_goal_hours = patch.dailyGoalHours;
    if (patch.overallDeadline !== undefined) rowPatch.overall_deadline = patch.overallDeadline;
    if (patch.studyMultiplier !== undefined) rowPatch.study_multiplier = patch.studyMultiplier;

    const existingRes = await this.client.from('settings').select('*').eq('id', 1).maybeSingle();
    const existing = unwrap<SettingsRow | null>(existingRes, 'Read settings');
    if (Object.keys(rowPatch).length === 0) {
      if (!existing) throw new Error('Settings row is missing.');
      return toSettings(existing);
    }
    const updatedRes = await this.client
      .from('settings')
      .update(rowPatch)
      .eq('id', 1)
      .select('*')
      .maybeSingle();
    const updated = unwrap<SettingsRow | null>(updatedRes, 'Update settings');
    if (!updated) throw new Error('Settings row is missing.');
    return toSettings(updated);
  }

  async insertCourse(course: Course): Promise<void> {
    await this.check(
      this.client.from('courses').insert({
        id: course.id,
        name: course.name,
        playlist_id: course.playlistId,
        playlist_url: course.playlistUrl,
        position: course.order,
        start_date: course.startDate,
        deadline: course.deadline,
      }),
      'Insert course'
    );
    if (course.topics.length > 0) {
      try {
        await this.check(
          this.client
            .from('topics')
            .insert(course.topics.map((topic, index) => topicToRow(course.id, topic, index))),
          'Insert topics'
        );
      } catch (err) {
        // Best-effort rollback of the parent course row.
        await this.client.from('topics').delete().eq('course_id', course.id);
        await this.client.from('courses').delete().eq('id', course.id);
        throw err;
      }
    }
  }

  private async getCourse(id: string): Promise<Course | null> {
    const courseRes = await this.client.from('courses').select('*').eq('id', id).maybeSingle();
    const course = unwrap<CourseRow | null>(courseRes, 'Read course');
    if (!course) return null;
    const topicsRes = await this.client
      .from('topics')
      .select('*')
      .eq('course_id', id)
      .order('position', { ascending: true })
      .order('id', { ascending: true });
    const topicRows = unwrap<TopicRow[] | null>(topicsRes, 'Read course topics') ?? [];
    return toCourse(course, topicRows.map(toTopic));
  }

  async updateCourse(id: string, patch: CoursePatch): Promise<Course | null> {
    const mapping: Record<string, string> = {
      name: 'name',
      playlistId: 'playlist_id',
      playlistUrl: 'playlist_url',
      order: 'position',
      startDate: 'start_date',
      deadline: 'deadline',
    };
    const rowPatch: Record<string, unknown> = {};
    for (const [key, column] of Object.entries(mapping)) {
      const value = patch[key as keyof CoursePatch];
      if (value !== undefined) rowPatch[column] = value;
    }
    if (Object.keys(rowPatch).length > 0) {
      const res = await this.client
        .from('courses')
        .update(rowPatch)
        .eq('id', id)
        .select('id')
        .maybeSingle();
      const updated = unwrap<{ id: string } | null>(res, 'Update course');
      if (!updated) return null;
    }
    return this.getCourse(id);
  }

  async deleteCourse(id: string): Promise<void> {
    await this.check(this.client.from('topics').delete().eq('course_id', id), 'Delete course topics');
    await this.check(this.client.from('courses').delete().eq('id', id), 'Delete course');
  }

  async reorderCourses(ids: string[]): Promise<void> {
    for (const [index, id] of ids.entries()) {
      await this.check(
        this.client.from('courses').update({ position: index }).eq('id', id),
        'Reorder courses'
      );
    }
  }

  async insertTopic(courseId: string, topic: Topic): Promise<void> {
    const posRes = await this.client.from('topics').select('position').eq('course_id', courseId);
    const rows = unwrap<Array<{ position: number }> | null>(posRes, 'Read topic positions') ?? [];
    const next = rows.reduce((max, row) => Math.max(max, Number(row.position)), -1) + 1;
    await this.check(
      this.client.from('topics').insert(topicToRow(courseId, topic, next)),
      'Insert topic'
    );
  }

  async updateTopic(id: string, patch: TopicPatch): Promise<Topic | null> {
    const textMapping: Record<string, string> = {
      videoId: 'video_id',
      originalTitle: 'original_title',
      title: 'title',
      description: 'description',
      durationSeconds: 'duration_seconds',
      completedAt: 'completed_at',
      notTodayDate: 'not_today_date',
    };
    const jsonMapping: Record<string, string> = {
      ai: 'ai',
      mustKnow: 'must_know',
      tasks: 'tasks',
    };
    const rowPatch: Record<string, unknown> = {};
    for (const [key, column] of Object.entries(textMapping)) {
      const value = patch[key as keyof TopicPatch];
      if (value !== undefined) rowPatch[column] = value;
    }
    for (const [key, column] of Object.entries(jsonMapping)) {
      const value = patch[key as keyof TopicPatch];
      if (value !== undefined) rowPatch[column] = value;
    }

    if (Object.keys(rowPatch).length === 0) {
      const found = await this.client.from('topics').select('*').eq('id', id).maybeSingle();
      const row = unwrap<TopicRow | null>(found, 'Read topic');
      return row ? toTopic(row) : null;
    }
    const res = await this.client.from('topics').update(rowPatch).eq('id', id).select('*').maybeSingle();
    const row = unwrap<TopicRow | null>(res, 'Update topic');
    return row ? toTopic(row) : null;
  }

  async deleteTopic(id: string): Promise<void> {
    await this.check(this.client.from('topics').delete().eq('id', id), 'Delete topic');
  }

  private async nextPosition(table: 'optional_tasks'): Promise<number> {
    const res = await this.client.from(table).select('position');
    const rows = unwrap<Array<{ position: number }> | null>(res, `Read ${table} positions`) ?? [];
    return rows.reduce((max, row) => Math.max(max, Number(row.position)), -1) + 1;
  }

  async insertOptionalTask(task: OptionalTask): Promise<void> {
    const position = await this.nextPosition('optional_tasks');
    await this.check(
      this.client.from('optional_tasks').insert({
        id: task.id,
        text: task.text,
        estimated_minutes: task.estimatedMinutes ?? null,
        done: task.done,
        position,
      }),
      'Insert optional task'
    );
  }

  async updateOptionalTask(id: string, patch: OptionalTaskPatch): Promise<OptionalTask | null> {
    const rowPatch: Record<string, unknown> = {};
    if (patch.text !== undefined) rowPatch.text = patch.text;
    if (patch.estimatedMinutes !== undefined) rowPatch.estimated_minutes = patch.estimatedMinutes ?? null;
    if (patch.done !== undefined) rowPatch.done = patch.done;

    if (Object.keys(rowPatch).length === 0) {
      const found = await this.client.from('optional_tasks').select('*').eq('id', id).maybeSingle();
      const row = unwrap<OptionalRow | null>(found, 'Read optional task');
      return row ? toOptional(row) : null;
    }
    const res = await this.client
      .from('optional_tasks')
      .update(rowPatch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    const row = unwrap<OptionalRow | null>(res, 'Update optional task');
    return row ? toOptional(row) : null;
  }

  async deleteOptionalTask(id: string): Promise<void> {
    await this.check(this.client.from('optional_tasks').delete().eq('id', id), 'Delete optional task');
  }
}
