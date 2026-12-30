export interface PlaylistVideo {
  id: string;
  title: string;
  description: string; // truncated to ~1000 chars
  durationSeconds: number;
  position: number;
}

export interface PlaylistInfo {
  id: string;
  title: string;
  videoCount: number;
}

export interface FetchPlaylistResult {
  playlist: PlaylistInfo;
  videos: PlaylistVideo[];
  skippedCount: number;
  error?: string;
}

/** Parse ISO 8601 durations (PT1H2M3S) to seconds, tolerating a leading day part (P1DT2H30M). */
export function parseDuration(isoDuration: string): number {
  if (!isoDuration) return 0;
  const match = isoDuration.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!match) return 0;
  const [, days, hours, minutes, seconds] = match;
  return (
    Number(days ?? 0) * 86400 +
    Number(hours ?? 0) * 3600 +
    Number(minutes ?? 0) * 60 +
    Number(seconds ?? 0)
  );
}

export function extractPlaylistId(input: string): string | null {
  // Handle full URL, playlist ID, or list= param
  const urlMatch = input.match(/[?&]list=([^&]+)/);
  if (urlMatch) return urlMatch[1];
  // Check if it's a bare playlist ID (starts with PL, typically)
  if (/^P[L][A-Za-z0-9_-]+$/.test(input.trim())) {
    return input.trim();
  }
  return null;
}
