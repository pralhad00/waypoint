import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type DbKind = 'local' | 'supabase';

export interface ApiKeys {
  youtubeApiKey: string;
}

export interface LocalConfig {
  name: string;
  password: string;
  port: number;
}

export interface SupabaseConfig {
  url: string;
  serviceRoleKey: string;
  /** Optional Postgres connection string; lets the server run migrations against Supabase. */
  dbUrl: string | null;
}

export interface AppConfig {
  activeDb: DbKind;
  local: LocalConfig | null;
  supabase: SupabaseConfig | null;
  keys: ApiKeys;
}

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Location of config.json. Override with WAYPOINT_CONFIG (used by tests and deployments). */
export function configPath(): string {
  return process.env.WAYPOINT_CONFIG
    ? path.resolve(process.env.WAYPOINT_CONFIG)
    : path.join(REPO_ROOT, '.waypoint', 'config.json');
}

/** Directory that holds config.json and the app-managed local Postgres data. */
export function waypointDir(): string {
  return path.dirname(configPath());
}

export function defaultKeys(): ApiKeys {
  return {
    youtubeApiKey: '',
  };
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);

function normalizeKeys(raw: unknown): ApiKeys {
  const k = isObj(raw) ? raw : {};
  return {
    youtubeApiKey: str(k.youtubeApiKey),
  };
}

function normalizeConfig(raw: Record<string, unknown>): AppConfig {
  const local = isObj(raw.local)
    ? {
        name: str(raw.local.name),
        password: str(raw.local.password),
        port: typeof raw.local.port === 'number' ? raw.local.port : 5432,
      }
    : null;
  const supabase = isObj(raw.supabase)
    ? {
        url: str(raw.supabase.url),
        serviceRoleKey: str(raw.supabase.serviceRoleKey),
        dbUrl: typeof raw.supabase.dbUrl === 'string' && raw.supabase.dbUrl ? raw.supabase.dbUrl : null,
      }
    : null;
  return {
    activeDb: raw.activeDb === 'supabase' ? 'supabase' : 'local',
    local,
    supabase,
    keys: normalizeKeys(raw.keys),
  };
}

/** Reads the config file. Returns null when it does not exist yet. Throws on invalid JSON. */
export function readConfig(): AppConfig | null {
  const file = configPath();
  if (!existsSync(file)) return null;
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isObj(parsed)) throw new Error('Config file is not a JSON object.');
  return normalizeConfig(parsed);
}

export function writeConfig(config: AppConfig): void {
  const file = configPath();
  mkdirSync(path.dirname(file), { recursive: true });
  const json = `${JSON.stringify(config, null, 2)}\n`;
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, json, { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, file);
}

export function isConfigured(config: AppConfig | null): boolean {
  if (!config) return false;
  if (config.activeDb === 'local') return !!config.local?.name && !!config.local.password;
  return !!config.supabase?.url && !!config.supabase.serviceRoleKey;
}

function maskSecret(secret: string): { set: boolean; hint: string | null } {
  if (!secret) return { set: false, hint: null };
  return { set: true, hint: secret.length <= 4 ? '••••' : `••••${secret.slice(-4)}` };
}

/** Config view safe to send to the browser: no secret values. */
export function publicConfig(config: AppConfig) {
  return {
    activeDb: config.activeDb,
    local: config.local
      ? { name: config.local.name, port: config.local.port, hasPassword: config.local.password.length > 0 }
      : null,
    supabase: config.supabase
      ? {
          url: config.supabase.url,
          hasServiceRoleKey: config.supabase.serviceRoleKey.length > 0,
          hasDbUrl: !!config.supabase.dbUrl,
        }
      : null,
    keys: {
      youtubeApiKey: maskSecret(config.keys.youtubeApiKey),
    },
  };
}
