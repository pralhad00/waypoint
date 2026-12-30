import type { AppConfig, DbKind } from '../config';
import { startLocalCluster } from './local-pg';
import { PgAdapter, pgConfigForLocal } from './pg';
import { createSupabaseAdapter } from './supabase';
import type { Database } from './types';

export type AdapterOpener = (config: AppConfig, kind: DbKind) => Promise<Database>;

export function createAdapter(config: AppConfig, kind: DbKind): Database {
  if (kind === 'local') {
    if (!config.local) throw new Error('Local Postgres is not configured.');
    return new PgAdapter(pgConfigForLocal(config.local));
  }
  if (!config.supabase?.url || !config.supabase.serviceRoleKey) {
    throw new Error('Supabase is not configured.');
  }
  return createSupabaseAdapter(config.supabase.url, config.supabase.serviceRoleKey);
}

/** Opens an adapter, starting the managed local cluster first when needed. */
export async function openAdapter(config: AppConfig, kind: DbKind): Promise<Database> {
  if (kind === 'local') {
    if (!config.local) throw new Error('Local Postgres is not configured.');
    await startLocalCluster(config.local);
  }
  return createAdapter(config, kind);
}
