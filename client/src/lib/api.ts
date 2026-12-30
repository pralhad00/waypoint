import type { AIProvider } from './aiProviders';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const API_BASE = '/api/v1';

/** JSON fetch against the Waypoint API; throws ApiError with the server's message. */
export async function request<T>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const { method = 'GET', body } = options;
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Cannot reach the Waypoint server. Is it running?', 0);
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const message =
      data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return data as T;
}

let writeQueue: Promise<void> = Promise.resolve();

/** Runs writes one at a time, in the order the user made them. */
export function enqueueWrite(run: () => Promise<unknown>, onError: (message: string) => void): void {
  writeQueue = writeQueue.then(async () => {
    try {
      await run();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not save to the server.');
    }
  });
}

/** Resolves once every queued write has been sent (for export, copy and switching DB). */
export function flushWrites(): Promise<void> {
  return writeQueue;
}

export interface PublicKeys {
  youtubeApiKey: { set: boolean; hint: string | null };
  aiProvider: AIProvider;
  aiApiKey: { set: boolean; hint: string | null };
  aiBaseUrl: string;
  aiModel: string;
}

export interface PublicConfig {
  activeDb: 'local' | 'supabase';
  local: { name: string; port: number; hasPassword: boolean } | null;
  supabase: { url: string; hasServiceRoleKey: boolean; hasDbUrl: boolean } | null;
  keys: PublicKeys;
}

export interface SetupStatus {
  configured: boolean;
  activeDb: 'local' | 'supabase' | null;
  hasLocal: boolean;
  hasSupabase: boolean;
  keysSet: { youtube: boolean; ai: boolean };
  configError: string | null;
}

export interface PgInstallInfo {
  platform: string;
  found: boolean;
  binDir: string | null;
  version: string | null;
  installCommand: string;
  note: string;
}

export interface KeyPatch {
  youtubeApiKey?: string;
  aiProvider?: AIProvider;
  aiApiKey?: string;
  aiBaseUrl?: string;
  aiModel?: string;
}
