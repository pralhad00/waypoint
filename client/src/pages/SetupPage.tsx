import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Input, Notice } from '../components';
import { request, type PgInstallInfo, type PublicConfig, type SetupStatus } from '../lib/api';
import { AI_PROVIDERS, DEFAULT_AI_MODEL, PROVIDER_DEFAULTS, type AIProvider } from '../lib/aiProviders';

type Choice = 'local' | 'supabase';
type Step = 'database' | 'keys';
type CheckState = 'idle' | 'busy' | { ok: boolean; text: string };

const MODEL_PLACEHOLDERS: Record<AIProvider, string> = {
  openrouter: 'google/gemma-4-31b-it:free',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-sonnet-4-5',
  groq: 'llama-3.3-70b-versatile',
  ollama: 'llama3.2',
  lmstudio: 'qwen2.5-7b-instruct',
  custom: 'model-id',
};

const LOCAL_PROVIDERS: AIProvider[] = ['ollama', 'lmstudio'];

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function CheckLine({ state }: { state: CheckState }) {
  if (state === 'idle') return null;
  return (
    <p
      className={`text-small ${state === 'busy' ? 'text-text-muted' : state.ok ? 'text-accent-primary-green' : 'text-accent-soft-coral'}`}
      role="status"
    >
      {state === 'busy' ? 'Testing…' : state.text}
    </p>
  );
}

