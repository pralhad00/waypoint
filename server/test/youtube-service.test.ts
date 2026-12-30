import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fetchFullPlaylist } from '../src/services/youtube';

const jsonResponse = (data: unknown) => ({ ok: true, status: 200, json: async () => data });

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

describe('fetchFullPlaylist', () => {
  test('fails without calling YouTube when no API key is set', async () => {
    const result = await fetchFullPlaylist('PLabc123', '');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.error).toMatch(/YouTube API key not set/);
  });

  test('rejects links without a playlist id', async () => {
    const result = await fetchFullPlaylist('https://www.youtube.com/watch?v=abc', 'key');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.error).toBe('Invalid playlist link or ID');
  });

  test('pages through items, fetches durations and skips unplayable videos', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          items: [{ id: 'PLabc123', snippet: { title: 'My course' }, contentDetails: { itemCount: 3 } }],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          items: [
            { contentDetails: { videoId: 'v2' }, snippet: { title: 'Second', description: 'b', position: 1 } },
            { contentDetails: { videoId: 'v1' }, snippet: { title: 'First', description: 'a', position: 0 } },
            { contentDetails: { videoId: 'v3' }, snippet: { title: 'Private video', description: '', position: 2 } },
          ],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          items: [
            { id: 'v1', contentDetails: { duration: 'PT10M' } },
            { id: 'v2', contentDetails: { duration: 'PT1H2M3S' } },
            { id: 'v3', contentDetails: { duration: 'PT5M' } },
          ],
        })
      );

    const result = await fetchFullPlaylist('https://www.youtube.com/playlist?list=PLabc123', 'key');

    expect(result.error).toBeUndefined();
    expect(result.playlist).toEqual({ id: 'PLabc123', title: 'My course', videoCount: 3 });
    expect(result.videos.map((v) => v.id)).toEqual(['v1', 'v2']);
    expect(result.videos[1].durationSeconds).toBe(3723);
    expect(result.skippedCount).toBe(1);
    expect(fetchMock.mock.calls[0][0]).toContain('playlists?');
    expect(fetchMock.mock.calls[0][0]).toContain('key=key');
  });

  test('surfaces YouTube API errors', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: { errors: [{ reason: 'keyInvalid' }], message: 'bad key' } })
    );
    const result = await fetchFullPlaylist('PLabc123', 'bad');
    expect(result.error).toMatch(/YouTube API key is invalid/);
    expect(result.videos).toEqual([]);
  });
});
