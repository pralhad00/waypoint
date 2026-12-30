import { Router } from 'express';
import { z } from 'zod';
import {
  defaultKeys,
  isConfigured,
  publicConfig,
  readConfig,
  writeConfig,
  type AppConfig,
  type LocalConfig,
  type SupabaseConfig,
} from '../config';
import { HttpError, parseBody } from '../http';
import { copyData } from '../db/copy';
import { openAdapter, type AdapterOpener } from '../db/factory';
import type { DatabaseManager } from '../db/manager';
import {
  detectPgInstall,
  initializeLocalCluster,
  removeLocalClusterDir,
  startLocalCluster,
  stopLocalCluster,
} from '../db/local-pg';
import { schemaSql } from '../db/migrate';
import { PgAdapter, pgConfigForLocal } from '../db/pg';
import { createSupabaseAdapter } from '../db/supabase';
import type { Database } from '../db/types';

const keysSchema = z.object({
  youtubeApiKey: z.string().optional(),
});

const localInitSchema = z.object({
  name: z.string().min(1).max(32),
  password: z.string().min(1).max(200),
});

const supabaseSchema = z.object({
  url: z.string().refine((v) => {
    try {
      new URL(v);
      return true;
    } catch {
      return false;
    }
  }, 'Invalid Supabase project URL'),
  serviceRoleKey: z.string().min(1),
  dbUrl: z.string().min(1).nullable().optional(),
});

const configSchema = z.object({
  activeDb: z.enum(['local', 'supabase']).optional(),
  supabase: supabaseSchema.nullable().optional(),
  keys: keysSchema.optional(),
});

const activeDbSchema = z.object({ activeDb: z.enum(['local', 'supabase']) });

const testDbSchema = z.object({
  kind: z.enum(['local', 'supabase']),
  name: z.string().optional(),
  password: z.string().optional(),
  port: z.number().int().min(1).max(65535).optional(),
  url: z.string().optional(),
  serviceRoleKey: z.string().optional(),
});

const supabaseCheckSchema = z.object({
  url: z.string().optional(),
  serviceRoleKey: z.string().optional(),
});

const supabaseMigrateSchema = z.object({ dbUrl: z.string().optional() });

export interface SetupRouterOptions {
  openAdapter?: AdapterOpener;
  createSupabase?: (url: string, serviceRoleKey: string) => Database;
  migrateDbUrl?: (dbUrl: string) => Promise<void>;
  dbManager?: DatabaseManager;
}

async function migrateDbUrl(dbUrl: string): Promise<void> {
  const adapter = new PgAdapter(dbUrl);
  try {
    await adapter.migrate();
  } finally {
    await adapter.close().catch(() => {});
  }
}

