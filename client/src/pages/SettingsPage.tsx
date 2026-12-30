import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAppStore } from '../store';
import { DEFAULT_AI_MODEL, PROVIDER_DEFAULTS, testAiConnection, type AIProvider } from '../lib/aiProviders';
import { flushWrites, request, type KeyPatch, type PublicConfig } from '../lib/api';
import { Button, Input, DateInput, ConfirmDialog } from '../components';
import { todayISO } from '@shared/dates';
import { parseBackup } from '../lib/backup';
import type { AppData } from '@shared/types';

function isNumberKeyboardEvent(e: KeyboardEvent<HTMLDivElement>): e is KeyboardEvent<HTMLInputElement> {
  return e.target instanceof HTMLInputElement;
}

interface SettingFieldProps {
  label: string;
  hint: string;
  /** Committed value from the store, as a display string. */
  value: string;
  /** Validate the draft; return an error message or null when valid. */
  validate: (draft: string) => string | null;
  /** Commit logic called when the user confirms. */
  onSave: (draft: string) => void;
  inputType?: 'number' | 'date' | 'text';
  inputMin?: string;
  inputMax?: string;
  inputStep?: string;
  inputPlaceholder?: string;
  inputClassName?: string;
}

/**
 * Local-draft setting as a flat preference row: label + description on the
 * left, control + Save on the right (stacks on small screens). Nothing is
 * written to the store until the user clicks Save (or presses Enter); shows
 * inline validation and a "Saved" state when the commit lands.
 */
function SettingField({
  label,
  hint,
  value,
  validate,
  onSave,
  inputType = 'number',
  inputMin,
  inputMax,
  inputStep,
  inputPlaceholder,
  inputClassName,
}: SettingFieldProps) {
  const [draft, setDraft] = useState(value);
  const [status, setStatus] = useState<'idle' | 'error' | 'saved'>('idle');
  const [error, setError] = useState<string | null>(null);
  const savedTimer = useRef<number | null>(null);

  // If the store value changes externally (import, rehydrate), resync the draft.
  useEffect(() => {
    setDraft(value);
  }, [value]);

  // Clean up the "Saved" flash timer.
  useEffect(() => () => {
    if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
  }, []);

  // Number fields draft as strings ("1.50" vs stored "1.5"): compare values, not text.
  const isUnchanged =
    inputType === 'number'
      ? Number(draft) === Number(value)
      : draft === value && status !== 'saved';

  const commit = () => {
    const validationError = validate(draft);
    if (validationError) {
      setStatus('error');
      setError(validationError);
      return;
    }
    onSave(draft);
    setStatus('saved');
    setError(null);
    if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
    savedTimer.current = window.setTimeout(() => setStatus('idle'), 2000);
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    setDraft(e.target.value);
    setStatus('idle');
    setError(null);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' && isNumberKeyboardEvent(e)) {
      e.preventDefault();
      commit();
    }
  };

  return (
    <div
      className="py-6 grid gap-y-3 sm:flex sm:items-center sm:justify-between sm:gap-x-10"
      onKeyDown={handleKeyDown}
    >
      <label className="block min-w-0">
        <span className="text-body font-medium text-text-primary">{label}</span>
        {hint && <span className="mt-1 block text-small text-text-muted max-w-md">{hint}</span>}
        {error && (
          <span className="mt-1 block text-small text-accent-soft-coral" role="alert">{error}</span>
        )}
        {status === 'saved' && !error && (
          <span className="mt-1 block text-small font-medium text-accent-primary-green" role="status">
            Saved ✓
          </span>
        )}
      </label>
      <div className="flex items-center gap-3 shrink-0">
        <Input
          type={inputType}
          value={draft}
          onChange={handleChange}
          min={inputMin}
          max={inputMax}
          step={inputStep}
          placeholder={inputPlaceholder}
          className={inputClassName ?? 'w-full sm:w-44'}
        />
        <Button
          variant={status === 'saved' ? 'default' : 'primary'}
          size="sm"
          onClick={commit}
          disabled={isUnchanged}
        >
          {status === 'saved' ? 'Saved ✓' : 'Save'}
        </Button>
      </div>
    </div>
  );
}

