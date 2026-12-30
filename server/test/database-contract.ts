import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppData, Topic } from '../../shared/types';
import type { Database } from '../src/db/types';
import { emptyData, sampleData } from './fixtures';

/** The same suite runs against PgAdapter and SupabaseAdapter. */
export function runDatabaseContract(createDb: () => Database | Promise<Database>): void {
  describe('Database contract', () => {
    let db: Database;

    beforeEach(async () => {
      db = await createDb();
      await db.migrate();
      await db.replaceAll(emptyData());
    });

    afterEach(async () => {
      await db.close();
    });

    it('starts empty after replaceAll(emptyData)', async () => {
      expect(await db.getState()).toEqual(emptyData());
    });

    it('round-trips a full dataset, including empty/missing optional fields', async () => {
      const data = sampleData();
      await db.replaceAll(data);
      expect(await db.getState()).toEqual(data);
    });

    it('replaceAll clears previous data', async () => {
      await db.replaceAll(sampleData());
      const next: AppData = {
        ...emptyData(),
        settings: { dailyGoalHours: 5, overallDeadline: null, studyMultiplier: 2 },
      };
      await db.replaceAll(next);
      expect(await db.getState()).toEqual(next);
    });

    it('updates settings partially and returns the merged settings', async () => {
      const step1 = await db.updateSettings({ dailyGoalHours: 4 });
      expect(step1).toEqual({ ...emptyData().settings, dailyGoalHours: 4 });
      const step2 = await db.updateSettings({ overallDeadline: '2025-12-31' });
      expect(step2).toEqual({ dailyGoalHours: 4, overallDeadline: '2025-12-31', studyMultiplier: 1.5 });
      expect((await db.getState()).settings).toEqual(step2);
    });

    it('inserts, updates, reorders and deletes courses', async () => {
      await db.replaceAll(sampleData());
      const newTopic: Topic = {
        id: 't4',
        videoId: null,
        originalTitle: 'New',
        title: 'New',
        description: '',
        durationSeconds: 600,
        completedAt: null,
        notTodayDate: null,
        mustKnow: [],
        ai: { status: 'pending' },
        tasks: [],
      };
      await db.insertCourse({
        id: 'c3',
        name: 'Course 3',
        playlistId: null,
        playlistUrl: null,
        order: 2,
        startDate: '2025-05-02',
        deadline: '2025-06-01',
        topics: [newTopic],
      });

      let state = await db.getState();
      expect(state.courses.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);

      const updated = await db.updateCourse('c3', { name: 'Renamed', deadline: '2025-06-15' });
      expect(updated).toMatchObject({ id: 'c3', name: 'Renamed', deadline: '2025-06-15', topics: [newTopic] });
      expect(await db.updateCourse('missing', { name: 'x' })).toBeNull();

      await db.reorderCourses(['c3', 'c1', 'c2']);
      state = await db.getState();
      expect(state.courses.map((c) => c.id)).toEqual(['c3', 'c1', 'c2']);
      expect(state.courses.map((c) => c.order)).toEqual([0, 1, 2]);

      await db.deleteCourse('c1');
      state = await db.getState();
      expect(state.courses.map((c) => c.id)).toEqual(['c3', 'c2']);
      expect(state.courses[1].topics.map((t) => t.id)).toEqual(['t3']);
      await expect(db.deleteCourse('missing')).resolves.toBeUndefined();
    });

    it('inserts, updates and deletes topics', async () => {
      await db.replaceAll(sampleData());
      const appended: Topic = {
        id: 't9',
        videoId: 'vid9',
        originalTitle: 'Orig 9',
        title: 'Title 9',
        description: '',
        durationSeconds: 120,
        completedAt: null,
        notTodayDate: null,
        mustKnow: [],
        ai: { status: 'pending' },
        tasks: [],
      };
      await db.insertTopic('c1', appended);
      let state = await db.getState();
      expect(state.courses[0].topics.map((t) => t.id)).toEqual(['t1', 't2', 't9']);

      const updated = await db.updateTopic('t9', {
        title: 'New title',
        completedAt: '2025-02-02T00:00:00.000Z',
        notTodayDate: '2025-02-03',
        ai: { status: 'failed', error: 'nope' },
        mustKnow: [{ id: 'mk9', text: 'Idea', needsReview: true }],
        tasks: [{ id: 'task9', text: 'Do', estimatedMinutes: 15, completedAt: null }],
      });
      expect(updated).toEqual({
        ...appended,
        title: 'New title',
        completedAt: '2025-02-02T00:00:00.000Z',
        notTodayDate: '2025-02-03',
        ai: { status: 'failed', error: 'nope' },
        mustKnow: [{ id: 'mk9', text: 'Idea', needsReview: true }],
        tasks: [{ id: 'task9', text: 'Do', estimatedMinutes: 15, completedAt: null }],
      });
      expect(await db.updateTopic('missing', { title: 'x' })).toBeNull();

      await db.deleteTopic('t9');
      state = await db.getState();
      expect(state.courses[0].topics.map((t) => t.id)).toEqual(['t1', 't2']);
      await expect(db.deleteTopic('missing')).resolves.toBeUndefined();
    });

    it('manages optional tasks', async () => {
      await db.insertOptionalTask({ id: 'o1', text: 'Read', estimatedMinutes: 20, done: false });
      await db.insertOptionalTask({ id: 'o2', text: 'Watch', done: true });

      let state = await db.getState();
      expect(state.optionalTasks).toEqual([
        { id: 'o1', text: 'Read', estimatedMinutes: 20, done: false },
        { id: 'o2', text: 'Watch', done: true },
      ]);

      const updated = await db.updateOptionalTask('o1', { done: true, estimatedMinutes: 45 });
      expect(updated).toEqual({ id: 'o1', text: 'Read', estimatedMinutes: 45, done: true });
      expect(await db.updateOptionalTask('missing', { done: true })).toBeNull();

      await db.deleteOptionalTask('o2');
      state = await db.getState();
      expect(state.optionalTasks).toEqual([{ id: 'o1', text: 'Read', estimatedMinutes: 45, done: true }]);
      await expect(db.deleteOptionalTask('missing')).resolves.toBeUndefined();
    });
  });
}
