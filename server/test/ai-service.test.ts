import { beforeEach, describe, expect, test, vi } from 'vitest';
import { defaultKeys, type ApiKeys } from '../src/config';
import { generateTopicAI, testAiConnection, type TopicInput } from '../src/services/ai';

const topic: TopicInput = { id: 't1', title: 'Intro to DNS' };

const okResponse = (data: unknown) => ({ ok: true, status: 200, json: async () => data });

const fetchMock = vi.fn();

const keys = (overrides: Partial<ApiKeys>): ApiKeys => ({ ...defaultKeys(), ...overrides });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

describe('generateTopicAI provider routing', () => {
  test('OpenRouter: default base URL, Bearer auth, OpenAI body and response', async () => {
    fetchMock.mockResolvedValue(
      okResponse({
        choices: [
          {
            message: { content: '[{"id":"t1","title":"DNS intro","mustKnow":["A records"]}]' },
            finish_reason: 'stop',
          },
        ],
      })
    );

    const result = await generateTopicAI(
      [topic],
      undefined,
      keys({ aiProvider: 'openrouter', aiApiKey: 'sk-or', aiModel: 'x/y:free' }),
      'http://localhost:5173'
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(init.headers['Authorization']).toBe('Bearer sk-or');
    expect(init.headers['HTTP-Referer']).toBe('http://localhost:5173');
    expect(JSON.parse(init.body).messages).toHaveLength(2);
    expect(result.topics[0]).toMatchObject({ id: 't1', cleanedTitle: 'DNS intro' });
    expect(result.error).toBeUndefined();
  });

  test('OpenRouter without a key fails fast with a Settings hint', async () => {
    const result = await generateTopicAI([topic], undefined, keys({ aiProvider: 'openrouter', aiApiKey: '' }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.error).toMatch(/OpenRouter API key not set/i);
  });

  test('Ollama: local default URL, no auth header, model passed through', async () => {
    fetchMock.mockResolvedValue(
      okResponse({
        choices: [{ message: { content: '[{"id":"t1","title":"t","mustKnow":[]}]' }, finish_reason: 'stop' }],
      })
    );

    const result = await generateTopicAI(
      [topic],
      undefined,
      keys({ aiProvider: 'ollama', aiApiKey: '', aiModel: 'llama3.2' })
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:11434/v1/chat/completions');
    expect(init.headers['Authorization']).toBeUndefined();
    expect(JSON.parse(init.body).model).toBe('llama3.2');
    expect(result.error).toBeUndefined();
  });

  test('LM Studio: custom Server URL overrides the default (trailing slash trimmed)', async () => {
    fetchMock.mockResolvedValue(okResponse({ choices: [{ message: { content: '[]' } }] }));

    await generateTopicAI(
      [topic],
      undefined,
      keys({ aiProvider: 'lmstudio', aiBaseUrl: 'http://192.168.1.5:1234/v1/', aiModel: 'qwen2.5' })
    );

    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe('http://192.168.1.5:1234/v1/chat/completions');
  });

  test('OpenAI: default base URL and Bearer auth', async () => {
    fetchMock.mockResolvedValue(
      okResponse({ choices: [{ message: { content: '[{"id":"t1","title":"openai title","mustKnow":[]}]' } }] })
    );
    const result = await generateTopicAI(
      [topic],
      undefined,
      keys({ aiProvider: 'openai', aiApiKey: 'sk-openai', aiModel: 'gpt-4o-mini' })
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(init.headers['Authorization']).toBe('Bearer sk-openai');
    expect(result.topics[0]?.cleanedTitle).toBe('openai title');
  });

  test('Custom provider: requires a Server URL and uses it when present', async () => {
    const missing = await generateTopicAI([topic], undefined, keys({ aiProvider: 'custom' }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(missing.error).toMatch(/needs a Server URL/);

    fetchMock.mockResolvedValue(
      okResponse({ choices: [{ message: { content: '[{"id":"t1","title":"custom title","mustKnow":[]}]' } }] })
    );
    const res = await generateTopicAI(
      [topic],
      undefined,
      keys({ aiProvider: 'custom', aiBaseUrl: 'https://ai.example/v1/', aiApiKey: 'secret' })
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://ai.example/v1/chat/completions');
    expect(init.headers['Authorization']).toBe('Bearer secret');
    expect(res.topics[0]?.cleanedTitle).toBe('custom title');
  });

  test('Anthropic: /v1/messages with x-api-key, system separate, block content parsed', async () => {
    fetchMock.mockResolvedValue(
      okResponse({
        content: [
          { type: 'text', text: '[{"id":"t1","title":"claude title","mustKnow":[]}]' },
          { type: 'tool_use' }, // non-text blocks are skipped
        ],
        stop_reason: 'end_turn',
      })
    );

    const result = await generateTopicAI(
      [topic],
      undefined,
      keys({ aiProvider: 'anthropic', aiApiKey: 'sk-ant', aiModel: 'claude-sonnet-4-5' })
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.headers['x-api-key']).toBe('sk-ant');
    expect(init.headers['anthropic-version']).toBe('2023-06-01');
    const body = JSON.parse(init.body);
    expect(body.system).toContain('study assistant');
    expect(body.messages).toHaveLength(1);
    expect(result.topics[0]?.cleanedTitle).toBe('claude title');
  });

  test('HTTP error surfaces the provider message', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: { message: 'Invalid API Key' } }),
    });

    const result = await generateTopicAI(
      [topic],
      undefined,
      keys({ aiProvider: 'groq', aiApiKey: 'gsk' })
    );
    expect(result.error).toBe('API error: Invalid API Key');
  });
});

describe('generateTopicAI failure handling', () => {
  test('open models are NOT capped by an app-side max_tokens', async () => {
    fetchMock.mockResolvedValue(
      okResponse({ choices: [{ message: { content: '[{"id":"t1","title":"t","mustKnow":[]}]' }, finish_reason: 'stop' }] })
    );
    await generateTopicAI([topic], undefined, keys({ aiProvider: 'lmstudio', aiApiKey: '', aiModel: 'qwen2.5' }));
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.max_tokens).toBeUndefined();
  });

  test('finish_reason "length" produces an actionable message, not a generic failure', async () => {
    fetchMock.mockResolvedValue(
      okResponse({
        choices: [{ message: { content: null }, finish_reason: 'length' }],
        usage: { prompt_tokens: 300, completion_tokens: 500 },
      })
    );
    const result = await generateTopicAI([topic], undefined, keys({ aiProvider: 'lmstudio', aiApiKey: '', aiModel: 'qwen3.5' }));
    expect(result.error).toMatch(/thinking mode/i);
  });

  test('JSON wrapped in reasoning prose still parses', async () => {
    fetchMock.mockResolvedValue(
      okResponse({
        choices: [
          {
            message: { content: 'Let me work through this. The answer is: [{"id":"t1","title":"DNS resolved","mustKnow":[]}]' },
            finish_reason: 'stop',
          },
        ],
      })
    );
    const result = await generateTopicAI([topic], undefined, keys({ aiProvider: 'lmstudio', aiApiKey: '', aiModel: 'qwen3.5' }));
    expect(result.topics[0]).toMatchObject({ id: 't1', cleanedTitle: 'DNS resolved' });
  });

  test('fetch always carries a timeout so a hung server cannot stall the queue', async () => {
    fetchMock.mockResolvedValue(okResponse({ choices: [{ message: { content: '[]' } }] }));
    await generateTopicAI([topic], undefined, keys({ aiProvider: 'lmstudio', aiApiKey: '', aiModel: 'qwen2.5' }));
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});

describe('testAiConnection', () => {
  test('lists the server models on success', async () => {
    fetchMock.mockResolvedValue(okResponse({ data: [{ id: 'qwen/qwen3.5-9b' }, { id: 'other' }] }));
    const res = await testAiConnection(keys({ aiProvider: 'lmstudio', aiBaseUrl: 'http://localhost:1234/v1' }));
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:1234/v1/models');
    expect(res).toEqual({ ok: true, models: ['qwen/qwen3.5-9b', 'other'] });
  });

  test('reports the failure reason when the server is down', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const res = await testAiConnection(keys({ aiProvider: 'lmstudio' }));
    expect(res.ok).toBe(false);
    expect(res.error).toContain('Failed to fetch');
  });

  test('sends the API key to a keyed custom endpoint', async () => {
    fetchMock.mockResolvedValue(okResponse({ data: [{ id: 'm1' }] }));
    const res = await testAiConnection(
      keys({ aiProvider: 'custom', aiApiKey: 'secret', aiBaseUrl: 'https://ai.example/v1/' })
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://ai.example/v1/models');
    expect(init.headers['Authorization']).toBe('Bearer secret');
    expect(res).toEqual({ ok: true, models: ['m1'] });
  });

  test('fails fast without calling the server when a cloud key is missing', async () => {
    const res = await testAiConnection(keys({ aiProvider: 'openai', aiApiKey: '' }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.ok).toBe(false);
  });
});
