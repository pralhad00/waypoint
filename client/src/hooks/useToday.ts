import { useEffect, useState } from 'react';
import { todayISO } from '@shared/dates';
import type { ISODate } from '@shared/types';

/** Today's local date, refreshed at midnight and whenever the tab regains focus. */
export function useToday(): ISODate {
  const [today, setToday] = useState<ISODate>(todayISO);

  useEffect(() => {
    const refresh = () => setToday(todayISO());
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
    const timer = window.setTimeout(refresh, nextMidnight.getTime() - now.getTime());
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [today]);

  return today;
}
