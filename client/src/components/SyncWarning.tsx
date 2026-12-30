import { useState } from 'react';
import { useAppStore } from '../store';

/** Bottom banner when a server write fails; reload restores the server's truth. */
export function SyncWarning() {
  const apiError = useAppStore((state) => state.apiError);
  const load = useAppStore((state) => state.load);
  const [reloading, setReloading] = useState(false);

  if (!apiError) return null;

  const reload = async () => {
    setReloading(true);
    try {
      await load();
    } catch (err) {
      useAppStore.setState({
        apiError: err instanceof Error ? err.message : 'Could not reach the Waypoint server.',
      });
    } finally {
      setReloading(false);
    }
  };

  return (
    <div
      role="alert"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-xl rounded-[16px] border border-accent-soft-coral/40 bg-surface-card-high px-5 py-4 shadow-card"
    >
      <p className="text-body text-text-primary">
        Couldn&rsquo;t save your last change: {apiError}
      </p>
      <button
        type="button"
        onClick={() => void reload()}
        disabled={reloading}
        className="mt-2 text-small font-medium text-accent-primary-green hover:text-accent-neon-mint transition-colors disabled:opacity-50"
      >
        {reloading ? 'Reloading…' : 'Reload from server'}
      </button>
    </div>
  );
}
