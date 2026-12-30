import type { SupabaseClient } from '@supabase/supabase-js';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Topic } from '../../shared/types';
import { createApp } from '../src/app';
import { defaultKeys, writeConfig } from '../src/config';
import { DatabaseManager } from '../src/db/manager';
import { SupabaseAdapter } from '../src/db/supabase';
import type { AIResult } from '../src/services/ai';
import { AiQueue, resetLoadingTopics, type AiQueueConfig } from '../src/services/ai-queue';
import { createFakeSupabaseClient } from './fake-supabase';
import { emptyData } from './fixtures';
import { makeTempConfig } from './helpers';

let temp: ReturnType<typeof makeTempConfig>;

beforeEach(() => {
  temp = makeTempConfig();
});

afterEach(() => {
  temp.restoreEnv();
  temp.cleanup();
});

function makeTopic(id: string, overrides: Partial<Topic> = {}): Topic {
  return {
    id,
    videoId: `v-${id}`,
    originalTitle: `Original ${id}`,
    title: `Original ${id}`,
    description: `Description ${id}`,
    durationSeconds: 600,
    completedAt: null,
    notTodayDate: null,
    mustKnow: [],
    ai: { status: 'pending' },
    tasks: [],
    ...overrides,
  };
}

function seed(topics: Topic[]) {
  const data = emptyData();
  data.courses = [
    {
      id: 'c1',
      name: 'Course One',
      playlistId: 'PL1',
      playlistUrl: null,
      order: 0,
      startDate: '2025-01-01',
      deadline: '2025-02-01',
      topics,
    },
  ];
  return data;
}

const ok = (id: string, title = `Clean ${id}`, mustKnow = ['K1', 'K2']): AIResult => ({
  topics: [{ id, cleanedTitle: title, mustKnow }],
});

