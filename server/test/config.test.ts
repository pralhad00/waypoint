import { writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  configPath,
  DEFAULT_AI_MODEL,
  defaultKeys,
  isConfigured,
  publicConfig,
  readConfig,
  writeConfig,
  type AppConfig,
} from '../src/config';
import { makeTempConfig } from './helpers';

let temp: ReturnType<typeof makeTempConfig>;

beforeEach(() => {
  temp = makeTempConfig();
});

afterEach(() => {
  temp.restoreEnv();
  temp.cleanup();
});

function sampleConfig(): AppConfig {
  return {
    activeDb: 'supabase',
    local: { name: 'waypoint', password: 'local-secret', port: 5433 },
    supabase: { url: 'https://proj.supabase.co', serviceRoleKey: 'service-role-secret', dbUrl: 'postgres://db-secret' },
    keys: {
      youtubeApiKey: 'yt-secret-key',
      aiProvider: 'groq',
      aiApiKey: 'ai-secret-key',
      aiBaseUrl: 'http://localhost:1234/v1',
      aiModel: 'some-model',
    },
  };
}

describe('config', () => {
  it('uses WAYPOINT_CONFIG as the config path', () => {
    expect(configPath()).toBe(temp.configFile);
  });

  it('returns null before anything is written', () => {
    expect(readConfig()).toBeNull();
    expect(isConfigured(null)).toBe(false);
  });

  it('writes and reads back the full config', () => {
    const config = sampleConfig();
    writeConfig(config);
    expect(readConfig()).toEqual(config);
  });

  it('fills defaults for missing keys and normalizes unknown providers', () => {
    writeFileSync(temp.configFile, JSON.stringify({ activeDb: 'nope', keys: { aiProvider: 'bogus' } }));
    const config = readConfig();
    expect(config).not.toBeNull();
    expect(config!.activeDb).toBe('local');
    expect(config!.keys).toEqual(defaultKeys());
    expect(config!.keys.aiModel).toBe(DEFAULT_AI_MODEL);
    expect(config!.local).toBeNull();
    expect(config!.supabase).toBeNull();
  });

  it('throws on unreadable JSON', () => {
    writeFileSync(temp.configFile, '{not json');
    expect(() => readConfig()).toThrow();
  });

  it('masks every secret in the public view', () => {
    const config = sampleConfig();
    const pub = publicConfig(config);
    const serialized = JSON.stringify(pub);
    for (const secret of ['local-secret', 'service-role-secret', 'db-secret', 'yt-secret-key', 'ai-secret-key']) {
      expect(serialized).not.toContain(secret);
    }
    expect(pub.keys.youtubeApiKey).toEqual({ set: true, hint: '••••-key' });
    expect(pub.keys.aiApiKey.set).toBe(true);
    expect(pub.keys.aiProvider).toBe('groq');
    expect(pub.supabase).toEqual({
      url: 'https://proj.supabase.co',
      hasServiceRoleKey: true,
      hasDbUrl: true,
    });
    expect(pub.local).toEqual({ name: 'waypoint', port: 5433, hasPassword: true });
  });

  it('reports unset secrets as not set', () => {
    const pub = publicConfig({
      activeDb: 'local',
      local: null,
      supabase: null,
      keys: defaultKeys(),
    });
    expect(pub.keys.youtubeApiKey).toEqual({ set: false, hint: null });
    expect(pub.keys.aiApiKey).toEqual({ set: false, hint: null });
  });

  it('isConfigured requires the active database to have its fields', () => {
    expect(isConfigured({ ...sampleConfig(), activeDb: 'local', local: null })).toBe(false);
    expect(isConfigured({ ...sampleConfig(), activeDb: 'supabase', supabase: null })).toBe(false);
    expect(isConfigured({ ...sampleConfig(), activeDb: 'local' })).toBe(true);
    expect(isConfigured(sampleConfig())).toBe(true);
  });
});
