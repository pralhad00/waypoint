import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { readConfig } from '../src/config';
import { SupabaseAdapter } from '../src/db/supabase';
import { createFakeSupabaseClient } from './fake-supabase';
import { makeTempConfig } from './helpers';

let temp: ReturnType<typeof makeTempConfig>;

beforeEach(() => {
  temp = makeTempConfig();
});

afterEach(() => {
  temp.restoreEnv();
  temp.cleanup();
});

describe('setup and config routes', () => {
  it('GET /api/v1/health responds ok', async () => {
    const res = await request(createApp()).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, name: 'waypoint' });
  });

  it('unknown API routes return JSON 404', async () => {
    const res = await request(createApp()).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Not found' });
  });

  it('reports not configured initially', async () => {
    const res = await request(createApp()).get('/api/v1/setup/status');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      configured: false,
      activeDb: null,
      hasLocal: false,
      hasSupabase: false,
      configError: null,
    });
  });

  it('reports local Postgres detection info', async () => {
    const res = await request(createApp()).get('/api/v1/setup/local-pg');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('found');
    expect(res.body).toHaveProperty('installCommand');
    expect(typeof res.body.installCommand).toBe('string');
    expect(res.body.installCommand.length).toBeGreaterThan(0);
    expect(res.body).toHaveProperty('platform');
  });

  it('refuses to save config with no database', async () => {
    const res = await request(createApp()).post('/api/v1/setup/config').send({ keys: { aiApiKey: 'x' } });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Configure a local Postgres server or Supabase/);
  });

  it('rejects invalid bodies with 400', async () => {
    const res = await request(createApp()).post('/api/v1/setup/config').send({ keys: { aiProvider: 'bogus' } });
    expect(res.status).toBe(400);
    const init = await request(createApp())
      .post('/api/v1/setup/local-pg/init')
      .send({ name: 'waypoint' });
    expect(init.status).toBe(400);
    const badKind = await request(createApp()).post('/api/v1/setup/test-db').send({ kind: 'oracle' });
    expect(badKind.status).toBe(400);
  });

  it('saves Supabase config + keys, masks secrets, and exposes masked GET /config', async () => {
    const app = createApp();
    const saved = await request(app)
      .post('/api/v1/setup/config')
      .send({
        activeDb: 'supabase',
        supabase: { url: 'https://demo.supabase.co', serviceRoleKey: 'sr-super-secret' },
        keys: { aiProvider: 'groq', aiApiKey: 'groq-secret', youtubeApiKey: 'yt-secret' },
      });
    expect(saved.status).toBe(200);
    expect(JSON.stringify(saved.body)).not.toContain('sr-super-secret');
    expect(JSON.stringify(saved.body)).not.toContain('groq-secret');
    expect(saved.body.config).toMatchObject({
      activeDb: 'supabase',
      supabase: { url: 'https://demo.supabase.co', hasServiceRoleKey: true, hasDbUrl: false },
      keys: { aiProvider: 'groq', aiApiKey: { set: true }, youtubeApiKey: { set: true } },
    });

    const stored = readConfig();
    expect(stored?.supabase).toEqual({
      url: 'https://demo.supabase.co',
      serviceRoleKey: 'sr-super-secret',
      dbUrl: null,
    });
    expect(stored?.keys.aiApiKey).toBe('groq-secret');

    const status = await request(app).get('/api/v1/setup/status');
    expect(status.body).toMatchObject({ configured: true, activeDb: 'supabase', hasSupabase: true, keysSet: { youtube: true, ai: true } });

    const got = await request(app).get('/api/v1/config');
    expect(got.status).toBe(200);
    expect(got.body.configured).toBe(true);
    expect(JSON.stringify(got.body)).not.toContain('sr-super-secret');
  });

  it('updates keys with PUT /config/keys and merges partial updates', async () => {
    const app = createApp();
    await request(app)
      .post('/api/v1/setup/config')
      .send({ activeDb: 'supabase', supabase: { url: 'https://demo.supabase.co', serviceRoleKey: 'sr' } });

    const put = await request(app).put('/api/v1/config/keys').send({ aiProvider: 'ollama', aiModel: 'qwen' });
    expect(put.status).toBe(200);
    expect(put.body.config.keys).toMatchObject({ aiProvider: 'ollama', aiModel: 'qwen' });
    expect(readConfig()?.keys.aiProvider).toBe('ollama');

    const bad = await request(app).put('/api/v1/config/keys').send({ aiProvider: 'not-a-provider' });
    expect(bad.status).toBe(400);
  });

  it('requires config before reading /config or updating keys', async () => {
    const app = createApp();
    expect((await request(app).get('/api/v1/config')).status).toBe(400);
    expect((await request(app).put('/api/v1/config/keys').send({ aiApiKey: 'x' })).status).toBe(400);
  });

  it('test-db reports ok:false with a reason when local details are missing', async () => {
    const res = await request(createApp()).post('/api/v1/setup/test-db').send({ kind: 'local' });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(false);
    expect(res.body.error).toMatch(/local database details/i);
  });

  it('rejects switching to a database that is not configured', async () => {
    const app = createApp();
    await request(app)
      .post('/api/v1/setup/config')
      .send({ activeDb: 'supabase', supabase: { url: 'https://demo.supabase.co', serviceRoleKey: 'sr' } });
    const res = await request(app).post('/api/v1/config/active-db').send({ activeDb: 'local' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/No local Postgres server/);
  });

  it('serves the Supabase schema SQL', async () => {
    const res = await request(createApp()).get('/api/v1/setup/supabase/schema');
    expect(res.status).toBe(200);
    expect(res.body.sql).toContain('CREATE TABLE IF NOT EXISTS settings');
    expect(res.body.sql).toContain('CREATE TABLE IF NOT EXISTS courses');
    expect(res.body.sql).toContain('CREATE TABLE IF NOT EXISTS topics');
    expect(res.body.sql).toContain('CREATE TABLE IF NOT EXISTS optional_tasks');
    expect(res.body.sql).not.toContain('CREATE TABLE IF NOT EXISTS rest_days');
    expect(res.body.sql).toContain('DROP TABLE IF EXISTS rest_days');
  });

  it('checks the Supabase schema through the adapter', async () => {
    const fake = createFakeSupabaseClient();
    const app = createApp({
      createSupabase: () => new SupabaseAdapter(fake as unknown as SupabaseClient),
    });
    const ok = await request(app)
      .post('/api/v1/setup/supabase/check')
      .send({ url: 'https://demo.supabase.co', serviceRoleKey: 'sr' });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ ok: true });

    const missing = createFakeSupabaseClient({ missingTables: ['courses'] });
    const missingApp = createApp({
      createSupabase: () => new SupabaseAdapter(missing as unknown as SupabaseClient),
    });
    const bad = await request(missingApp)
      .post('/api/v1/setup/supabase/check')
      .send({ url: 'https://demo.supabase.co', serviceRoleKey: 'sr' });
    expect(bad.body.ok).toBe(false);
    expect(bad.body.error).toMatch(/courses/);

    const none = await request(createApp()).post('/api/v1/setup/supabase/check').send({});
    expect(none.body.ok).toBe(false);
    expect(none.body.error).toMatch(/Enter the Supabase project URL/);
  });

  it('runs Supabase migrations through the dbUrl when provided', async () => {
    const calls: string[] = [];
    const app = createApp({
      migrateDbUrl: async (url) => {
        calls.push(url);
      },
    });
    const migrate = await request(app)
      .post('/api/v1/setup/supabase/migrate')
      .send({ dbUrl: 'postgres://user:pw@host/db' });
    expect(migrate.status).toBe(200);
    expect(migrate.body).toEqual({ ok: true });
    expect(calls).toEqual(['postgres://user:pw@host/db']);

    const none = await request(app).post('/api/v1/setup/supabase/migrate').send({});
    expect(none.body.ok).toBe(false);

    const saved = await request(app)
      .post('/api/v1/setup/config')
      .send({
        activeDb: 'supabase',
        supabase: {
          url: 'https://demo.supabase.co',
          serviceRoleKey: 'sr',
          dbUrl: 'postgres://user:pw@host/db',
        },
      });
    expect(saved.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(readConfig()?.supabase?.dbUrl).toBe('postgres://user:pw@host/db');
  });

  it('refuses to save Supabase config when the schema migration fails', async () => {
    const app = createApp({
      migrateDbUrl: async () => {
        throw new Error('connection refused');
      },
    });
    const res = await request(app)
      .post('/api/v1/setup/config')
      .send({
        activeDb: 'supabase',
        supabase: { url: 'https://demo.supabase.co', serviceRoleKey: 'sr', dbUrl: 'postgres://bad' },
      });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Could not apply the schema to Supabase: connection refused/);
    expect(readConfig()).toBeNull();
  });
});
