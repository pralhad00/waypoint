import { DEFAULT_AI_MODEL, type AIProvider, type ApiKeys } from '../config';

export interface TopicInput {
  id: string;
  title: string;
  description?: string;
  durationSeconds?: number;
}

export interface TopicAIOutput {
  id: string;
  cleanedTitle: string;
  mustKnow: string[];
}

export interface AIResult {
  topics: TopicAIOutput[];
  error?: string;
}

/** Per-provider endpoint defaults. OpenAI, Groq, OpenRouter, Ollama and
 *  LM Studio all speak the OpenAI /chat/completions protocol, so only the
 *  base URL differs; Anthropic is the sole special-cased shape. */
export const PROVIDER_DEFAULTS: Record<AIProvider, { baseUrl: string; needsKey: boolean; label: string }> = {
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', needsKey: true, label: 'OpenRouter' },
  openai: { baseUrl: 'https://api.openai.com/v1', needsKey: true, label: 'OpenAI' },
  anthropic: { baseUrl: 'https://api.anthropic.com/v1', needsKey: true, label: 'Anthropic' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', needsKey: true, label: 'Groq' },
  ollama: { baseUrl: 'http://localhost:11434/v1', needsKey: false, label: 'Ollama' },
  lmstudio: { baseUrl: 'http://localhost:1234/v1', needsKey: false, label: 'LM Studio' },
  // shortcut: custom endpoints are assumed key-less local servers; a cloud
  // endpoint without a key surfaces its own 401 (upgrade: per-provider config).
  custom: { baseUrl: '', needsKey: false, label: 'Custom AI endpoint' },
};

function buildPrompt(topics: TopicInput[], courseName?: string): string {
  const courseLine = courseName ? `Course: "${courseName}".` : '';
  const topicList = topics
    .map((t) => {
      const minutes = t.durationSeconds !== undefined ? Math.round(t.durationSeconds / 60) : null;
      const length = minutes !== null ? ` (${minutes} min)` : '';
      const desc = t.description ? ` Description: ${t.description.slice(0, 400)}` : '';
      return `${t.id}. "${t.title}"${length}.${desc}`;
    })
    .join('\n');

  return `You help a student plan their study. ${courseLine} For each video below, return a short readable title and a "must-know" list: short keyword phrases, each just 2 or 3 words naming the key ideas of that video (for example "Polymorphism", "DNS resolution"). No sentences, no explanation. Include any number of items the video actually needs, between 2 and 6. Use only the title, description and your general knowledge of the subject. Do not invent claims about what the video says. Respond with JSON only, no markdown, in this shape: [{"id": "<the id from the list>", "title": "...", "mustKnow": ["...", "..."]}]

Videos:
${topicList}`;
}

/** Must-know items are short reminders: clamp anything the model returns to a
 *  keyword-length phrase, cutting at a word boundary. */
function clampKeyword(item: string): string {
  const trimmed = item.trim().replace(/\s+/g, ' ');
  if (trimmed.length <= 40) return trimmed;
  const cut = trimmed.slice(0, 40);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 15 ? cut.slice(0, lastSpace) : cut).trim();
}

/** Defensive parse, three steps: strip markdown wrappers, pull the JSON out of
 *  any prose/reasoning text around it, then validate per topic. */
