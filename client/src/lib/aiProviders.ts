import { request } from './api';

/**
 * Default AI model when the user has not entered one in Settings.
 * MUST be an OpenRouter ":free" variant: a fresh OpenRouter key has no credits,
 * so any paid model fails instantly with "insufficient credits".
 */
export const DEFAULT_AI_MODEL = 'google/gemma-4-31b-it:free';

export type AIProvider =
  | 'openrouter'
  | 'openai'
  | 'anthropic'
  | 'groq'
  | 'ollama'
  | 'lmstudio'
  | 'custom';

export const AI_PROVIDERS: AIProvider[] = [
  'openrouter',
  'openai',
  'anthropic',
  'groq',
  'ollama',
  'lmstudio',
  'custom',
];

/** Per-provider endpoint defaults for the Settings UI (labels + default URLs). */
export const PROVIDER_DEFAULTS: Record<AIProvider, { baseUrl: string; needsKey: boolean; label: string }> = {
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', needsKey: true, label: 'OpenRouter' },
  openai: { baseUrl: 'https://api.openai.com/v1', needsKey: true, label: 'OpenAI' },
  anthropic: { baseUrl: 'https://api.anthropic.com/v1', needsKey: true, label: 'Anthropic' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', needsKey: true, label: 'Groq' },
  ollama: { baseUrl: 'http://localhost:11434/v1', needsKey: false, label: 'Ollama' },
  lmstudio: { baseUrl: 'http://localhost:1234/v1', needsKey: false, label: 'LM Studio' },
  custom: { baseUrl: '', needsKey: false, label: 'Custom AI endpoint' },
};

/** Settings "Test connection": the server calls the configured provider. */
export async function testAiConnection(): Promise<{ ok: boolean; models: string[]; error?: string }> {
  try {
    return await request<{ ok: boolean; models: string[]; error?: string }>('/ai/test', {
      method: 'POST',
      body: {},
    });
  } catch (err) {
    return { ok: false, models: [], error: err instanceof Error ? err.message : 'Server unreachable' };
  }
}
