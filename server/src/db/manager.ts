import { isConfigured, readConfig, type AppConfig } from '../config';
import { HttpError } from '../http';
import { openAdapter, type AdapterOpener } from './factory';
import type { Database } from './types';

/**
 * Holds the adapter for the active database. Reopens (and closes the old pool)
 * whenever the database part of the config changes, so setup and Settings can
 * switch databases without restarting the server.
 */
export class DatabaseManager {
  private current: { key: string; adapter: Database } | null = null;
  private opening: Promise<Database> | null = null;

  constructor(private readonly opener: AdapterOpener = openAdapter) {}

  private configKey(config: AppConfig): string {
    return JSON.stringify({
      activeDb: config.activeDb,
      local: config.local,
      supabase: config.supabase,
    });
  }

  async get(): Promise<Database> {
    let config: AppConfig | null;
    try {
      config = readConfig();
    } catch (err) {
      throw new HttpError(500, err instanceof Error ? err.message : 'Config file is unreadable.');
    }
    if (!config || !isConfigured(config)) {
      throw new HttpError(400, 'Waypoint is not configured yet. Run setup first.');
    }
    const key = this.configKey(config);
    if (this.current?.key === key) return this.current.adapter;
    if (this.opening) {
      await this.opening.catch(() => {});
      return this.get();
    }

    const opening = (async () => {
      const previous = this.current;
      this.current = null;
      if (previous) await previous.adapter.close().catch(() => {});
      let adapter: Database;
      try {
        adapter = await this.opener(config as AppConfig, (config as AppConfig).activeDb);
      } catch (err) {
        throw new HttpError(500, `Could not open the database: ${err instanceof Error ? err.message : 'unknown error'}`);
      }
      try {
        await adapter.migrate();
      } catch (err) {
        await adapter.close().catch(() => {});
        throw new HttpError(500, `Database is not ready: ${err instanceof Error ? err.message : 'unknown error'}`);
      }
      this.current = { key, adapter };
      return adapter;
    })();
    this.opening = opening;
    try {
      return await opening;
    } finally {
      if (this.opening === opening) this.opening = null;
    }
  }

  async close(): Promise<void> {
    if (this.opening) await this.opening.catch(() => {});
    const current = this.current;
    this.current = null;
    if (current) await current.adapter.close().catch(() => {});
  }
}