/** Per-provider Settings copy (labels come from PROVIDER_DEFAULTS). */
const AI_KEY_HINTS: Record<AIProvider, string> = {
  openrouter: '',
  openai: 'Get one from platform.openai.com (starts with sk-).',
  anthropic: 'Get one from console.anthropic.com (starts with sk-ant-).',
  groq: 'Get one from console.groq.com.',
  ollama: 'Local server — no API key needed.',
  lmstudio: 'Local server — no API key needed.',
  custom: 'Key for your custom OpenAI-compatible endpoint (leave empty if it needs none).',
};

const MODEL_HINTS: Record<AIProvider, string> = {
  openrouter: 'OpenRouter model identifier. Models ending in :free need no credits — e.g. google/gemma-4-31b-it:free. Reasoning models need a high token budget; use a non-reasoning model for speed.',
  openai: 'OpenAI model identifier, e.g. gpt-4o-mini.',
  anthropic: 'Anthropic model identifier, e.g. claude-sonnet-4-5.',
  groq: 'Groq model identifier, e.g. llama-3.3-70b-versatile.',
  ollama: 'Installed model name as shown by `ollama list`, e.g. llama3.2.',
  lmstudio: 'Model identifier shown in the LM Studio server tab, e.g. qwen2.5-7b-instruct.',
  custom: 'Model identifier your endpoint expects, e.g. gpt-4o-mini or llama3.2.',
};

const MODEL_PLACEHOLDERS: Record<AIProvider, string> = {
  openrouter: 'google/gemma-4-31b-it:free',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-sonnet-4-5',
  groq: 'llama-3.3-70b-versatile',
  ollama: 'llama3.2',
  lmstudio: 'qwen2.5-7b-instruct',
  custom: 'model-id',
};

/** Local servers run key-less: their API key row is not shown. */
const LOCAL_PROVIDERS: AIProvider[] = ['ollama', 'lmstudio'];

