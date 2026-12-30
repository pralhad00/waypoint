import type { SupabaseClient } from '@supabase/supabase-js';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { defaultKeys, writeConfig } from '../src/config';
import { SupabaseAdapter } from '../src/db/supabase';
import { createFakeSupabaseClient } from './fake-supabase';
import { emptyData, sampleData } from './fixtures';
import { makeTempConfig } from './helpers';

let temp: ReturnType<typeof makeTempConfig>;

beforeEach(() => {
  temp = makeTempConfig();
});

afterEach(() => {
  temp.restoreEnv();
  temp.cleanup();
});

function makeApp(seed = emptyData()) {
  const adapter = new SupabaseAdapter(createFakeSupabaseClient() as unknown as SupabaseClient);
  writeConfig({
    activeDb: 'local',
    local: { name: 'waypoint', password: 'pw', port: 5433 },
    supabase: null,
    keys: defaultKeys(),
  });
  const app = createApp({ openAdapter: async () => adapter });
  return { app, adapter, seed };
}

describe('data routes', () => {
  it('requires setup before reading or writing data', async () => {
    const res = await request(createApp()).get('/api/v1/state');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/not configured yet/i);
  });

  it('GET /state returns the full snapshot', async () => {
    const { app, adapter } = makeApp();
    await adapter.replaceAll(sampleData());
    const res = await request(app).get('/api/v1/state');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(sampleData());
  });

  it('PUT /settings updates only the given fields', async () => {
    const { app, adapter } = makeApp();
    await adapter.replaceAll(sampleData());
    const res = await request(app).put('/api/v1/settings').send({ dailyGoalHours: 4, overallDeadline: null });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ dailyGoalHours: 4, overallDeadline: null, studyMultiplier: 1.5 });
    const bad = await request(app).put('/api/v1/settings').send({ dailyGoalHours: -1 });
    expect(bad.status).toBe(400);
  });

  it('creates, edits, reorders and deletes courses', async () => {
    const { app } = makeApp();
    const created = await request(app)
      .post('/api/v1/courses')
      .send({
        id: 'c1',
        name: 'Course 1',
        playlistId: 'PL1',
        playlistUrl: null,
        startDate: '2025-01-01',
        deadline: '2025-02-01',
        topics: [
          {
            id: 't1',
            originalTitle: 'Video 1',
            title: 'Video 1',
            durationSeconds: 600,
          },
        ],
      });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ id: 'c1', order: 0, playlistId: 'PL1' });
    expect(created.body.topics[0]).toMatchObject({
      id: 't1',
      videoId: null,
      description: '',
      completedAt: null,
      notTodayDate: null,
      mustKnow: [],
      ai: { status: 'pending' },
      tasks: [],
    });

    const second = await request(app)
      .post('/api/v1/courses')
      .send({ id: 'c2', name: 'Course 2', startDate: '2025-02-02', deadline: '2025-03-01' });
    expect(second.status).toBe(201);
    expect(second.body.order).toBe(1);
    expect(second.body.topics).toEqual([]);

    const patched = await request(app).patch('/api/v1/courses/c1').send({ name: 'Renamed', deadline: '2025-02-15' });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ name: 'Renamed', deadline: '2025-02-15' });
    expect((await request(app).patch('/api/v1/courses/nope').send({ name: 'x' })).status).toBe(404);

    const reordered = await request(app).post('/api/v1/courses/reorder').send({ ids: ['c2', 'c1'] });
    expect(reordered.status).toBe(200);
    const state = await request(app).get('/api/v1/state');
    expect(state.body.courses.map((c: { id: string }) => c.id)).toEqual(['c2', 'c1']);

    await request(app).delete('/api/v1/courses/c1');
    const after = await request(app).get('/api/v1/state');
    expect(after.body.courses.map((c: { id: string }) => c.id)).toEqual(['c2']);
  });

  it('manages topics, completion, must-know items and tasks', async () => {
    const { app, adapter } = makeApp();
    await adapter.replaceAll(sampleData());

    const added = await request(app)
      .post('/api/v1/courses/c1/topics')
      .send({ id: 't4', originalTitle: 'Manual', title: 'Manual', durationSeconds: 300 });
    expect(added.status).toBe(201);
    expect(added.body.id).toBe('t4');
    const missingCourse = await request(app)
      .post('/api/v1/courses/nope/topics')
      .send({ originalTitle: 'x', title: 'x' });
    expect(missingCourse.status).toBe(404);

    const renamed = await request(app).patch('/api/v1/topics/t1').send({ title: 'Renamed' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.title).toBe('Renamed');

    const completed = await request(app)
      .post('/api/v1/topics/t1/complete')
      .send({ completedAt: '2025-02-02T00:00:00.000Z' });
    expect(completed.body.completedAt).toBe('2025-02-02T00:00:00.000Z');
    const auto = await request(app).post('/api/v1/topics/t1/complete');
    expect(auto.body.completedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const uncompleted = await request(app).post('/api/v1/topics/t1/uncomplete');
    expect(uncompleted.body.completedAt).toBeNull();

    const skipped = await request(app).post('/api/v1/topics/t1/not-today').send({ date: '2025-02-03' });
    expect(skipped.body.notTodayDate).toBe('2025-02-03');
    const started = await request(app).post('/api/v1/topics/t1/not-today').send({ date: null });
    expect(started.body.notTodayDate).toBeNull();

    // t1 starts with must-know mk1
    const mkAdded = await request(app)
      .post('/api/v1/topics/t1/must-know')
      .send({ id: 'mk2', text: 'New idea', needsReview: false });
    expect(mkAdded.status).toBe(201);
    expect(mkAdded.body.mustKnow.map((i: { id: string }) => i.id)).toEqual(['mk1', 'mk2']);

    const mkPatched = await request(app)
      .patch('/api/v1/topics/t1/must-know/mk2')
      .send({ text: 'Updated idea' });
    expect(mkPatched.body.mustKnow[1]).toEqual({ id: 'mk2', text: 'Updated idea', needsReview: false });

    const reviewed = await request(app).post('/api/v1/topics/t1/must-know/mk2/review');
    expect(reviewed.body.mustKnow[1].needsReview).toBe(true);
    const unreviewed = await request(app).post('/api/v1/topics/t1/must-know/mk2/review');
    expect(unreviewed.body.mustKnow[1].needsReview).toBe(false);

    const mkDeleted = await request(app).delete('/api/v1/topics/t1/must-know/mk2');
    expect(mkDeleted.body.mustKnow.map((i: { id: string }) => i.id)).toEqual(['mk1']);
    expect((await request(app).post('/api/v1/topics/t1/must-know/nope/review')).status).toBe(404);

    // t1 starts with task1
    const taskAdded = await request(app)
      .post('/api/v1/topics/t1/tasks')
      .send({ id: 'task2', text: 'Practice more', estimatedMinutes: 20 });
    expect(taskAdded.status).toBe(201);
    expect(taskAdded.body.tasks[1]).toEqual({
      id: 'task2',
      text: 'Practice more',
      estimatedMinutes: 20,
      completedAt: null,
    });

    const taskPatched = await request(app)
      .patch('/api/v1/topics/t1/tasks/task2')
      .send({ text: 'Practice even more', estimatedMinutes: 25 });
    expect(taskPatched.body.tasks[1]).toMatchObject({ text: 'Practice even more', estimatedMinutes: 25 });

    const taskDone = await request(app).post('/api/v1/topics/t1/tasks/task2/complete');
    expect(taskDone.body.tasks[1].completedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const taskUndone = await request(app).post('/api/v1/topics/t1/tasks/task2/uncomplete');
    expect(taskUndone.body.tasks[1].completedAt).toBeNull();
    const taskDeleted = await request(app).delete('/api/v1/topics/t1/tasks/task2');
    expect(taskDeleted.body.tasks.map((t: { id: string }) => t.id)).toEqual(['task1']);
    expect((await request(app).patch('/api/v1/topics/t1/tasks/nope').send({ text: 'x' })).status).toBe(404);

    await request(app).delete('/api/v1/topics/t1');
    expect((await request(app).patch('/api/v1/topics/t1').send({ title: 'x' })).status).toBe(404);
  });

  it('adds, updates and deletes optional tasks', async () => {
    const { app, adapter } = makeApp();
    await adapter.replaceAll(sampleData());

    expect((await request(app).get('/api/v1/rest-days')).status).toBe(404);

    const optional = await request(app)
      .post('/api/v1/optional-tasks')
      .send({ id: 'o3', text: 'Read a paper', estimatedMinutes: 15 });
    expect(optional.status).toBe(201);
    expect(optional.body).toEqual({ id: 'o3', text: 'Read a paper', estimatedMinutes: 15, done: false });
    const optionalPatched = await request(app).patch('/api/v1/optional-tasks/o3').send({ done: true });
    expect(optionalPatched.body.done).toBe(true);
    expect((await request(app).patch('/api/v1/optional-tasks/nope').send({ done: true })).status).toBe(404);
    await request(app).delete('/api/v1/optional-tasks/o3');
    const state = await request(app).get('/api/v1/state');
    expect(state.body.optionalTasks.map((t: { id: string }) => t.id)).toEqual(['o1', 'o2']);
  });

  it('exports and imports backups, replacing all data', async () => {
    const { app, adapter } = makeApp();
    await adapter.replaceAll(sampleData());
    const exported = await request(app).get('/api/v1/backup/export');
    expect(exported.status).toBe(200);
    expect(exported.body).toEqual(sampleData());

    const replacement = {
      ...exported.body,
      settings: { dailyGoalHours: 5, overallDeadline: '2025-12-31', studyMultiplier: 2 },
      courses: [exported.body.courses[0]],
      optionalTasks: [],
    };
    const imported = await request(app).post('/api/v1/backup/import').send(replacement);
    expect(imported.status).toBe(200);
    expect(imported.body.ok).toBe(true);
    expect(imported.body.state).toEqual(replacement);
    expect((await request(app).get('/api/v1/state')).body).toEqual(replacement);

    const legacy = await request(app)
      .post('/api/v1/backup/import')
      .send({ ...replacement, restDays: [{ id: 'r1', start: '2025-01-05', end: '2025-01-06' }] });
    expect(legacy.status).toBe(200);
    expect(legacy.body.state).not.toHaveProperty('restDays');
    expect(legacy.body.state).toEqual(replacement);

    const bad = await request(app).post('/api/v1/backup/import').send({ ...replacement, version: 2 });
    expect(bad.status).toBe(400);
    expect((await request(app).get('/api/v1/state')).body).toEqual(replacement);
  });

  it('resets loading AI status to pending on import', async () => {
    const { app } = makeApp();
    const data = emptyData();
    data.courses = [
      {
        id: 'c1',
        name: 'C',
        playlistId: null,
        playlistUrl: null,
        order: 0,
        startDate: '2025-01-01',
        deadline: '2025-02-01',
        topics: [
          {
            id: 't1',
            videoId: null,
            originalTitle: 'T',
            title: 'T',
            description: '',
            durationSeconds: 60,
            completedAt: null,
            notTodayDate: null,
            mustKnow: [],
            ai: { status: 'loading' },
            tasks: [],
          },
        ],
      },
    ];
    const res = await request(app).post('/api/v1/backup/import').send(data);
    expect(res.status).toBe(200);
    expect(res.body.state.courses[0].topics[0].ai).toEqual({ status: 'pending' });
  });
});
