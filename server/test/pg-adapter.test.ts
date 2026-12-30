import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import type { LocalConfig } from '../src/config';
import { detectPgInstall, initializeLocalCluster, removeLocalClusterDir, stopLocalCluster } from '../src/db/local-pg';
import { runMigrations } from '../src/db/migrate';
import { PgAdapter, pgConfigForLocal } from '../src/db/pg';
import { runDatabaseContract } from './database-contract';
import { makeTempConfig } from './helpers';

const install = await detectPgInstall();

describe.skipIf(!install.found)('PgAdapter + migrations (real local Postgres)', () => {
  let temp: ReturnType<typeof makeTempConfig>;
  let local: LocalConfig;
  let setupAdapter: PgAdapter;

  beforeAll(async () => {
    temp = makeTempConfig('waypoint-pg-contract-');
    local = await initializeLocalCluster({
      name: `wp_contract_${randomUUID().slice(0, 8)}`,
      password: 'contract-pass-123',
      binDir: install.binDir ?? undefined,
    });
    setupAdapter = new PgAdapter(pgConfigForLocal(local));
    await setupAdapter.migrate();
    await setupAdapter.close();
  });

  afterAll(async () => {
    if (local) {
      await stopLocalCluster(local, install.binDir ?? undefined);
      removeLocalClusterDir(local.name);
    }
    temp?.restoreEnv();
    temp?.cleanup();
  });

  it('drops a legacy rest_days table on upgrade', async () => {
    const pool = new Pool(pgConfigForLocal(local));
    try {
      await pool.query(
        'CREATE TABLE IF NOT EXISTS rest_days (id text PRIMARY KEY, start_date text, end_date text, position integer)'
      );
      await pool.query("DELETE FROM schema_migrations WHERE version = '002_drop_rest_days.sql'");
      await runMigrations(pool);
      const res = await pool.query("SELECT to_regclass('public.rest_days') AS name");
      expect(res.rows[0].name).toBeNull();
    } finally {
      await pool.end();
    }
  });

  runDatabaseContract(() => new PgAdapter(pgConfigForLocal(local)));
});