export function SettingsPage() {
  const { settings, setDailyGoalHours, setOverallDeadline, setStudyMultiplier, courses, updateCourse, reorderCourses } = useAppStore();
  const setAllData = useAppStore((state) => state.setAllData);
  const reset = useAppStore((state) => state.reset);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [youtubeDraft, setYoutubeDraft] = useState('');
  const [aiKeyDraft, setAiKeyDraft] = useState('');
  const [baseUrlDraft, setBaseUrlDraft] = useState('');
  const [showYoutubeKey, setShowYoutubeKey] = useState(false);
  const [showAIKey, setShowAIKey] = useState(false);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [pendingImport, setPendingImport] = useState<{ data: AppData; count: number } | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [aiTest, setAiTest] = useState<'testing' | { ok: boolean; text: string } | null>(null);
  const [dbBusy, setDbBusy] = useState(false);
  const [dbNotice, setDbNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    request<{ configured: boolean; config: PublicConfig }>('/config')
      .then((res) => {
        if (cancelled) return;
        setConfig(res.config);
        setBaseUrlDraft(res.config.keys.aiBaseUrl);
      })
      .catch((err) => {
        if (!cancelled) setConfigError(err instanceof Error ? err.message : 'Could not load server settings.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const saveKeysPatch = async (patch: KeyPatch): Promise<boolean> => {
    try {
      const res = await request<{ config: PublicConfig }>('/config/keys', { method: 'PUT', body: patch });
      setConfig(res.config);
      setConfigError(null);
      return true;
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : 'Could not save keys.');
      return false;
    }
  };

  const keys = config?.keys;
  const provider: AIProvider = keys?.aiProvider ?? 'openrouter';

  const handleYoutubeKeyBlur = () => {
    const value = youtubeDraft.trim();
    if (!value) return;
    void saveKeysPatch({ youtubeApiKey: value }).then((ok) => {
      if (ok) setYoutubeDraft('');
    });
  };

  const handleAIKeyBlur = () => {
    const value = aiKeyDraft.trim();
    if (!value) return;
    void saveKeysPatch({ aiApiKey: value }).then((ok) => {
      if (ok) setAiKeyDraft('');
    });
  };

  const handleProviderChange = (value: string) => {
    // Stored base URL/model belong to the previous provider — reset the URL
    // and prefill a working model suggestion so the row never shows a stale
    // OpenRouter id under a local server. Custom endpoints have no default.
    const nextProvider = value as AIProvider;
    const nextModel = nextProvider === 'custom' ? '' : MODEL_PLACEHOLDERS[nextProvider];
    setBaseUrlDraft('');
    void saveKeysPatch({ aiProvider: nextProvider, aiBaseUrl: '', aiModel: nextModel });
  };

  const handleBaseUrlBlur = () => {
    if (!config) return;
    const value = baseUrlDraft.trim();
    if (value !== config.keys.aiBaseUrl) void saveKeysPatch({ aiBaseUrl: value });
  };

  const handleTestConnection = async () => {
    setAiTest('testing');
    const patch: KeyPatch = {};
    if (config && baseUrlDraft.trim() !== config.keys.aiBaseUrl) patch.aiBaseUrl = baseUrlDraft.trim();
    if (youtubeDraft.trim()) patch.youtubeApiKey = youtubeDraft.trim();
    if (aiKeyDraft.trim()) patch.aiApiKey = aiKeyDraft.trim();
    if (Object.keys(patch).length > 0) {
      const ok = await saveKeysPatch(patch);
      if (!ok) {
        setAiTest({ ok: false, text: 'Could not save keys.' });
        return;
      }
      if (patch.youtubeApiKey) setYoutubeDraft('');
      if (patch.aiApiKey) setAiKeyDraft('');
    }
    const res = await testAiConnection();
    if (!res.ok) {
      setAiTest({ ok: false, text: `Not reachable: ${res.error}` });
      return;
    }
    setAiTest({
      ok: true,
      text: res.models.length
        ? `Connected — ${res.models.length} model(s), e.g. ${res.models.slice(0, 3).join(', ')}${res.models.length > 3 ? '…' : ''}`
        : 'Connected, but the server listed no models.',
    });
  };

  const handleClearYoutubeKey = () => {
    setYoutubeDraft('');
    void saveKeysPatch({ youtubeApiKey: '' });
  };

  const handleClearAIKey = () => {
    setAiKeyDraft('');
    void saveKeysPatch({ aiApiKey: '' });
  };

  // --- Database ---

  const activeDbLabel = config?.activeDb === 'supabase' ? 'Supabase' : 'Local Postgres';
  const activeDbDetails = config
    ? config.activeDb === 'local'
      ? config.local
        ? `${config.local.name} on port ${config.local.port}`
        : 'not configured'
      : config.supabase
        ? config.supabase.url
        : 'not configured'
    : '';

  const switchDb = async (activeDb: 'local' | 'supabase') => {
    setDbBusy(true);
    setDbNotice(null);
    try {
      await flushWrites();
      const res = await request<{ config: PublicConfig }>('/config/active-db', {
        method: 'POST',
        body: { activeDb },
      });
      setConfig(res.config);
      await useAppStore.getState().load();
      setDbNotice({ ok: true, text: `Switched to ${activeDb === 'local' ? 'Local Postgres' : 'Supabase'}.` });
    } catch (err) {
      setDbNotice({ ok: false, text: err instanceof Error ? err.message : 'Could not switch databases.' });
    } finally {
      setDbBusy(false);
    }
  };

  const copyToOther = async () => {
    setDbBusy(true);
    setDbNotice(null);
    try {
      await flushWrites();
      const res = await request<{
        ok: boolean;
        from: string;
        to: string;
        counts: { courses: number; topics: number; optionalTasks: number };
      }>('/config/copy', { method: 'POST', body: {} });
      setDbNotice({
        ok: true,
        text: `Copied ${res.counts.courses} course(s) and ${res.counts.topics} topic(s) to ${res.to === 'local' ? 'Local Postgres' : 'Supabase'}.`,
      });
    } catch (err) {
      setDbNotice({ ok: false, text: err instanceof Error ? err.message : 'Copy failed.' });
    } finally {
      setDbBusy(false);
    }
  };

  // --- Backup & restore (spec: manual, versioned JSON; keys never exported) ---

  const handleExport = async () => {
    try {
      await flushWrites();
      const data = await request<AppData>('/backup/export');
      const backup = {
        version: 1,
        settings: data.settings,
        courses: data.courses,
        optionalTasks: data.optionalTasks,
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `waypoint-backup-${todayISO()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice({ ok: true, text: 'Backup downloaded.' });
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Export failed.' });
    }
  };

  const handleImportFile = async (file: File) => {
    try {
      const data = parseBackup(await file.text(), useAppStore.getState().settings);
      setNotice(null);
      setPendingImport({ data, count: data.courses.length });
    } catch (err) {
      setPendingImport(null);
      setNotice({
        ok: false,
        text: err instanceof Error ? err.message : 'Could not read that file. Is it a valid Waypoint JSON backup?',
      });
    }
  };

  const confirmImport = () => {
    if (!pendingImport) return;
    setAllData(pendingImport.data);
    setNotice({
      ok: true,
      text: `Imported ${pendingImport.count} course${pendingImport.count !== 1 ? 's' : ''}. Settings were restored too.`,
    });
    setPendingImport(null);
  };

  const handleReset = () => {
    reset();
    setResetConfirm(false);
    setNotice({ ok: true, text: 'All data was removed.' });
  };

  const sortedCourses = [...courses].sort((a, b) => a.order - b.order);
  const moveCourse = (index: number, delta: -1 | 1) => {
    const next = [...sortedCourses];
    const [moved] = next.splice(index, 1);
    next.splice(index + delta, 0, moved);
    reorderCourses(next.map((c) => c.id));
  };

  return (
    <main className="pt-28 px-4 sm:px-6 max-w-[960px] mx-auto pb-20">
      {/* Masthead */}
      <header>
        <h1 className="text-display-1 text-text-primary">Settings</h1>
        <p className="mt-3 text-body text-text-secondary">
          Preferences and API keys are saved on your Waypoint server.
        </p>
      </header>

      {/* Plan */}
      <section className="mt-14 max-w-3xl" aria-labelledby="plan-heading">
        <h2 id="plan-heading" className="text-heading-1 text-text-primary mb-3">Plan</h2>

        <SettingField
          label="Daily goal"
          hint="Personal hours-per-day target for the Today progress bar. Separate from the plan-computed “Required per day” figure."
          value={String(settings.dailyGoalHours)}
          inputType="number"
          inputMin="0.5"
          inputMax="12"
          inputStep="0.5"
          validate={(draft) => {
            const n = Number(draft);
            if (draft.trim() === '' || Number.isNaN(n)) return 'Enter a number (for example 3 or 2.5).';
            if (n < 0.5) return 'Daily goal must be at least 0.5 hours.';
            if (n > 12) return 'Daily goal cannot exceed 12 hours.';
            return null;
          }}
          onSave={(draft) => setDailyGoalHours(Number(draft))}
        />

        <div className="border-t border-border-subtle">
          <SettingField
            label="Overall deadline"
            hint="Soft target across all courses. Optional — clear the field to remove it."
            value={settings.overallDeadline ?? ''}
            inputType="date"
            validate={() => null}
            onSave={(draft) => setOverallDeadline(draft || null)}
          />
        </div>

        <div className="border-t border-border-subtle">
          <SettingField
            label="Study multiplier"
            hint="Video time × this number = study time. Updating it immediately changes every plan figure."
            value={String(settings.studyMultiplier)}
            inputType="number"
            inputMin="1"
            inputMax="3"
            inputStep="0.1"
            validate={(draft) => {
              const n = Number(draft);
              if (draft.trim() === '' || Number.isNaN(n)) return 'Enter a number (for example 1.5 or 2).';
              if (n < 1) return 'Multiplier must be at least 1.';
              if (n > 3) return 'Multiplier cannot exceed 3.';
              return null;
            }}
            onSave={(draft) => setStudyMultiplier(Number(draft))}
          />
        </div>
      </section>

      {/* Per-course details: name, dates, study order (spec 5.4) */}
      <section className="mt-14 max-w-3xl" aria-labelledby="courses-heading">
        <h2 id="courses-heading" className="text-heading-1 text-text-primary mb-3">Courses</h2>
        {sortedCourses.length === 0 ? (
          <p className="border-y border-border-subtle py-6 text-body text-text-muted">No courses yet.</p>
        ) : (
          <ul className="divide-y divide-border-subtle border-y border-border-subtle">
            {sortedCourses.map((course, index) => {
              const prev = sortedCourses[index - 1];
              const warnings: string[] = [];
              if (prev && course.deadline < prev.deadline) {
                warnings.push("Deadline is earlier than the previous course's deadline.");
              }
              if (settings.overallDeadline && course.deadline > settings.overallDeadline) {
                warnings.push('Deadline is after the overall deadline.');
              }
              return (
                <li key={course.id} className="py-6 space-y-3">
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="flex-1 min-w-[180px]">
                      <Input
                        aria-label={`Name for ${course.name}`}
                        value={course.name}
                        onChange={(e) => updateCourse(course.id, { name: e.target.value })}
                      />
                    </div>
                    <div className="w-full sm:w-40">
                      <DateInput
                        id={`course-start-${course.id}`}
                        label="Start"
                        value={course.startDate}
                        onChange={(e) => { if (e.target.value) updateCourse(course.id, { startDate: e.target.value }); }}
                      />
                    </div>
                    <div className="w-full sm:w-40">
                      <DateInput
                        id={`course-deadline-${course.id}`}
                        label="Deadline"
                        value={course.deadline}
                        onChange={(e) => { if (e.target.value) updateCourse(course.id, { deadline: e.target.value }); }}
                      />
                    </div>
                    <div className="flex items-center gap-2 pb-1">
                      <Button
                        variant="text"
                        size="sm"
                        disabled={index === 0}
                        onClick={() => moveCourse(index, -1)}
                        aria-label={`Move ${course.name} up`}
                      >
                        Up
                      </Button>
                      <Button
                        variant="text"
                        size="sm"
                        disabled={index === sortedCourses.length - 1}
                        onClick={() => moveCourse(index, 1)}
                        aria-label={`Move ${course.name} down`}
                      >
                        Down
                      </Button>
                    </div>
                  </div>
                  {warnings.length > 0 && (
                    <p className="text-small text-accent-gold-yellow" role="status">
                      {warnings.join(' ')}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* API keys */}
      <section className="mt-14 max-w-3xl" aria-labelledby="keys-heading">
        <h2 id="keys-heading" className="text-heading-1 text-text-primary mb-3">API keys &amp; AI</h2>
        <p className="text-body text-text-secondary mb-3 max-w-md">
          Stored on your server and sent only to the services you configure. Saved keys are never shown again.
        </p>

        {configError && (
          <p className="mb-3 text-body text-accent-soft-coral" role="alert">{configError}</p>
        )}

        {/* YouTube key row */}
        <div className="py-6 grid gap-y-3 border-t border-border-subtle sm:flex sm:items-center sm:justify-between sm:gap-x-10">
          <label htmlFor="youtube-key" className="block min-w-0">
            <span className="text-body font-medium text-text-primary">YouTube Data API v3 key</span>
            <span className="mt-1 block text-small text-text-muted max-w-md">
              Fetches playlists and video durations.{' '}
              <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer">
                Get one from Google Cloud Console
              </a>{' '}
              (enable YouTube Data API v3).
            </span>
          </label>
          <div className="flex items-center gap-2 shrink-0">
            <Input
              id="youtube-key"
              type={showYoutubeKey ? 'text' : 'password'}
              value={youtubeDraft}
              onChange={(e) => setYoutubeDraft(e.target.value)}
              onBlur={handleYoutubeKeyBlur}
              placeholder={keys?.youtubeApiKey.set ? `Saved (${keys.youtubeApiKey.hint ?? 'set'}) — type to replace` : 'Enter key'}
              className="w-full sm:w-56"
            />
            <Button variant="text" size="sm" onClick={() => setShowYoutubeKey((v) => !v)}>
              {showYoutubeKey ? 'Hide' : 'Show'}
            </Button>
            {keys?.youtubeApiKey.set && (
              <Button variant="text" size="sm" onClick={handleClearYoutubeKey}>
                Clear
              </Button>
            )}
          </div>
        </div>

        {/* AI provider row */}
        <div className="py-6 grid gap-y-3 border-t border-border-subtle sm:flex sm:items-center sm:justify-between sm:gap-x-10">
          <label htmlFor="ai-provider" className="block min-w-0">
            <span className="text-body font-medium text-text-primary">AI provider</span>
            <span className="mt-1 block text-small text-text-muted max-w-md">
              Powers AI titles and must-know lists — cloud APIs or a local server.
            </span>
          </label>
          <div className="relative shrink-0 w-full sm:w-56">
            {/* appearance-none + drawn chevron: the native arrow is removed so
                the select reads as the same control family as the inputs. */}
            <select
              id="ai-provider"
              value={provider}
              onChange={(e) => handleProviderChange(e.target.value)}
              disabled={!config}
              className="w-full appearance-none bg-surface-card-high border border-border-subtle hover:border-white/10 rounded-[12px] pl-4 pr-10 py-3 text-body text-text-primary focus:border-accent-primary-green focus:outline-none focus:ring-2 focus:ring-accent-primary-green/20 transition-all duration-[120ms] ease-out cursor-pointer disabled:opacity-50"
            >
              {(Object.keys(PROVIDER_DEFAULTS) as AIProvider[]).map((p) => (
                <option key={p} value={p} className="bg-surface-card-high text-text-primary">
                  {PROVIDER_DEFAULTS[p].label}
                </option>
              ))}
            </select>
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-text-secondary"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 8l4 4 4-4" />
            </svg>
          </div>
        </div>

        {/* API key row — local servers (Ollama, LM Studio) need none, so the
            row disappears entirely instead of showing a confusing "Optional" box. */}
        {!LOCAL_PROVIDERS.includes(provider) && (
          <div className="py-6 grid gap-y-3 border-t border-border-subtle sm:flex sm:items-center sm:justify-between sm:gap-x-10">
            <label htmlFor="ai-key" className="block min-w-0">
              <span className="text-body font-medium text-text-primary">API key</span>
              <span className="mt-1 block text-small text-text-muted max-w-md">
                {provider === 'openrouter' ? (
                  <>
                    Needed for AI titles and must-know lists.{' '}
                    <a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer">
                      Get one from OpenRouter
                    </a>.
                  </>
                ) : (
                  AI_KEY_HINTS[provider]
                )}
              </span>
            </label>
            <div className="flex items-center gap-2 shrink-0">
              <Input
                id="ai-key"
                type={showAIKey ? 'text' : 'password'}
                value={aiKeyDraft}
                onChange={(e) => setAiKeyDraft(e.target.value)}
                onBlur={handleAIKeyBlur}
                placeholder={
                  keys?.aiApiKey.set
                    ? `Saved (${keys.aiApiKey.hint ?? 'set'}) — type to replace`
                    : PROVIDER_DEFAULTS[provider].needsKey
                      ? 'Enter key'
                      : 'Optional'
                }
                className="w-full sm:w-56"
              />
              <Button variant="text" size="sm" onClick={() => setShowAIKey((v) => !v)}>
                {showAIKey ? 'Hide' : 'Show'}
              </Button>
              {keys?.aiApiKey.set && (
                <Button variant="text" size="sm" onClick={handleClearAIKey}>
                  Clear
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Server URL row — local / custom endpoints only, saved on blur. */}
        {(provider === 'ollama' || provider === 'lmstudio' || provider === 'custom') && (
          <div className="py-6 grid gap-y-3 border-t border-border-subtle sm:flex sm:items-center sm:justify-between sm:gap-x-10">
            <label htmlFor="ai-server-url" className="block min-w-0">
              <span className="text-body font-medium text-text-primary">Server URL</span>
              <span className="mt-1 block text-small text-text-muted max-w-md">
                {provider === 'custom'
                  ? 'Base URL of your OpenAI-compatible endpoint, including /v1 if it uses one.'
                  : "Base URL of the local server's OpenAI-compatible API. Leave empty to use the default."}
              </span>
            </label>
            <div className="shrink-0">
              <Input
                id="ai-server-url"
                type="text"
                value={baseUrlDraft}
                onChange={(e) => setBaseUrlDraft(e.target.value)}
                onBlur={handleBaseUrlBlur}
                placeholder={PROVIDER_DEFAULTS[provider].baseUrl || 'https://your-endpoint.example/v1'}
                className="w-full sm:w-72"
              />
              <div className="mt-2 flex items-center gap-3 flex-wrap">
                <Button variant="text" size="sm" onClick={() => void handleTestConnection()}>
                  Test connection
                </Button>
                {aiTest && (
                  <span className={`text-small ${typeof aiTest === 'object' && !aiTest.ok ? 'text-text-muted' : 'text-text-secondary'}`}>
                    {aiTest === 'testing' ? 'Testing…' : aiTest.text}
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* AI model row */}
        <div className="border-t border-border-subtle">
          <SettingField
            label="AI model"
            hint={MODEL_HINTS[provider]}
            value={config?.keys.aiModel ?? DEFAULT_AI_MODEL}
            inputType="text"
            inputPlaceholder={MODEL_PLACEHOLDERS[provider]}
            inputClassName="w-full sm:w-72"
            validate={(draft) => (draft.trim() ? null : 'Enter a model identifier.')}
            onSave={(draft) => { void saveKeysPatch({ aiModel: draft.trim() }); }}
          />
        </div>
      </section>

      {/* Database */}
      <section className="mt-14 max-w-3xl" aria-labelledby="database-heading">
        <h2 id="database-heading" className="text-heading-1 text-text-primary mb-3">Database</h2>
        <p className="text-body text-text-secondary mb-3 max-w-md">
          Where your courses are stored. Switching changes which database the app reads and writes.
        </p>

        {config ? (
          <div className="divide-y divide-border-subtle border-y border-border-subtle">
            <div className="py-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-body text-text-primary">
                Active database: <span className="font-medium">{activeDbLabel}</span>
                <span className="text-text-muted"> — {activeDbDetails}</span>
              </p>
              <Link
                to="/setup"
                className="text-small text-text-secondary underline underline-offset-4 hover:text-text-primary"
              >
                Configure databases
              </Link>
            </div>
            <div className="py-4">
              {config.local && config.supabase ? (
                <div className="flex flex-wrap items-center gap-3">
                  {config.activeDb === 'local' ? (
                    <>
                      <Button variant="default" size="sm" disabled={dbBusy} onClick={() => void switchDb('supabase')}>
                        Switch to Supabase
                      </Button>
                      <Button variant="default" size="sm" disabled={dbBusy} onClick={() => void copyToOther()}>
                        Copy data to Supabase
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button variant="default" size="sm" disabled={dbBusy} onClick={() => void switchDb('local')}>
                        Switch to Local Postgres
                      </Button>
                      <Button variant="default" size="sm" disabled={dbBusy} onClick={() => void copyToOther()}>
                        Copy data to Local Postgres
                      </Button>
                    </>
                  )}
                </div>
              ) : (
                <p className="text-small text-text-muted">
                  Both Local Postgres and Supabase must be configured to switch or copy.{' '}
                  <Link to="/setup" className="underline">Set up the other database</Link>.
                </p>
              )}
              {dbNotice && (
                <p
                  className={`mt-3 text-body ${dbNotice.ok ? 'text-text-secondary' : 'text-accent-soft-coral'}`}
                  role="status"
                >
                  {dbNotice.text}
                </p>
              )}
            </div>
          </div>
        ) : (
          <p className="py-6 text-body text-text-muted">
            {configError ?? 'Loading database settings…'}
          </p>
        )}
      </section>

      {/* Data */}
      <section className="mt-14 max-w-3xl" aria-labelledby="data-heading">
        <h2 id="data-heading" className="text-heading-1 text-text-primary mb-3">Data</h2>
        <p className="text-body text-text-secondary mb-3 max-w-md">
          Manual backups only — API keys are never included in a backup.
        </p>

        <div className="py-6 grid gap-y-3 border-t border-border-subtle sm:flex sm:items-center sm:justify-between sm:gap-x-10">
          <div className="min-w-0">
            <p className="text-body font-medium text-text-primary">Export backup</p>
            <p className="mt-1 text-small text-text-muted max-w-md">
              Downloads all courses, plan inputs, and preferences as a versioned JSON file.
            </p>
          </div>
          <div className="shrink-0">
            <Button variant="default" size="sm" onClick={handleExport}>
              Export JSON
            </Button>
          </div>
        </div>

        <div className="py-6 grid gap-y-3 border-t border-border-subtle sm:flex sm:items-center sm:justify-between sm:gap-x-10">
          <div className="min-w-0">
            <p className="text-body font-medium text-text-primary">Import backup</p>
            <p className="mt-1 text-small text-text-muted max-w-md">
              Replaces all current data with a version 1 backup file.
            </p>
          </div>
          <div className="shrink-0">
            <Button
              variant="default"
              size="sm"
              onClick={() => importInputRef.current?.click()}
            >
              Import JSON
            </Button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handleImportFile(file);
              }}
            />
          </div>
        </div>

        <div className="py-6 grid gap-y-3 border-y border-border-subtle sm:flex sm:items-center sm:justify-between sm:gap-x-10">
          <div className="min-w-0">
            <p className="text-body font-medium text-accent-soft-coral">Reset all data</p>
            <p className="mt-1 text-small text-text-muted max-w-md">
              Removes every course, task, and preference. Cannot be undone — export a backup first.
            </p>
          </div>
          <div className="shrink-0">
            <Button
              variant="text"
              size="sm"
              className="text-accent-soft-coral hover:text-accent-soft-coral"
              onClick={() => setResetConfirm(true)}
            >
              Reset…
            </Button>
          </div>
        </div>

        {notice && (
          <p
            className={`mt-4 text-body ${notice.ok ? 'text-text-secondary' : 'text-accent-soft-coral'}`}
            role="status"
          >
            {notice.text}
          </p>
        )}
      </section>

      {/* Import confirm */}
      {pendingImport && (
        <ConfirmDialog
          isOpen
          title="Replace all data"
          message={`This replaces your current data: ${pendingImport.count} course${pendingImport.count !== 1 ? 's' : ''}. Continue?`}
          confirmText="Import"
          onConfirm={confirmImport}
          onCancel={() => setPendingImport(null)}
          variant="danger"
        />
      )}

      {/* Reset confirm */}
      {resetConfirm && (
        <ConfirmDialog
          isOpen
          title="Reset all data"
          message="This removes every course, task, and preference. This cannot be undone."
          confirmText="Reset"
          onConfirm={handleReset}
          onCancel={() => setResetConfirm(false)}
          variant="danger"
        />
      )}
    </main>
  );
}
