import {
  extractPlaylistId,
  parseDuration,
  type FetchPlaylistResult,
  type PlaylistInfo,
  type PlaylistVideo,
} from '../../../shared/youtube';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';

/** Titles YouTube uses for placeholder entries that cannot be studied. */
const SKIPPABLE_TITLES = new Set(['Private video', 'Deleted video']);

/** Map a YouTube API error object to a plain-language message. */
function ytErrorMessage(data: unknown, fallback: string): string {
  const error = (data as { error?: { message?: string; errors?: { reason?: string }[] } })?.error;
  const reason = error?.errors?.[0]?.reason;
  if (reason === 'quotaExceeded') {
    return 'YouTube API daily quota exceeded. Try again tomorrow or use a different API key.';
  }
  if (reason === 'keyInvalid') {
    return 'Your YouTube API key is invalid. Check it in Settings.';
  }
  return error?.message || fallback;
}

async function fetchPlaylistInfo(
  playlistId: string,
  apiKey: string
): Promise<{ playlist: PlaylistInfo; error?: string }> {
  const empty: PlaylistInfo = { id: '', title: '', videoCount: 0 };
  if (!apiKey) {
    return { playlist: empty, error: 'YouTube API key not set. Please add it in Settings.' };
  }
  try {
    const response = await fetch(
      `${YOUTUBE_API_BASE}/playlists?part=snippet,contentDetails&id=${encodeURIComponent(playlistId)}&key=${encodeURIComponent(apiKey)}`
    );
    const data = (await response.json()) as {
      error?: unknown;
      items?: Array<{ id: string; snippet: { title: string }; contentDetails: { itemCount: number } }>;
    };
    if (data.error) {
      return { playlist: empty, error: ytErrorMessage(data, 'Failed to fetch playlist') };
    }
    if (!data.items || data.items.length === 0) {
      return { playlist: empty, error: 'Playlist not found or is private' };
    }
    const item = data.items[0];
    return {
      playlist: {
        id: item.id,
        title: item.snippet.title,
        videoCount: item.contentDetails.itemCount,
      },
      error: undefined,
    };
  } catch {
    return { playlist: empty, error: 'Network error fetching playlist' };
  }
}

interface PlaylistPage {
  videos: PlaylistVideo[];
  skippedInPage: number;
  nextPageToken?: string;
  error?: string;
}

/** Returns null on HTTP/network error so callers can distinguish it from missing videos. */
async function fetchVideoDurations(
  videoIds: string[],
  apiKey: string
): Promise<Record<string, number> | null> {
  if (!apiKey || videoIds.length === 0) return {};
  try {
    const response = await fetch(
      `${YOUTUBE_API_BASE}/videos?part=contentDetails&id=${videoIds.join(',')}&key=${encodeURIComponent(apiKey)}`
    );
    const data = (await response.json()) as {
      error?: unknown;
      items?: Array<{ id: string; contentDetails?: { duration?: string } }>;
    };
    if (data.error) return null;
    const durations: Record<string, number> = {};
    for (const item of data.items ?? []) {
      durations[item.id] = parseDuration(item.contentDetails?.duration ?? '');
    }
    return durations;
  } catch {
    return null;
  }
}

async function fetchPlaylistPage(
  playlistId: string,
  apiKey: string,
  pageToken?: string
): Promise<PlaylistPage> {
  const empty: PlaylistPage = { videos: [], skippedInPage: 0 };
  if (!apiKey) {
    return { ...empty, error: 'YouTube API key not set. Please add it in Settings.' };
  }
  try {
    const tokenPart = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const response = await fetch(
      `${YOUTUBE_API_BASE}/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(playlistId)}&maxResults=50${tokenPart}&key=${encodeURIComponent(apiKey)}`
    );
    const data = (await response.json()) as {
      error?: unknown;
      nextPageToken?: string;
      items?: Array<{
        contentDetails?: { videoId?: string };
        snippet?: { title?: string; description?: string; position?: number };
      }>;
    };
    if (data.error) {
      return { ...empty, error: ytErrorMessage(data, 'Failed to fetch videos') };
    }

    const entries = (data.items ?? [])
      .map((item, i) => ({
        videoId: item.contentDetails?.videoId ?? '',
        title: String(item.snippet?.title ?? ''),
        description: String(item.snippet?.description ?? '').slice(0, 1000),
        position: item.snippet?.position ?? i,
      }))
      .filter((entry) => entry.videoId !== '');

    const durations = await fetchVideoDurations(entries.map((e) => e.videoId), apiKey);
    if (durations === null) {
      return { ...empty, error: 'Network error fetching video durations' };
    }

    const videos: PlaylistVideo[] = [];
    let skipped = 0;
    for (const entry of entries) {
      const duration = durations[entry.videoId];
      const notPlayable = SKIPPABLE_TITLES.has(entry.title) || duration === undefined || duration <= 0;
      if (notPlayable) {
        skipped += 1;
        continue;
      }
      videos.push({
        id: entry.videoId,
        title: entry.title,
        description: entry.description,
        durationSeconds: duration,
        position: entry.position,
      });
    }

    return { videos, skippedInPage: skipped, nextPageToken: data.nextPageToken };
  } catch {
    return { ...empty, error: 'Network error fetching videos' };
  }
}

export async function fetchFullPlaylist(playlistInput: string, apiKey: string): Promise<FetchPlaylistResult> {
  const playlistId = extractPlaylistId(playlistInput);
  const empty: PlaylistInfo = { id: '', title: '', videoCount: 0 };
  if (!playlistId) {
    return { playlist: empty, videos: [], skippedCount: 0, error: 'Invalid playlist link or ID' };
  }

  const info = await fetchPlaylistInfo(playlistId, apiKey);
  if (info.error) {
    return { playlist: info.playlist, videos: [], skippedCount: 0, error: info.error };
  }

  const allVideos: PlaylistVideo[] = [];
  let skippedCount = 0;
  let pageToken: string | undefined;
  let page = 0;
  const MAX_PAGES = 100; // 100 pages x 50 = 5000 videos; a runaway loop stops here instead of hanging

  do {
    const pageResult = await fetchPlaylistPage(playlistId, apiKey, pageToken);
    if (pageResult.error) {
      return { playlist: info.playlist, videos: [], skippedCount: 0, error: pageResult.error };
    }
    allVideos.push(...pageResult.videos);
    skippedCount += pageResult.skippedInPage;
    pageToken = pageResult.nextPageToken;
    page += 1;
  } while (pageToken && page < MAX_PAGES);

  // Roadmap order = playlist order
  allVideos.sort((a, b) => a.position - b.position);

  return {
    playlist: info.playlist,
    videos: allVideos,
    skippedCount,
    error: undefined,
  };
}
