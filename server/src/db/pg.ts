import { Pool, type ClientConfig, type PoolClient } from 'pg';
import type { AppData, Course, OptionalTask, Settings, Topic } from '../../../shared/types';
import type { LocalConfig } from '../config';
import { runMigrations } from './migrate';
import type {
  CoursePatch,
  Database,
  OptionalTaskPatch,
  SettingsPatch,
  TopicPatch,
} from './types';

interface SettingsRow {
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
  ai: Topic['ai'];
  must_know: Topic['mustKnow'];
  tasks: Topic['tasks'];
}

interface OptionalRow {
  id: string;
  text: string;
  estimated_minutes: number | null;
  done: boolean;
  position: number;
}

export function pgConfigForLocal(local: LocalConfig): ClientConfig {
  return {
    host: '127.0.0.1',
    port: local.port,
    user: 'postgres',
    password: local.password,
    database: local.name,
  };
}

function toSettings(row: SettingsRow): Settings {
  return {
    dailyGoalHours: row.daily_goal_hours,
    overallDeadline: row.overall_deadline,
    studyMultiplier: row.study_multiplier,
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
    ai: row.ai ?? { status: 'pending' },
    mustKnow: Array.isArray(row.must_know) ? row.must_know : [],
    tasks: Array.isArray(row.tasks) ? row.tasks : [],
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

async function insertTopicRow(
  client: PoolClient,
  courseId: string,
  topic: Topic,
  position: number
): Promise<void> {
  await client.query(
    `INSERT INTO topics (
       id, course_id, position, video_id, original_title, title, description,
       duration_seconds, completed_at, not_today_date, ai, must_know, tasks
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      topic.id,
      courseId,
      position,
      topic.videoId,
      topic.originalTitle,
      topic.title,
      topic.description,
      topic.durationSeconds,
      topic.completedAt,
      topic.notTodayDate,
      JSON.stringify(topic.ai),
      JSON.stringify(topic.mustKnow),
      JSON.stringify(topic.tasks),
    ]
  );
}

export class PgAdapter implements Database {
  private readonly pool: Pool;

  constructor(config: string | ClientConfig) {
    this.pool = new Pool(typeof config === 'string' ? { connectionString: config } : config);
  }

  async ping(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  async migrate(): Promise<void> {
    await runMigrations(this.pool);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async getState(): Promise<AppData> {
    const [settingsRes, coursesRes, topicsRes, optionalRes] = await Promise.all([
      this.pool.query<SettingsRow>('SELECT daily_goal_hours, overall_deadline, study_multiplier FROM settings WHERE id = 1'),
      this.pool.query<CourseRow>('SELECT * FROM courses ORDER BY position, id'),
      this.pool.query<TopicRow>('SELECT * FROM topics ORDER BY course_id, position, id'),
      this.pool.query<OptionalRow>('SELECT id, text, estimated_minutes, done, position FROM optional_tasks ORDER BY position, id'),
    ]);

    const topicsByCourse = new Map<string, Topic[]>();
    for (const row of topicsRes.rows) {
      const list = topicsByCourse.get(row.course_id) ?? [];
      list.push(toTopic(row));
      topicsByCourse.set(row.course_id, list);
    }

    return {
      version: 1,
      settings: settingsRes.rows[0]
        ? toSettings(settingsRes.rows[0])
        : { dailyGoalHours: 3, overallDeadline: null, studyMultiplier: 1.5 },
      courses: coursesRes.rows.map((row) => toCourse(row, topicsByCourse.get(row.id) ?? [])),
      optionalTasks: optionalRes.rows.map(toOptional),
    };
  }

  async replaceAll(data: AppData): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM topics');
      await client.query('DELETE FROM courses');
      await client.query('DELETE FROM optional_tasks');
      await client.query('DELETE FROM settings');

      await client.query(
        `INSERT INTO settings (id, daily_goal_hours, overall_deadline, study_multiplier)
         VALUES (1, $1, $2, $3)`,
        [data.settings.dailyGoalHours, data.settings.overallDeadline, data.settings.studyMultiplier]
      );
      for (const [courseIndex, course] of data.courses.entries()) {
        await client.query(
          `INSERT INTO courses (id, name, playlist_id, playlist_url, position, start_date, deadline)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [course.id, course.name, course.playlistId, course.playlistUrl, courseIndex, course.startDate, course.deadline]
        );
        for (const [topicIndex, topic] of course.topics.entries()) {
          await insertTopicRow(client, course.id, topic, topicIndex);
        }
      }
      for (const [index, task] of data.optionalTasks.entries()) {
        await client.query(
          'INSERT INTO optional_tasks (id, text, estimated_minutes, done, position) VALUES ($1,$2,$3,$4,$5)',
          [task.id, task.text, task.estimatedMinutes ?? null, task.done, index]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async updateSettings(patch: SettingsPatch): Promise<Settings> {
    const sets: string[] = [];
    const values: unknown[] = [];
    const add = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };
    if (patch.dailyGoalHours !== undefined) add('daily_goal_hours', patch.dailyGoalHours);
    if (patch.overallDeadline !== undefined) add('overall_deadline', patch.overallDeadline);
    if (patch.studyMultiplier !== undefined) add('study_multiplier', patch.studyMultiplier);

    if (sets.length === 0) {
      const res = await this.pool.query<SettingsRow>(
        'SELECT daily_goal_hours, overall_deadline, study_multiplier FROM settings WHERE id = 1'
      );
      const row = res.rows[0];
      return row ? toSettings(row) : { dailyGoalHours: 3, overallDeadline: null, studyMultiplier: 1.5 };
    }

    const res = await this.pool.query<SettingsRow>(
      `UPDATE settings SET ${sets.join(', ')} WHERE id = 1
       RETURNING daily_goal_hours, overall_deadline, study_multiplier`,
      values
    );
    return toSettings(res.rows[0]);
  }

  async insertCourse(course: Course): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO courses (id, name, playlist_id, playlist_url, position, start_date, deadline)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [course.id, course.name, course.playlistId, course.playlistUrl, course.order, course.startDate, course.deadline]
      );
      for (const [index, topic] of course.topics.entries()) {
        await insertTopicRow(client, course.id, topic, index);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  private async getCourse(id: string): Promise<Course | null> {
    const courseRes = await this.pool.query<CourseRow>('SELECT * FROM courses WHERE id = $1', [id]);
    const course = courseRes.rows[0];
    if (!course) return null;
    const topicRes = await this.pool.query<TopicRow>(
      'SELECT * FROM topics WHERE course_id = $1 ORDER BY position, id',
      [id]
    );
    return toCourse(course, topicRes.rows.map(toTopic));
  }

  async updateCourse(id: string, patch: CoursePatch): Promise<Course | null> {
    const columns: Record<string, string> = {
      name: 'name',
      playlistId: 'playlist_id',
      playlistUrl: 'playlist_url',
      order: 'position',
      startDate: 'start_date',
      deadline: 'deadline',
    };
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [key, column] of Object.entries(columns)) {
      const value = patch[key as keyof CoursePatch];
      if (value === undefined) continue;
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    }
    if (sets.length > 0) {
      values.push(id);
      await this.pool.query(`UPDATE courses SET ${sets.join(', ')} WHERE id = $${values.length}`, values);
    }
    return this.getCourse(id);
  }

  async deleteCourse(id: string): Promise<void> {
    await this.pool.query('DELETE FROM courses WHERE id = $1', [id]);
  }

  async reorderCourses(ids: string[]): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      for (const [index, id] of ids.entries()) {
        await client.query('UPDATE courses SET position = $1 WHERE id = $2', [index, id]);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async insertTopic(courseId: string, topic: Topic): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const posRes = await client.query<{ pos: number }>(
        'SELECT COALESCE(MAX(position), -1) + 1 AS pos FROM topics WHERE course_id = $1',
        [courseId]
      );
      await insertTopicRow(client, courseId, topic, posRes.rows[0].pos);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async updateTopic(id: string, patch: TopicPatch): Promise<Topic | null> {
    const textColumns: Record<string, string> = {
      videoId: 'video_id',
      originalTitle: 'original_title',
      title: 'title',
      description: 'description',
      durationSeconds: 'duration_seconds',
      completedAt: 'completed_at',
      notTodayDate: 'not_today_date',
    };
    const jsonColumns: Record<string, string> = {
      ai: 'ai',
      mustKnow: 'must_know',
      tasks: 'tasks',
    };
    const sets: string[] = [];
    const values: unknown[] = [];

    for (const [key, column] of Object.entries(textColumns)) {
      const value = patch[key as keyof TopicPatch];
      if (value === undefined) continue;
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    }
    for (const [key, column] of Object.entries(jsonColumns)) {
      const value = patch[key as keyof TopicPatch];
      if (value === undefined) continue;
      values.push(JSON.stringify(value));
      sets.push(`${column} = $${values.length}::jsonb`);
    }

    if (sets.length === 0) {
      const found = await this.pool.query<TopicRow>('SELECT * FROM topics WHERE id = $1', [id]);
      return found.rows[0] ? toTopic(found.rows[0]) : null;
    }

    values.push(id);
    const res = await this.pool.query<TopicRow>(
      `UPDATE topics SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`,
      values
    );
    return res.rows[0] ? toTopic(res.rows[0]) : null;
  }

  async deleteTopic(id: string): Promise<void> {
    await this.pool.query('DELETE FROM topics WHERE id = $1', [id]);
  }

  async insertOptionalTask(task: OptionalTask): Promise<void> {
    await this.pool.query(
      `INSERT INTO optional_tasks (id, text, estimated_minutes, done, position)
       VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(position), -1) + 1 FROM optional_tasks))`,
      [task.id, task.text, task.estimatedMinutes ?? null, task.done]
    );
  }

  async updateOptionalTask(id: string, patch: OptionalTaskPatch): Promise<OptionalTask | null> {
    const sets: string[] = [];
    const values: unknown[] = [];
    if (patch.text !== undefined) {
      values.push(patch.text);
      sets.push(`text = $${values.length}`);
    }
    if (patch.estimatedMinutes !== undefined) {
      values.push(patch.estimatedMinutes ?? null);
      sets.push(`estimated_minutes = $${values.length}`);
    }
    if (patch.done !== undefined) {
      values.push(patch.done);
      sets.push(`done = $${values.length}`);
    }
    if (sets.length === 0) {
      const found = await this.pool.query<OptionalRow>(
        'SELECT id, text, estimated_minutes, done, position FROM optional_tasks WHERE id = $1',
        [id]
      );
      return found.rows[0] ? toOptional(found.rows[0]) : null;
    }
    values.push(id);
    const res = await this.pool.query<OptionalRow>(
      `UPDATE optional_tasks SET ${sets.join(', ')} WHERE id = $${values.length}
       RETURNING id, text, estimated_minutes, done, position`,
      values
    );
    return res.rows[0] ? toOptional(res.rows[0]) : null;
  }

  async deleteOptionalTask(id: string): Promise<void> {
    await this.pool.query('DELETE FROM optional_tasks WHERE id = $1', [id]);
  }
}
