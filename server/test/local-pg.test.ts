import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { detectPgInstall, initializeLocalCluster, isLocalClusterRunning, localDataDir, removeLocalClusterDir, startLocalCluster, stopLocalCluster, validateLocalName, validateLocalPassword } from '../src/db/local-pg';
import { PgAdapter, pgConfigForLocal } from '../src/db/pg';
import { sampleData } from './fixtures';
import { makeTempConfig } from './helpers';

describe('local Postgres helpers (no server needed)', () => {
  it('validates local server names', () => {
    expect(() => validateLocalName('waypoint')).not.toThrow();
    expect(() => validateLocalName('my-db_2')).not.toThrow();
    expect(() => validateLocalName('')).toThrow();
    expect(() => validateLocalName('Bad Name')).toThrow();
    expect(() => validateLocalName('UPPER')).toThrow();
    expect(() => validateLocalName('a'.repeat(33))).toThrow();
    expect(() => validateLocalName('a;drop')).toThrow();
  });

  it('requires a password', () => {
    expect(() => validateLocalPassword('secret')).not.toThrow();
    expect(() => validateLocalPassword('')).toThrow(/Password is required/);
  });

  it('detectPgInstall returns a consistent shape with an install command', async () => {
    const info = await detectPgInstall();
    expect(typeof info.found).toBe('boolean');
    expect(typeof info.installCommand).toBe('string');
    expect(info.installCommand.length).toBeGreaterThan(0);
    if (info.found) {
      expect(info.binDir).toBeTruthy();
      expect(existsSync(info.binDir!)).toBe(true);
    }
  });
});

const install = await detectPgInstall();

describe.skipIf(!install.found)('local Postgres lifecycle (real cluster)', () => {
  let temp: ReturnType<typeof makeTempConfig>;
  const name = `wp_life_${randomUUID().slice(0, 8)}`;

  beforeAll(() => {
    temp = makeTempConfig('waypoint-local-pg-');
  });

  afterAll(async () => {
    temp?.restoreEnv();
    temp?.cleanup();
  });

  it('creates a cluster, stores data, survives stop/start, and rejects duplicate names', async () => {
    const binDir = install.binDir ?? undefined;
    const local = await initializeLocalCluster({ name, password: 'life-pass-123', binDir });

    expect(local.name).toBe(name);
    expect(local.password).toBe('life-pass-123');
    expect(local.port).toBeGreaterThanOrEqual(5432);
    expect(existsSync(localDataDir(name))).toBe(true);
    expect(await isLocalClusterRunning(name, binDir)).toBe(true);

    const adapter = new PgAdapter(pgConfigForLocal(local));
    await adapter.migrate();
    const data = sampleData();
    await adapter.replaceAll(data);
    await adapter.close();

    // Creating the same server name again must fail without touching the existing data.
    await expect(initializeLocalCluster({ name, password: 'other', binDir })).rejects.toThrow(/already exists/);

    await stopLocalCluster(local, binDir);
    expect(await isLocalClusterRunning(name, binDir)).toBe(false);

    // Stale adapter connections fail while stopped (sanity check that the server is really down).
    await expect(new PgAdapter(pgConfigForLocal(local)).ping()).rejects.toThrow();

    await startLocalCluster(local, binDir);
    expect(await isLocalClusterRunning(name, binDir)).toBe(true);
    // Starting again is a no-op.
    await expect(startLocalCluster(local, binDir)).resolves.toBeUndefined();

    const reopened = new PgAdapter(pgConfigForLocal(local));
    await reopened.migrate();
    expect(await reopened.getState()).toEqual(data);
    await reopened.close();

    await stopLocalCluster(local, binDir);
    expect(await isLocalClusterRunning(name, binDir)).toBe(false);
    removeLocalClusterDir(name);
    expect(existsSync(localDataDir(name))).toBe(false);
  });
});