export function SetupPage() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [statusAttempt, setStatusAttempt] = useState(0);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [step, setStep] = useState<Step>('database');
  const [choice, setChoice] = useState<Choice>('local');
  const [error, setError] = useState<string | null>(null);

  // Local Postgres
  const [pgInfo, setPgInfo] = useState<PgInstallInfo | null>(null);
  const [pgLoading, setPgLoading] = useState(false);
  const [localName, setLocalName] = useState('waypoint');
  const [localPassword, setLocalPassword] = useState('postgres');
  const [localBusy, setLocalBusy] = useState(false);

  // Supabase
  const [supabaseUrl, setSupabaseUrl] = useState('');
  const [supabaseKey, setSupabaseKey] = useState('');
  const [supabaseDbUrl, setSupabaseDbUrl] = useState('');
  const [schemaSql, setSchemaSql] = useState('');
  const [schemaCopied, setSchemaCopied] = useState(false);
  const [supabaseTest, setSupabaseTest] = useState<CheckState>('idle');
  const [schemaCheck, setSchemaCheck] = useState<CheckState>('idle');
  const [supabaseBusy, setSupabaseBusy] = useState(false);

  // API keys
  const [youtubeKey, setYoutubeKey] = useState('');
  const [aiKey, setAiKey] = useState('');
  const [provider, setProvider] = useState<AIProvider>('openrouter');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState(DEFAULT_AI_MODEL);
  const [keysBusy, setKeysBusy] = useState(false);
  const [keysTest, setKeysTest] = useState<CheckState>('idle');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await request<SetupStatus>('/setup/status');
        if (cancelled) return;
        setStatus(s);
        setError(null);
        if (s.activeDb) setChoice(s.activeDb);
        if (s.configured) {
          const res = await request<{ configured: boolean; config: PublicConfig }>('/config');
          if (cancelled) return;
          setConfig(res.config);
          if (res.config.supabase?.url) setSupabaseUrl(res.config.supabase.url);
          setProvider(res.config.keys.aiProvider);
          setBaseUrl(res.config.keys.aiBaseUrl);
          setModel(res.config.keys.aiModel || DEFAULT_AI_MODEL);
        }
      } catch (err) {
        if (!cancelled) setError(errorText(err, 'Could not reach the Waypoint server.'));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [statusAttempt]);

  useEffect(() => {
    if (choice !== 'local' || step !== 'database') return;
    let cancelled = false;
    setPgLoading(true);
    request<PgInstallInfo>('/setup/local-pg')
      .then((info) => {
        if (!cancelled) setPgInfo(info);
      })
      .catch((err) => {
        if (!cancelled) setError(errorText(err, 'Could not check for PostgreSQL.'));
      })
      .finally(() => {
        if (!cancelled) setPgLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [choice, step, statusAttempt]);

  useEffect(() => {
    let cancelled = false;
    request<{ sql: string }>('/setup/supabase/schema')
      .then((res) => {
        if (!cancelled) setSchemaSql(res.sql);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const createLocal = async () => {
    setError(null);
    if (!localName.trim() || !localPassword) {
      setError('Enter a name and password for the local Postgres server.');
      return;
    }
    setLocalBusy(true);
    try {
      const res = await request<{ config: PublicConfig }>('/setup/local-pg/init', {
        method: 'POST',
        body: { name: localName.trim(), password: localPassword },
      });
      setConfig(res.config);
      setStatus((prev) => (prev ? { ...prev, configured: true, activeDb: 'local', hasLocal: true } : prev));
      setStep('keys');
    } catch (err) {
      setError(errorText(err, 'Could not create the local Postgres server.'));
    } finally {
      setLocalBusy(false);
    }
  };

  const selectExistingLocal = async () => {
    setError(null);
    setLocalBusy(true);
    try {
      const res = await request<{ config: PublicConfig }>('/setup/config', {
        method: 'POST',
        body: { activeDb: 'local' },
      });
      setConfig(res.config);
      setStep('keys');
    } catch (err) {
      setError(errorText(err, 'Could not select local Postgres.'));
    } finally {
      setLocalBusy(false);
    }
  };

  const testSupabase = async () => {
    setError(null);
    if (!supabaseUrl.trim() || !supabaseKey.trim()) {
      setError('Enter the Supabase project URL and service_role key.');
      return;
    }
    setSupabaseTest('busy');
    try {
      const res = await request<{ ok: boolean; error?: string }>('/setup/test-db', {
        method: 'POST',
        body: { kind: 'supabase', url: supabaseUrl.trim(), serviceRoleKey: supabaseKey.trim() },
      });
      setSupabaseTest(res.ok ? { ok: true, text: 'Connection succeeded.' } : { ok: false, text: res.error ?? 'Connection failed.' });
    } catch (err) {
      setSupabaseTest({ ok: false, text: errorText(err, 'Connection failed.') });
    }
  };

  const checkSchema = async () => {
    setError(null);
    if (!supabaseUrl.trim() || !supabaseKey.trim()) {
      setError('Enter the Supabase project URL and service_role key.');
      return;
    }
    setSchemaCheck('busy');
    try {
      const res = await request<{ ok: boolean; error?: string }>('/setup/supabase/check', {
        method: 'POST',
        body: { url: supabaseUrl.trim(), serviceRoleKey: supabaseKey.trim() },
      });
      setSchemaCheck(
        res.ok
          ? { ok: true, text: 'Schema looks good.' }
          : { ok: false, text: res.error ?? 'Schema check failed.' }
      );
    } catch (err) {
      setSchemaCheck({ ok: false, text: errorText(err, 'Schema check failed.') });
    }
  };

  const copySchema = async () => {
    try {
      await navigator.clipboard.writeText(schemaSql);
      setSchemaCopied(true);
      window.setTimeout(() => setSchemaCopied(false), 2000);
    } catch {
      setError('Could not copy to the clipboard. Select the SQL and copy it manually.');
    }
  };

  const saveSupabase = async () => {
    setError(null);
    if (!supabaseUrl.trim() || !supabaseKey.trim()) {
      setError('Enter the Supabase project URL and service_role key.');
      return;
    }
    setSupabaseBusy(true);
    try {
      const res = await request<{ config: PublicConfig }>('/setup/config', {
        method: 'POST',
        body: {
          activeDb: 'supabase',
          supabase: {
            url: supabaseUrl.trim(),
            serviceRoleKey: supabaseKey.trim(),
            dbUrl: supabaseDbUrl.trim() || null,
          },
        },
      });
      setConfig(res.config);
      setStatus((prev) =>
        prev ? { ...prev, configured: true, activeDb: 'supabase', hasSupabase: true } : prev
      );
      setStep('keys');
    } catch (err) {
      setError(errorText(err, 'Could not save the Supabase configuration.'));
    } finally {
      setSupabaseBusy(false);
    }
  };

  const changeProvider = (value: string) => {
    const p = value as AIProvider;
    setProvider(p);
    setBaseUrl('');
    setModel(p === 'custom' ? '' : MODEL_PLACEHOLDERS[p]);
  };

  const keysPatch = () => ({
    aiProvider: provider,
    aiBaseUrl: baseUrl.trim(),
    aiModel: model.trim() || DEFAULT_AI_MODEL,
    ...(youtubeKey.trim() ? { youtubeApiKey: youtubeKey.trim() } : {}),
    ...(aiKey.trim() ? { aiApiKey: aiKey.trim() } : {}),
  });

  const saveKeys = async () => {
    const res = await request<{ config: PublicConfig }>('/config/keys', {
      method: 'PUT',
      body: keysPatch(),
    });
    setConfig(res.config);
  };

  const finish = async () => {
    setError(null);
    setKeysBusy(true);
    try {
      await saveKeys();
      navigate('/');
    } catch (err) {
      setError(errorText(err, 'Could not save API keys.'));
    } finally {
      setKeysBusy(false);
    }
  };

  const testKeys = async () => {
    setError(null);
    setKeysTest('busy');
    try {
      await saveKeys();
      const res = await request<{ ok: boolean; models: string[]; error?: string }>('/ai/test', {
        method: 'POST',
        body: {},
      });
      setKeysTest(
        res.ok
          ? {
              ok: true,
              text: res.models.length
                ? `Connected — ${res.models.length} model(s), e.g. ${res.models.slice(0, 3).join(', ')}${res.models.length > 3 ? '…' : ''}`
                : 'Connected, but the server listed no models.',
            }
          : { ok: false, text: res.error ?? 'Connection failed.' }
      );
    } catch (err) {
      setKeysTest({ ok: false, text: errorText(err, 'Connection failed.') });
    }
  };

  return (
    <main className="pt-16 px-4 sm:px-6 max-w-[960px] mx-auto pb-20">
      {status?.configured && (
        <Link
          to="/settings"
          className="inline-flex items-center gap-2 text-body text-text-secondary hover:text-text-primary mb-8 transition-colors"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <line x1="19" y1="12" x2="5" y2="12" />
            <polyline points="12 19 5 12 12 5" />
          </svg>
          Back to Settings
        </Link>
      )}
      <header>
        <h1 className="text-display-1 text-text-primary">Set up Waypoint</h1>
        <p className="mt-3 text-body text-text-secondary">
          Your data and API keys live on this server, not in the browser.
        </p>
        <p className="mt-2 text-small text-text-muted">
          Step {step === 'database' ? '1' : '2'} of 2 &middot; {step === 'database' ? 'Database' : 'API keys'}
        </p>
      </header>

      {status?.configError && (
        <Notice variant="danger" className="mt-8">
          The config file could not be read: {status.configError}
        </Notice>
      )}

      {status?.configured && step === 'database' && (
        <Notice variant="info" className="mt-8">
          Waypoint is already configured. Running setup again updates which database is active.
        </Notice>
      )}

      {error && (
        <Notice variant="danger" className="mt-8">
          {error}
        </Notice>
      )}

      {!status && !error && (
        <p className="mt-14 text-body text-text-secondary">Checking setup status…</p>
      )}
      {!status && error && (
        <div className="mt-6">
          <Button variant="default" onClick={() => { setError(null); setStatusAttempt((n) => n + 1); }}>
            Retry
          </Button>
        </div>
      )}

      {status && step === 'database' && (
        <>
          {/* Choice */}
          <section className="mt-14 max-w-3xl" aria-labelledby="db-choice-heading">
            <h2 id="db-choice-heading" className="text-heading-1 text-text-primary mb-3">Database</h2>
            <p className="text-body text-text-secondary mb-6 max-w-lg">
              Pick where Waypoint stores your courses and progress. You can add or switch the other one later
              in Settings.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant={choice === 'local' ? 'primary' : 'default'}
                onClick={() => { setChoice('local'); setError(null); }}
              >
                Local Postgres
              </Button>
              <Button
                type="button"
                variant={choice === 'supabase' ? 'primary' : 'default'}
                onClick={() => { setChoice('supabase'); setError(null); }}
              >
                Supabase
              </Button>
            </div>
          </section>

          {choice === 'local' && (
            <section className="mt-12 max-w-3xl" aria-labelledby="local-heading">
              <h2 id="local-heading" className="text-heading-1 text-text-primary mb-3">Local Postgres</h2>
              <p className="text-body text-text-secondary mb-3 max-w-lg">
                Waypoint runs its own Postgres server in <code>.waypoint/pg</code>. Nothing needs to be installed
                except PostgreSQL itself.
              </p>

              {pgLoading && <p className="py-6 text-body text-text-muted">Looking for PostgreSQL…</p>}

              {!pgLoading && pgInfo && !pgInfo.found && (
                <div className="border-y border-border-subtle py-6 space-y-3">
                  <p className="text-body text-text-primary">
                    PostgreSQL was not found on this computer.
                  </p>
                  <p className="text-small text-text-muted">{pgInfo.note}</p>
                  <pre className="overflow-x-auto rounded-[12px] bg-surface-card-high border border-border-subtle px-4 py-3 text-small text-text-primary">
                    <code>{pgInfo.installCommand}</code>
                  </pre>
                  <div className="flex flex-wrap gap-3">
                    <Button
                      variant="default"
                      onClick={() => {
                        void navigator.clipboard?.writeText(pgInfo.installCommand).catch(() => {});
                      }}
                    >
                      Copy command
                    </Button>
                    <Button variant="primary" onClick={() => setStatusAttempt((n) => n + 1)}>
                      Retry
                    </Button>
                  </div>
                </div>
              )}

              {!pgLoading && pgInfo?.found && config?.local && (
                <div className="border-y border-border-subtle py-6 space-y-3">
                  <p className="text-body text-text-primary">
                    Local Postgres is already set up: <span className="font-medium">{config.local.name}</span> on
                    port {config.local.port}.
                  </p>
                  <Button variant="primary" isLoading={localBusy} onClick={() => void selectExistingLocal()}>
                    Use existing local Postgres
                  </Button>
                </div>
              )}

              {!pgLoading && pgInfo?.found && !config?.local && (
                <div className="divide-y divide-border-subtle border-y border-border-subtle">
                  <div className="py-6 grid gap-y-3 sm:flex sm:items-center sm:justify-between sm:gap-x-10">
                    <label htmlFor="pg-name" className="block min-w-0">
                      <span className="text-body font-medium text-text-primary">Server name</span>
                      <span className="mt-1 block text-small text-text-muted max-w-md">
                        Used for the data folder <code>.waypoint/pg/{localName.trim() || 'name'}</code>.
                      </span>
                    </label>
                    <div className="shrink-0 sm:w-64">
                      <Input
                        id="pg-name"
                        type="text"
                        value={localName}
                        onChange={(e) => setLocalName(e.target.value)}
                        disabled={localBusy}
                      />
                    </div>
                  </div>
                  <div className="py-6 grid gap-y-3 sm:flex sm:items-center sm:justify-between sm:gap-x-10">
                    <label htmlFor="pg-password" className="block min-w-0">
                      <span className="text-body font-medium text-text-primary">Password</span>
                      <span className="mt-1 block text-small text-text-muted max-w-md">
                        For the local <code>postgres</code> user. Kept in the server config file.
                      </span>
                    </label>
                    <div className="shrink-0 sm:w-64">
                      <Input
                        id="pg-password"
                        type="password"
                        value={localPassword}
                        onChange={(e) => setLocalPassword(e.target.value)}
                        disabled={localBusy}
                      />
                    </div>
                  </div>
                  <div className="py-6">
                    <Button variant="primary" isLoading={localBusy} onClick={() => void createLocal()}>
                      Create local database
                    </Button>
                  </div>
                </div>
              )}

              {!pgLoading && pgInfo?.found && (
                <p className="mt-4 text-small text-text-muted">
                  Found PostgreSQL {pgInfo.version ?? ''} at {pgInfo.binDir ?? ''}
                </p>
              )}
            </section>
          )}

          {choice === 'supabase' && (
            <section className="mt-12 max-w-3xl" aria-labelledby="supabase-heading">
              <h2 id="supabase-heading" className="text-heading-1 text-text-primary mb-3">Supabase</h2>
              <p className="text-body text-text-secondary mb-3 max-w-lg">
                Connect a Supabase project. The browser only talks to this server; the service_role key stays
                on the server.
              </p>

              <div className="divide-y divide-border-subtle border-y border-border-subtle">
                <div className="py-6 grid gap-y-3 sm:flex sm:items-center sm:justify-between sm:gap-x-10">
                  <label htmlFor="supabase-url" className="block min-w-0">
                    <span className="text-body font-medium text-text-primary">Project URL</span>
                    <span className="mt-1 block text-small text-text-muted max-w-md">
                      From Supabase → Project Settings → API.
                    </span>
                  </label>
                  <div className="shrink-0 sm:w-80">
                    <Input
                      id="supabase-url"
                      type="text"
                      value={supabaseUrl}
                      onChange={(e) => setSupabaseUrl(e.target.value)}
                      placeholder="https://your-project.supabase.co"
                      disabled={supabaseBusy}
                    />
                  </div>
                </div>
                <div className="py-6 grid gap-y-3 sm:flex sm:items-center sm:justify-between sm:gap-x-10">
                  <label htmlFor="supabase-key" className="block min-w-0">
                    <span className="text-body font-medium text-text-primary">service_role key</span>
                    <span className="mt-1 block text-small text-text-muted max-w-md">
                      The secret key, not the anon key. It bypasses RLS and stays on the server.
                    </span>
                  </label>
                  <div className="shrink-0 sm:w-80">
                    <Input
                      id="supabase-key"
                      type="password"
                      value={supabaseKey}
                      onChange={(e) => setSupabaseKey(e.target.value)}
                      placeholder="service_role key"
                      disabled={supabaseBusy}
                    />
                  </div>
                </div>
                <div className="py-6 grid gap-y-3 sm:flex sm:items-center sm:justify-between sm:gap-x-10">
                  <label htmlFor="supabase-dburl" className="block min-w-0">
                    <span className="text-body font-medium text-text-primary">Postgres connection string (optional)</span>
                    <span className="mt-1 block text-small text-text-muted max-w-md">
                      If provided, the server applies the schema automatically when you save. Otherwise copy
                      the SQL below into the Supabase SQL editor first.
                    </span>
                  </label>
                  <div className="shrink-0 sm:w-80">
                    <Input
                      id="supabase-dburl"
                      type="password"
                      value={supabaseDbUrl}
                      onChange={(e) => setSupabaseDbUrl(e.target.value)}
                      placeholder="postgresql://postgres:...@db.project.supabase.co:5432/postgres"
                      disabled={supabaseBusy}
                    />
                  </div>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-4">
                <Button variant="default" isLoading={supabaseTest === 'busy'} onClick={() => void testSupabase()}>
                  Test connection
                </Button>
                <CheckLine state={supabaseTest} />
              </div>

              <div className="mt-10">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-subheading text-text-primary">Database schema</h3>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button variant="text" size="sm" onClick={() => void copySchema()} disabled={!schemaSql}>
                      {schemaCopied ? 'Copied ✓' : 'Copy SQL'}
                    </Button>
                    <Button variant="text" size="sm" isLoading={schemaCheck === 'busy'} onClick={() => void checkSchema()}>
                      Check schema
                    </Button>
                  </div>
                </div>
                {schemaCheck !== 'idle' && <div className="mt-2"><CheckLine state={schemaCheck} /></div>}
                <p className="mt-2 text-small text-text-muted">
                  Run this in the Supabase SQL editor (or let the connection string above apply it), then
                  check the schema.
                </p>
                <pre className="mt-3 max-h-64 overflow-auto rounded-[12px] bg-surface-card-high border border-border-subtle px-4 py-3 text-small text-text-primary">
                  <code>{schemaSql || 'Loading SQL…'}</code>
                </pre>
              </div>

              <div className="mt-8">
                <Button variant="primary" size="lg" isLoading={supabaseBusy} onClick={() => void saveSupabase()}>
                  Save &amp; continue
                </Button>
              </div>
            </section>
          )}
        </>
      )}

      {status && step === 'keys' && (
        <section className="mt-14 max-w-3xl" aria-labelledby="keys-heading">
          <h2 id="keys-heading" className="text-heading-1 text-text-primary mb-3">API keys</h2>
          <p className="text-body text-text-secondary mb-3 max-w-lg">
            Both keys are optional now — you can add or change them later in Settings. They stay on this
            server.
          </p>

          <div className="divide-y divide-border-subtle border-y border-border-subtle">
            <div className="py-6 grid gap-y-3 sm:flex sm:items-center sm:justify-between sm:gap-x-10">
              <label htmlFor="setup-youtube-key" className="block min-w-0">
                <span className="text-body font-medium text-text-primary">YouTube Data API v3 key</span>
                <span className="mt-1 block text-small text-text-muted max-w-md">
                  Fetches playlists and video durations.
                </span>
              </label>
              <div className="shrink-0 sm:w-80">
                <Input
                  id="setup-youtube-key"
                  type="password"
                  value={youtubeKey}
                  onChange={(e) => setYoutubeKey(e.target.value)}
                  placeholder={config?.keys.youtubeApiKey.set ? `Saved (${config.keys.youtubeApiKey.hint ?? 'set'}) — enter to replace` : 'Enter key'}
                  disabled={keysBusy}
                />
              </div>
            </div>

            <div className="py-6 grid gap-y-3 sm:flex sm:items-center sm:justify-between sm:gap-x-10">
              <label htmlFor="setup-ai-provider" className="block min-w-0">
                <span className="text-body font-medium text-text-primary">AI provider</span>
                <span className="mt-1 block text-small text-text-muted max-w-md">
                  Powers AI titles and must-know lists — cloud APIs or a local server.
                </span>
              </label>
              <div className="relative shrink-0 w-full sm:w-64">
                <select
                  id="setup-ai-provider"
                  value={provider}
                  onChange={(e) => changeProvider(e.target.value)}
                  disabled={keysBusy}
                  className="w-full appearance-none bg-surface-card-high border border-border-subtle hover:border-white/10 rounded-[12px] pl-4 pr-10 py-3 text-body text-text-primary focus:border-accent-primary-green focus:outline-none focus:ring-2 focus:ring-accent-primary-green/20 transition-all duration-[120ms] ease-out cursor-pointer"
                >
                  {AI_PROVIDERS.map((p) => (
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

            {!LOCAL_PROVIDERS.includes(provider) && (
              <div className="py-6 grid gap-y-3 sm:flex sm:items-center sm:justify-between sm:gap-x-10">
                <label htmlFor="setup-ai-key" className="block min-w-0">
                  <span className="text-body font-medium text-text-primary">AI API key</span>
                  <span className="mt-1 block text-small text-text-muted max-w-md">
                    {PROVIDER_DEFAULTS[provider].needsKey
                      ? `Needed for ${PROVIDER_DEFAULTS[provider].label}.`
                      : 'Leave empty if your endpoint needs no key.'}
                  </span>
                </label>
                <div className="shrink-0 sm:w-80">
                  <Input
                    id="setup-ai-key"
                    type="password"
                    value={aiKey}
                    onChange={(e) => setAiKey(e.target.value)}
                    placeholder={config?.keys.aiApiKey.set ? `Saved (${config.keys.aiApiKey.hint ?? 'set'}) — enter to replace` : 'Enter key'}
                    disabled={keysBusy}
                  />
                </div>
              </div>
            )}

            {(provider === 'ollama' || provider === 'lmstudio' || provider === 'custom') && (
              <div className="py-6 grid gap-y-3 sm:flex sm:items-center sm:justify-between sm:gap-x-10">
                <label htmlFor="setup-ai-url" className="block min-w-0">
                  <span className="text-body font-medium text-text-primary">Server URL</span>
                  <span className="mt-1 block text-small text-text-muted max-w-md">
                    {provider === 'custom'
                      ? 'Base URL of your OpenAI-compatible endpoint, including /v1 if it uses one.'
                      : "Leave empty to use the local server's default URL."}
                  </span>
                </label>
                <div className="shrink-0 sm:w-80">
                  <Input
                    id="setup-ai-url"
                    type="text"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder={PROVIDER_DEFAULTS[provider].baseUrl || 'https://your-endpoint.example/v1'}
                    disabled={keysBusy}
                  />
                </div>
              </div>
            )}

            <div className="py-6 grid gap-y-3 sm:flex sm:items-center sm:justify-between sm:gap-x-10">
              <label htmlFor="setup-ai-model" className="block min-w-0">
                <span className="text-body font-medium text-text-primary">AI model</span>
                <span className="mt-1 block text-small text-text-muted max-w-md">
                  Model identifier for the selected provider.
                </span>
              </label>
              <div className="shrink-0 sm:w-80">
                <Input
                  id="setup-ai-model"
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder={MODEL_PLACEHOLDERS[provider]}
                  disabled={keysBusy}
                />
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-4">
            <Button variant="default" isLoading={keysTest === 'busy'} onClick={() => void testKeys()}>
              Test connection
            </Button>
            <CheckLine state={keysTest} />
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button variant="primary" size="lg" isLoading={keysBusy} onClick={() => void finish()}>
              Finish setup
            </Button>
            <Button variant="text" size="sm" onClick={() => navigate('/')} disabled={keysBusy}>
              Skip for now
            </Button>
          </div>
        </section>
      )}
    </main>
  );
}
