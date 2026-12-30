import type { SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LocalConfig } from '../src/config';
import { copyData, countData } from '../src/db/copy';
import {
  detectPgInstall,
  initializeLocalCluster,
  removeLocalClusterDir,
  stopLocalCluster,
} from '../src/db/local-pg';
import { PgAdapter, pgConfigForLocal } from '../src/db/pg';
import { SupabaseAdapter } from '../src/db/supabase';
import { createFakeSupabaseClient } from './fake-supabase';
import { emptyData, sampleData } from './fixtures';
import { makeTempConfig } from './helpers';

const install = await detectPgInstall();

describe('countData', () => {
  it('counts every entity type', () => {
    expect(countData(emptyData())).toEqual({ courses: 0, topics: 0, optionalTasks: 0 });
    expect(countData(sampleData())).toEqual({ courses: 2, topics: 3, optionalTasks: 2 });
  });
});

describe.skipIf(!install.found)('copyData round-trip (pg -> fake supabase -> pg)', () => {
  let temp: ReturnType<typeof makeTempConfig>;
  let local: LocalConfig;
  let pg: PgAdapter;

  beforeAll(async () => {
    temp = makeTempConfig('waypoint-copy-');
    local = await initializeLocalCluster({
      name: `wp_copy_${randomUUID().slice(0, 8)}`,
      password: 'copy-pass-123',
      binDir: install.binDir ?? undefined,
    });
    pg = new PgAdapter(pgConfigForLocal(local));
    await pg.migrate();
  });

  afterAll(async () => {
    await pg?.close().catch(() => {});
    if (local) {
      await stopLocalCluster(local, install.binDir ?? undefined);
      removeLocalClusterDir(local.name);
    }
    temp?.restoreEnv();
    temp?.cleanup();
  });

  it('preserves every entity across copies', async () => {
    const data = sampleData();
    await pg.replaceAll(data);

    const fake = createFakeSupabaseClient();
    const supa = new SupabaseAdapter(fake as unknown as SupabaseClient);

    await copyData(pg, supa);
    expect(await supa.getState()).toEqual(data);

    await pg.replaceAll(emptyData());
    expect(await pg.getState()).toEqual(emptyData());

    await copyData(supa, pg);
    expect(await pg.getState()).toEqual(data);
  });
});
