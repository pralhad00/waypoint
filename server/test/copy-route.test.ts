import type { SupabaseClient } from '@supabase/supabase-js';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { defaultKeys, writeConfig, type AppConfig } from '../src/config';
import { SupabaseAdapter } from '../src/db/supabase';
import type { Database } from '../src/db/types';
import { createFakeSupabaseClient } from './fake-supabase';
import { sampleData } from './fixtures';
import { makeTempConfig } from './helpers';

let temp: ReturnType<typeof makeTempConfig>;

beforeEach(() => {
  temp = makeTempConfig();
});

afterEach(() => {
  temp.restoreEnv();
  temp.cleanup();
});

function makeAdapter(): Database {
  return new SupabaseAdapter(createFakeSupabaseClient() as unknown as SupabaseClient);
}

function baseConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    activeDb: 'local',
    local: { name: 'waypoint', password: 'pw', port: 5433 },
    supabase: { url: 'https://demo.supabase.co', serviceRoleKey: 'sr', dbUrl: null },
    keys: defaultKeys(),
    ...overrides,
  };
}

describe('POST /api/v1/config/copy', () => {
  it('copies active local data into supabase', async () => {
    writeConfig(baseConfig());
    const local = makeAdapter();
    const supabase = makeAdapter();
    await local.replaceAll(sampleData());
    const adapters: Record<string, Database> = { local, supabase };
    const app = createApp({ openAdapter: async (_config, kind) => adapters[kind] });

    const res = await request(app).post('/api/v1/config/copy');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      from: 'local',
      to: 'supabase',
      counts: { courses: 2, topics: 3, optionalTasks: 2 },
    });
    expect(await supabase.getState()).toEqual(sampleData());
  });

  it('copies active supabase data into local', async () => {
    writeConfig(baseConfig({ activeDb: 'supabase' }));
    const local = makeAdapter();
    const supabase = makeAdapter();
    await supabase.replaceAll(sampleData());
    const adapters: Record<string, Database> = { local, supabase };
    const app = createApp({ openAdapter: async (_config, kind) => adapters[kind] });

    const res = await request(app).post('/api/v1/config/copy');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, from: 'supabase', to: 'local' });
    expect(await local.getState()).toEqual(sampleData());
  });

  it('rejects when the target database is not configured', async () => {
    writeConfig(baseConfig({ supabase: null }));
    const res = await request(createApp()).post('/api/v1/config/copy');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Configure Supabase/);
  });

  it('requires setup first', async () => {
    const res = await request(createApp()).post('/api/v1/config/copy');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/not configured yet/i);
  });
});