export function parseAIContent(content: string, topics: TopicInput[]): TopicAIOutput[] {
  let cleaned = content.replace(/```(?:json)?|```/g, '').trim();
  // Reasoning models may emit sentences before/around the answer; keep only
  // the first {...} / [...] block instead of giving up on messy output.
  const start = cleaned.search(/[[{]/);
  if (start > 0) {
    const end = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'));
    if (end > start) cleaned = cleaned.slice(start, end + 1);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return [];
  }

  let candidates: unknown[];
  if (Array.isArray(parsed)) {
    candidates = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    candidates = Array.isArray(obj.topics) ? obj.topics : Array.isArray(obj.videos) ? obj.videos : [];
  } else {
    return [];
  }

  const results: TopicAIOutput[] = [];
  for (const input of topics) {
    const byId = candidates.find(
      (c) => c && typeof c === 'object' && (c as Record<string, unknown>).id === input.id
    );
    // Positional fallback: models occasionally echo a different id shape
    const match = byId ?? candidates[topics.indexOf(input)];

    if (match && typeof match === 'object') {
      const m = match as Record<string, unknown>;
      const title = typeof m.cleanedTitle === 'string' ? m.cleanedTitle : (typeof m.title === 'string' ? m.title : '');
      const mustKnow = Array.isArray(m.mustKnow) ? m.mustKnow : [];
      if (title || mustKnow.length > 0) {
        results.push({
          id: input.id,
          cleanedTitle: title.slice(0, 80) || input.title.slice(0, 80),
          mustKnow: mustKnow
            .filter((x): x is string => typeof x === 'string' && x.length > 0)
            .map((x) => clampKeyword(x))
            .filter((x) => x.length > 0)
            .slice(0, 6),
        });
        continue;
      }
    }
    results.push({ id: input.id, cleanedTitle: input.title.slice(0, 80), mustKnow: [] });
  }
  return results;
}

/** Anthropic answers arrive as typed content blocks; sum the text ones. */
function anthropicText(data: unknown): string {
  const blocks = (data as { content?: unknown }).content;
  if (!Array.isArray(blocks)) return '';
  return blocks
    .filter((b): b is { type: 'text'; text: string } =>
      !!b && typeof b === 'object' && (b as { type?: unknown }).type === 'text' && typeof (b as { text?: unknown }).text === 'string')
    .map((b) => b.text)
    .join('');
}

/** Any request without an explicit server timeout dies here instead.
 *  Slow thinking models still fit; hung servers release the queue. */
export const AI_TIMEOUT_MS = 120_000;

export async function generateTopicAI(
  topics: TopicInput[],
  courseName: string | undefined,
  keys: ApiKeys,
  referer = 'http://localhost'
): Promise<AIResult> {
  if (topics.length === 0) {
    return { topics: [] };
  }

  const defaults = PROVIDER_DEFAULTS[keys.aiProvider];
  const apiKey = keys.aiApiKey.trim();
  // The user's Settings entry is the source of truth; the default is only used
  // when the box was never filled (and the default is a :free model).
  const model = keys.aiModel.trim() || DEFAULT_AI_MODEL;
  const baseUrl = (keys.aiBaseUrl.trim() || defaults.baseUrl).replace(/\/+$/, '');
  const isAnthropic = keys.aiProvider === 'anthropic';

  if (defaults.needsKey && !apiKey) {
    return { topics: [], error: `${defaults.label} API key not set. Please add it in Settings.` };
  }
  if (keys.aiProvider === 'custom' && !keys.aiBaseUrl.trim()) {
    return { topics: [], error: 'Custom provider needs a Server URL. Please set it in Settings.' };
  }

  const systemPrompt = 'You are a helpful study assistant. Output only valid JSON.';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let contentPath: string;
  let body: Record<string, unknown>;
  if (isAnthropic) {
    contentPath = '/messages';
    body = {
      model,
      system: systemPrompt,
      messages: [{ role: 'user', content: buildPrompt(topics, courseName) }],
      temperature: 0.3,
      // The Anthropic API requires this field; no app-side cap beyond it.
      max_tokens: 1024,
    };
  } else {
    contentPath = '/chat/completions';
    body = {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: buildPrompt(topics, courseName) },
      ],
      temperature: 0.3,
      // No client-side token cap: the server's default applies. A small
      // hardcoded cap starves reasoning models — they spend the whole budget
      // on hidden reasoning tokens and return empty content (finish_reason
      // 'length'), which fails every topic.
    };
  }
  if (isAnthropic) {
    headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
  } else {
    // Local servers (Ollama, LM Studio) run key-less: send the header only
    // when a key exists so an empty one never breaks an open endpoint.
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
    if (keys.aiProvider === 'openrouter') {
      headers['HTTP-Referer'] = referer;
      headers['X-Title'] = 'Waypoint Study Tracker';
    }
  }

  try {
    const startedAt = Date.now();
    // Local models can be slow to think; 2 min is generous but nothing hangs forever.
    const response = await fetch(`${baseUrl}${contentPath}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    });

    if (!response.ok) {
      const errorData = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
      const message = errorData.error?.message || `HTTP ${response.status}`;
      return { topics: [], error: `API error: ${message}` };
    }

    const data = (await response.json()) as {
      content?: unknown;
      choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
      stop_reason?: string;
      usage?: unknown;
    };
    // Anthropic returns content as typed blocks; only text blocks carry the
    // answer (tool_use / image blocks are skipped).
    const content = isAnthropic ? anthropicText(data) : data.choices?.[0]?.message?.content;

    if (!content) {
      // finish_reason tells us WHY the content is missing: 'length' means
      // reasoning tokens ate the budget (reasoning models), 'content_filter'
      // means moderation stripped it. Log temp-debug for live diagnosis.
      const finish = (isAnthropic ? data.stop_reason : data.choices?.[0]?.finish_reason) ?? 'none';
      console.info('[AI] unusable response:', {
        model,
        elapsedMs: Date.now() - startedAt,
        finish_reason: finish,
        usage: data.usage,
        raw: data,
      });
      const reason =
        finish === 'length'
          ? `The model spent its whole output on hidden reasoning and never produced an answer (finish_reason: length). If it is a thinking model (e.g. Qwen 3.x), turn off thinking mode in your server settings and try again.`
          : `The model returned no content (finish_reason: ${finish}).`;
      return { topics: [], error: reason };
    }

    const results = parseAIContent(String(content), topics);
    if (results.length === 0) {
      const snippet = String(content).replace(/\s+/g, ' ').trim().slice(0, 120);
      console.info('[AI] unparseable content:', { model, elapsedMs: Date.now() - startedAt, snippet });
      return { topics: [], error: `Invalid JSON response from AI: "${snippet}"` };
    }

    // One summary line per successful call — flip to the failure logs above
    // when a call goes wrong.
    console.info('[AI] ok:', {
      model,
      elapsedMs: Date.now() - startedAt,
      finish_reason: isAnthropic ? data.stop_reason : data.choices?.[0]?.finish_reason,
      usage: data.usage,
    });
    return { topics: results };
  } catch (err) {
    return { topics: [], error: err instanceof Error ? err.message : 'Unknown error' };
  }
}

/** Settings "Test connection": hits the exact endpoint the app will use and
 *  lists the server's available models, so a wrong URL or a server that is
 *  off is discovered here instead of topic-by-topic failures. Cloud
 *  providers also expose /models, so one shape covers all of them. */
export async function testAiConnection(keys: ApiKeys): Promise<{ ok: boolean; models: string[]; error?: string }> {
  const defaults = PROVIDER_DEFAULTS[keys.aiProvider];
  const baseUrl = (keys.aiBaseUrl.trim() || defaults.baseUrl).replace(/\/+$/, '');
  const apiKey = keys.aiApiKey.trim();
  if (defaults.needsKey && !apiKey) {
    return { ok: false, models: [], error: `${defaults.label} API key not set` };
  }
  // Same auth as generateTopicAI so keyed endpoints answer the test too.
  const headers: Record<string, string> = {};
  if (keys.aiProvider === 'anthropic') {
    if (apiKey) headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
  } else if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  try {
    const response = await fetch(`${baseUrl}/models`, { headers, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return { ok: false, models: [], error: `HTTP ${response.status}` };
    const data = (await response.json()) as { data?: unknown };
    const models: string[] = (Array.isArray(data?.data) ? data.data : [])
      .map((m: unknown) =>
        typeof m === 'object' && m !== null && typeof (m as { id?: unknown }).id === 'string'
          ? (m as { id: string }).id
          : ''
      )
      .filter((id: string) => id.length > 0);
    return { ok: true, models };
  } catch (err) {
    return { ok: false, models: [], error: err instanceof Error ? err.message : 'Server unreachable' };
  }
}