async function pingSupabase(url: string, serviceRoleKey: string): Promise<void> {
  const endpoint = `${url.replace(/\/+$/, '')}/rest/v1/`;
  let res: Response;
  try {
    res = await fetch(endpoint, {
      headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new Error(`Supabase is not reachable: ${err instanceof Error ? err.message : 'network error'}`);
  }
  if (!res.ok) {
    throw new Error(`Supabase rejected the request (HTTP ${res.status}). Check the project URL and service_role key.`);
  }
}

function readConfigSafe(): AppConfig | null {
  try {
    return readConfig();
  } catch {
    return null;
  }
}

export function createSetupRouter(options: SetupRouterOptions = {}): Router {
  const router = Router();
  const opener = options.openAdapter ?? openAdapter;
  const makeSupabase = options.createSupabase ?? createSupabaseAdapter;
  const runDbUrlMigrations = options.migrateDbUrl ?? migrateDbUrl;

  function loadConfig(): AppConfig {
    const config = readConfig();
    if (!config) throw new HttpError(400, 'Waypoint is not configured yet. Run setup first.');
    return config;
  }

  router.get('/setup/status', (_req, res) => {
    let config: AppConfig | null = null;
    let configError: string | null = null;
    try {
      config = readConfig();
    } catch (err) {
      configError = err instanceof Error ? err.message : 'Config file is unreadable.';
    }
    res.json({
      configured: isConfigured(config),
      activeDb: config?.activeDb ?? null,
      hasLocal: !!config?.local?.name,
      hasSupabase: !!(config?.supabase?.url && config.supabase.serviceRoleKey),
      keysSet: {
        youtube: !!config?.keys.youtubeApiKey,
      },
      configError,
    });
  });

  router.get('/setup/local-pg', async (_req, res) => {
    res.json(await detectPgInstall());
  });

  router.post('/setup/local-pg/init', async (req, res) => {
    const body = parseBody(localInitSchema, req.body);
    const install = await detectPgInstall();
    if (!install.found || !install.binDir) {
      throw new HttpError(400, `PostgreSQL is not installed. Run: ${install.installCommand}`, {
        installCommand: install.installCommand,
      });
    }

    let local: LocalConfig;
    try {
      local = await initializeLocalCluster({ name: body.name, password: body.password, binDir: install.binDir });
    } catch (err) {
      throw new HttpError(400, err instanceof Error ? err.message : 'Could not create the local Postgres server.');
    }

    const adapter = new PgAdapter(pgConfigForLocal(local));
    try {
      await adapter.migrate();
      await adapter.ping();
    } catch (err) {
      await adapter.close().catch(() => {});
      await stopLocalCluster(local, install.binDir).catch(() => {});
      removeLocalClusterDir(local.name);
      throw new HttpError(500, `Local Postgres was created but the schema failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      await adapter.close().catch(() => {});
    }

    const existing = readConfigSafe();
    const config: AppConfig = {
      activeDb: 'local',
      local,
      supabase: existing?.supabase ?? null,
      keys: existing?.keys ?? defaultKeys(),
    };
    writeConfig(config);
    res.json({ config: publicConfig(config), local: { name: local.name, port: local.port } });
  });

  router.get('/setup/supabase/schema', (_req, res) => {
    res.json({ sql: schemaSql() });
  });

  router.post('/setup/supabase/check', async (req, res) => {
    const body = parseBody(supabaseCheckSchema, req.body ?? {});
    const config = readConfigSafe();
    const url = body.url ?? config?.supabase?.url;
    const serviceRoleKey = body.serviceRoleKey ?? config?.supabase?.serviceRoleKey;
    if (!url || !serviceRoleKey) {
      res.json({ ok: false, error: 'Enter the Supabase project URL and service_role key.' });
      return;
    }
    try {
      const adapter = makeSupabase(url, serviceRoleKey);
      try {
        await adapter.migrate();
      } finally {
        await adapter.close().catch(() => {});
      }
      res.json({ ok: true });
    } catch (err) {
      res.json({ ok: false, error: err instanceof Error ? err.message : 'Schema check failed' });
    }
  });

  router.post('/setup/supabase/migrate', async (req, res) => {
    const body = parseBody(supabaseMigrateSchema, req.body ?? {});
    const config = readConfigSafe();
    const dbUrl = body.dbUrl ?? config?.supabase?.dbUrl ?? undefined;
    if (!dbUrl) {
      res.json({ ok: false, error: 'Enter the Supabase Postgres connection string (dbUrl).' });
      return;
    }
    try {
      await runDbUrlMigrations(dbUrl);
      res.json({ ok: true });
    } catch (err) {
      res.json({ ok: false, error: err instanceof Error ? err.message : 'Migration failed' });
    }
  });

  router.post('/setup/test-db', async (req, res) => {
    const body = parseBody(testDbSchema, req.body);
    const config = readConfigSafe();

    try {
      if (body.kind === 'local') {
        const local: Partial<LocalConfig> | null = config?.local
          ? { ...config.local }
          : null;
        const name = body.name ?? local?.name;
        const password = body.password ?? local?.password;
        const port = body.port ?? local?.port;
        if (!name || !password || !port) {
          throw new Error('Enter local database details (or create the server first).');
        }
        const adapter = new PgAdapter(pgConfigForLocal({ name, password, port }));
        try {
          await adapter.ping();
        } finally {
          await adapter.close().catch(() => {});
        }
        res.json({ ok: true });
        return;
      }

      const url = body.url ?? config?.supabase?.url;
      const serviceRoleKey = body.serviceRoleKey ?? config?.supabase?.serviceRoleKey;
      if (!url || !serviceRoleKey) {
        throw new Error('Enter the Supabase project URL and service_role key.');
      }
      await pingSupabase(url, serviceRoleKey);
      res.json({ ok: true });
    } catch (err) {
      res.json({ ok: false, error: err instanceof Error ? err.message : 'Connection failed' });
    }
  });

  router.post('/setup/config', async (req, res) => {
    const body = parseBody(configSchema, req.body);
    let existing: AppConfig | null = null;
    try {
      existing = readConfig();
    } catch (err) {
      throw new HttpError(400, err instanceof Error ? err.message : 'Config file is unreadable.');
    }

    const next: AppConfig = existing ?? {
      activeDb: 'local',
      local: null,
      supabase: null,
      keys: defaultKeys(),
    };
    if (body.supabase !== undefined) {
      next.supabase = body.supabase
        ? {
            url: body.supabase.url,
            serviceRoleKey: body.supabase.serviceRoleKey,
            dbUrl: body.supabase.dbUrl ?? null,
          }
        : null;
    }
    if (body.keys) next.keys = { ...next.keys, ...body.keys };
    if (body.activeDb) next.activeDb = body.activeDb;

    if (!isConfigured(next)) {
      throw new HttpError(400, 'Configure a local Postgres server or Supabase first.');
    }
    if (next.activeDb === 'supabase' && !(next.supabase?.url && next.supabase.serviceRoleKey)) {
      throw new HttpError(400, 'Supabase is selected as active database but its URL/key are missing.');
    }
    if (next.activeDb === 'local' && !next.local) {
      throw new HttpError(400, 'Local Postgres is selected as active database but no local server is configured.');
    }

    if (body.supabase?.dbUrl) {
      try {
        await runDbUrlMigrations(body.supabase.dbUrl);
      } catch (err) {
        throw new HttpError(
          400,
          `Could not apply the schema to Supabase: ${err instanceof Error ? err.message : 'unknown error'}`
        );
      }
    }

    writeConfig(next);
    res.json({ config: publicConfig(next) });
  });

  router.get('/config', (_req, res) => {
    const config = loadConfig();
    res.json({ configured: isConfigured(config), config: publicConfig(config) });
  });

  router.put('/config/keys', (req, res) => {
    const body = parseBody(keysSchema, req.body);
    const config = loadConfig();
    config.keys = { ...config.keys, ...body };
    writeConfig(config);
    res.json({ config: publicConfig(config) });
  });

  router.post('/config/active-db', async (req, res) => {
    const body = parseBody(activeDbSchema, req.body);
    const config = loadConfig();

    if (body.activeDb === 'local') {
      const local = config.local as LocalConfig | null;
      if (!local) throw new HttpError(400, 'No local Postgres server is configured.');
      try {
        await startLocalCluster(local);
        const adapter = new PgAdapter(pgConfigForLocal(local));
        try {
          await adapter.ping();
        } finally {
          await adapter.close().catch(() => {});
        }
      } catch (err) {
        throw new HttpError(400, `Local Postgres is not reachable: ${err instanceof Error ? err.message : 'unknown error'}`);
      }
    } else {
      const supabase = config.supabase as SupabaseConfig | null;
      if (!supabase?.url || !supabase.serviceRoleKey) {
        throw new HttpError(400, 'No Supabase connection is configured.');
      }
      try {
        await pingSupabase(supabase.url, supabase.serviceRoleKey);
        if (supabase.dbUrl) await runDbUrlMigrations(supabase.dbUrl);
      } catch (err) {
        throw new HttpError(400, `Supabase is not reachable: ${err instanceof Error ? err.message : 'unknown error'}`);
      }
    }

    config.activeDb = body.activeDb;
    writeConfig(config);
    res.json({ config: publicConfig(config) });
  });

  router.post('/config/copy', async (_req, res) => {
    const config = loadConfig();
    const from = config.activeDb;
    const to = from === 'local' ? 'supabase' : 'local';

    if (to === 'supabase' && !(config.supabase?.url && config.supabase.serviceRoleKey)) {
      throw new HttpError(400, 'Configure Supabase before copying data to it.');
    }
    if (to === 'local' && !config.local) {
      throw new HttpError(400, 'Configure local Postgres before copying data to it.');
    }

    let source: Database | null = null;
    let target: Database | null = null;
    try {
      source = await opener(config, from);
      target = await opener(config, to);
      const { counts } = await copyData(source, target);
      res.json({ ok: true, from, to, counts });
    } catch (err) {
      throw new HttpError(500, `Copy failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      await source?.close().catch(() => {});
      await target?.close().catch(() => {});
    }
  });

  return router;
}