const fail = (error: string): AIResult => ({ topics: [], error });

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 3000): Promise<void> {
  const started = Date.now();
  while (!(await check())) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function makeBackend(initial: ReturnType<typeof emptyData>) {
  const adapter = new SupabaseAdapter(createFakeSupabaseClient() as unknown as SupabaseClient);
  writeConfig({
    activeDb: 'local',
    local: { name: 'waypoint', password: 'pw', port: 5433 },
    supabase: null,
    keys: defaultKeys(),
  });
  const manager = new DatabaseManager(async () => adapter);
  const ready = adapter.replaceAll(initial);
  return { adapter, manager, ready };
}

function makeQueue(manager: DatabaseManager, config: AiQueueConfig) {
  return new AiQueue(manager, {
    pacingMs: 0,
    retryDelaysMs: [0, 0],
    rateLimitBackoffMs: 0,
    keys: () => defaultKeys(),
    ...config,
  });
}

async function topicState(manager: DatabaseManager): Promise<Topic[]> {
  return (await (await manager.get()).getState()).courses[0].topics;
}

describe('AiQueue', () => {
  it('processes topics one at a time in order and persists done results', async () => {
    const { manager, ready } = makeBackend(seed([makeTopic('t1'), makeTopic('t2')]));
    await ready;
    const calls: string[] = [];
    const queue = makeQueue(manager, {
      generate: async (topics) => {
        calls.push(topics[0].id);
        return ok(topics[0].id);
      },
    });

    expect(await queue.enqueue('c1', ['t1', 't2'])).toEqual(['t1', 't2']);
    await waitFor(async () => (await topicState(manager)).every((t) => t.ai.status === 'done'));

    expect(calls).toEqual(['t1', 't2']);
    const topics = await topicState(manager);
    expect(topics[0]).toMatchObject({ title: 'Clean t1', ai: { status: 'done' } });
    expect(topics[0].mustKnow.map((m) => m.text)).toEqual(['K1', 'K2']);
    expect(topics[0].mustKnow.every((m) => !m.needsReview)).toBe(true);
    expect(queue.hasCourse('c1')).toBe(false);
  });

  it('persists loading while the provider call is in flight', async () => {
    const { manager, ready } = makeBackend(seed([makeTopic('t1')]));
    await ready;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const queue = makeQueue(manager, {
      generate: async (topics) => {
        await gate;
        return ok(topics[0].id);
      },
    });

    await queue.enqueue('c1', ['t1']);
    expect(queue.hasCourse('c1')).toBe(true);
    await waitFor(async () => (await topicState(manager))[0].ai.status === 'loading');

    release();
    await waitFor(async () => (await topicState(manager))[0].ai.status === 'done');
    expect(queue.hasCourse('c1')).toBe(false);
  });

  it('fills empty must-know but never overwrites manual items', async () => {
    const manual: Topic['mustKnow'] = [{ id: 'm1', text: 'Manual', needsReview: true }];
    const { manager, ready } = makeBackend(
      seed([makeTopic('t1', { mustKnow: manual }), makeTopic('t2')])
    );
    await ready;
    const queue = makeQueue(manager, { generate: async (topics) => ok(topics[0].id) });

    await queue.enqueue('c1', ['t1', 't2']);
    await waitFor(async () => (await topicState(manager)).every((t) => t.ai.status === 'done'));

    const [t1, t2] = await topicState(manager);
    expect(t1.mustKnow).toEqual(manual);
    expect(t1.title).toBe('Clean t1');
    expect(t2.mustKnow.map((m) => m.text)).toEqual(['K1', 'K2']);
  });

  it('skips topics that are already queued or active', async () => {
    const { manager, ready } = makeBackend(seed([makeTopic('t1')]));
    await ready;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const queue = makeQueue(manager, {
      generate: async (topics) => {
        calls++;
        await gate;
        return ok(topics[0].id);
      },
    });

    expect(await queue.enqueue('c1', ['t1'])).toEqual(['t1']);
    expect(await queue.enqueue('c1', ['t1'])).toEqual([]);
    release();
    await waitFor(async () => (await topicState(manager))[0].ai.status === 'done');
    expect(calls).toBe(1);
  });

  it('retries malformed model output and succeeds', async () => {
    const { manager, ready } = makeBackend(seed([makeTopic('t1')]));
    await ready;
    let calls = 0;
    const queue = makeQueue(manager, {
      generate: async (topics) => {
        calls++;
        return calls === 1 ? fail('Invalid JSON response from AI: "oops"') : ok(topics[0].id);
      },
    });

    await queue.enqueue('c1', ['t1']);
    await waitFor(async () => (await topicState(manager))[0].ai.status === 'done');
    expect(calls).toBe(2);
  });

  it('backs off once on rate limits and retries', async () => {
    const { manager, ready } = makeBackend(seed([makeTopic('t1')]));
    await ready;
    let calls = 0;
    const queue = makeQueue(manager, {
      generate: async (topics) => {
        calls++;
        return calls === 1 ? fail('API error: 429 rate limit exceeded') : ok(topics[0].id);
      },
    });

    await queue.enqueue('c1', ['t1']);
    await waitFor(async () => (await topicState(manager))[0].ai.status === 'done');
    expect(calls).toBe(2);
  });

  it('marks non-fatal failures and moves on to the next topic', async () => {
    const { manager, ready } = makeBackend(seed([makeTopic('t1'), makeTopic('t2')]));
    await ready;
    const calls: string[] = [];
    const queue = makeQueue(manager, {
      generate: async (topics) => {
        calls.push(topics[0].id);
        return topics[0].id === 't1' ? fail('API error: HTTP 500 boom') : ok(topics[0].id);
      },
    });

    await queue.enqueue('c1', ['t1', 't2']);
    await waitFor(async () => {
      const topics = await topicState(manager);
      return topics[0].ai.status === 'failed' && topics[1].ai.status === 'done';
    });
    const [t1, t2] = await topicState(manager);
    expect(calls).toEqual(['t1', 't2']);
    expect(t1.ai).toEqual({ status: 'failed', error: 'API error: HTTP 500 boom' });
    expect(t2.ai).toEqual({ status: 'done' });
  });

  it('stops the queue on fatal key errors and fails every remaining topic', async () => {
    const { manager, ready } = makeBackend(
      seed([makeTopic('t1'), makeTopic('t2'), makeTopic('t3')])
    );
    await ready;
    const calls: string[] = [];
    const queue = makeQueue(manager, {
      generate: async (topics) => {
        calls.push(topics[0].id);
        return fail('API error: Invalid API key');
      },
    });

    await queue.enqueue('c1', ['t1', 't2', 't3']);
    await waitFor(async () => (await topicState(manager)).every((t) => t.ai.status === 'failed'));

    expect(calls).toEqual(['t1']);
    const topics = await topicState(manager);
    for (const topic of topics) {
      expect(topic.ai).toEqual({ status: 'failed', error: 'API error: Invalid API key' });
    }
    expect(queue.hasCourse('c1')).toBe(false);
  });
});

describe('AI queue routes', () => {
  function makeApp(initial: ReturnType<typeof emptyData>, config: AiQueueConfig) {
    const adapter = new SupabaseAdapter(createFakeSupabaseClient() as unknown as SupabaseClient);
    writeConfig({
      activeDb: 'local',
      local: { name: 'waypoint', password: 'pw', port: 5433 },
      supabase: null,
      keys: defaultKeys(),
    });
    const app = createApp({
      openAdapter: async () => adapter,
      ai: { pacingMs: 0, retryDelaysMs: [0, 0], rateLimitBackoffMs: 0, ...config },
    });
    return { app, adapter, ready: adapter.replaceAll(initial) };
  }

  async function status(app: ReturnType<typeof createApp>, courseId = 'c1') {
    const res = await request(app).get(`/api/v1/courses/${courseId}/ai-status`);
    expect(res.status).toBe(200);
    return res.body as { busy: boolean; topics: Topic[] };
  }

  it('POST /topics/:id/generate queues that topic and exposes busy status', async () => {
    const { app, ready } = makeApp(seed([makeTopic('t1'), makeTopic('t2')]), {
      generate: async (topics) => ok(topics[0].id),
    });
    await ready;

    const missing = await request(app).post('/api/v1/topics/nope/generate').send({});
    expect(missing.status).toBe(404);

    const res = await request(app).post('/api/v1/topics/t1/generate').send({});
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ queued: ['t1'] });

    await waitFor(async () => {
      const body = await status(app);
      return !body.busy && body.topics[0].ai.status === 'done';
    });
    const body = await status(app);
    expect(body.topics[0].title).toBe('Clean t1');
    expect(body.topics[1].ai.status).toBe('pending');
  });

  it('reports busy true while a topic is generating', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { app, ready } = makeApp(seed([makeTopic('t1')]), {
      generate: async (topics) => {
        await gate;
        return ok(topics[0].id);
      },
    });
    await ready;

    await request(app).post('/api/v1/topics/t1/generate').send({}).expect(202);
    await waitFor(async () => (await status(app)).topics[0].ai.status === 'loading');
    const during = await status(app);
    expect(during.busy).toBe(true);

    release();
    await waitFor(async () => {
      const body = await status(app);
      return !body.busy && body.topics[0].ai.status === 'done';
    });
  });

  it('generate-pending queues only pending topics; retry-failed queues only failed ones', async () => {
    const { app, ready } = makeApp(
      seed([
        makeTopic('t-pending', { ai: { status: 'pending' } }),
        makeTopic('t-failed', { ai: { status: 'failed', error: 'boom' } }),
        makeTopic('t-done', { title: 'Already clean', ai: { status: 'done' } }),
      ]),
      { generate: async (topics) => ok(topics[0].id) }
    );
    await ready;

    const pendingRes = await request(app).post('/api/v1/courses/c1/generate-pending').send({});
    expect(pendingRes.status).toBe(202);
    expect(pendingRes.body).toEqual({ queued: ['t-pending'] });
    await waitFor(async () => {
      const body = await status(app);
      return !body.busy && body.topics[0].ai.status === 'done';
    });

    const failedRes = await request(app).post('/api/v1/courses/c1/retry-failed').send({});
    expect(failedRes.status).toBe(202);
    expect(failedRes.body).toEqual({ queued: ['t-failed'] });
    await waitFor(async () => {
      const body = await status(app);
      return !body.busy && body.topics[1].ai.status === 'done';
    });

    const final = await status(app);
    expect(final.topics.map((t) => t.ai.status)).toEqual(['done', 'done', 'done']);
    expect(final.topics[2].title).toBe('Already clean');
  });

  it('returns 404 for unknown courses on queue routes and ai-status', async () => {
    const { app, ready } = makeApp(seed([]), { generate: async () => ({ topics: [] }) });
    await ready;
    expect((await request(app).post('/api/v1/courses/nope/generate-pending').send({})).status).toBe(404);
    expect((await request(app).post('/api/v1/courses/nope/retry-failed').send({})).status).toBe(404);
    expect((await request(app).get('/api/v1/courses/nope/ai-status')).status).toBe(404);
  });

  it('POST /youtube/playlist uses the server key and validates input', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ error: { errors: [{ reason: 'keyInvalid' }], message: 'bad' } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const adapter = new SupabaseAdapter(createFakeSupabaseClient() as unknown as SupabaseClient);
      writeConfig({
        activeDb: 'local',
        local: { name: 'waypoint', password: 'pw', port: 5433 },
        supabase: null,
        keys: { ...defaultKeys(), youtubeApiKey: 'yt-server-key' },
      });
      const app = createApp({ openAdapter: async () => adapter });

      const bad = await request(app).post('/api/v1/youtube/playlist').send({});
      expect(bad.status).toBe(400);

      const res = await request(app).post('/api/v1/youtube/playlist').send({ input: 'PLabc123' });
      expect(res.status).toBe(200);
      expect(res.body.error).toMatch(/YouTube API key is invalid/);
      expect(fetchMock.mock.calls[0][0]).toContain('key=yt-server-key');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('resetLoadingTopics', () => {
  it('resets only loading topics back to pending', async () => {
    const { manager, ready } = makeBackend(
      seed([
        makeTopic('t-loading', { ai: { status: 'loading' } }),
        makeTopic('t-pending', { ai: { status: 'pending' } }),
        makeTopic('t-failed', { ai: { status: 'failed', error: 'boom' } }),
        makeTopic('t-done', { ai: { status: 'done' } }),
      ])
    );
    await ready;

    expect(await resetLoadingTopics(manager)).toBe(1);
    const topics = await topicState(manager);
    expect(topics.map((t) => t.ai)).toEqual([
      { status: 'pending' },
      { status: 'pending' },
      { status: 'failed', error: 'boom' },
      { status: 'done' },
    ]);
    expect(await resetLoadingTopics(manager)).toBe(0);
  });
});
