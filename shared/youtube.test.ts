import { describe, it, expect } from 'vitest';
import { parseDuration, extractPlaylistId } from './youtube';

describe('parseDuration', () => {
  it('parses hours, minutes and seconds', () => {
    expect(parseDuration('PT1H2M3S')).toBe(3723);
  });

  it('parses minutes only', () => {
    expect(parseDuration('PT15M')).toBe(900);
  });

  it('parses seconds only', () => {
    expect(parseDuration('PT45S')).toBe(45);
  });

  it('tolerates a leading day part', () => {
    // P1DT2H30M = 86400 + 7200 + 1800
    expect(parseDuration('P1DT2H30M')).toBe(95400);
  });

  it('parses a zero duration', () => {
    expect(parseDuration('PT0S')).toBe(0);
    expect(parseDuration('P0D')).toBe(0);
  });

  it('returns 0 for garbage or empty input', () => {
    expect(parseDuration('')).toBe(0);
    expect(parseDuration('not-a-duration')).toBe(0);
    expect(parseDuration('PT')).toBe(0);
  });
});

describe('extractPlaylistId', () => {
  it('extracts from a playlist URL', () => {
    expect(extractPlaylistId('https://www.youtube.com/playlist?list=PLabc123def')).toBe('PLabc123def');
  });

  it('extracts from a watch URL with a list parameter', () => {
    expect(extractPlaylistId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabc123')).toBe('PLabc123');
  });

  it('accepts a bare playlist ID', () => {
    expect(extractPlaylistId('PLabc123_def-xyz')).toBe('PLabc123_def-xyz');
  });

  it('stops at the next query parameter', () => {
    expect(extractPlaylistId('https://www.youtube.com/playlist?list=PLabc123&si=sharetoken')).toBe('PLabc123');
  });

  it('returns null for links without a playlist', () => {
    expect(extractPlaylistId('https://www.youtube.com/watch?v=abc')).toBeNull();
    expect(extractPlaylistId('https://www.youtube.com/playlist?list=')).toBeNull();
    expect(extractPlaylistId('')).toBeNull();
    expect(extractPlaylistId('just some text')).toBeNull();
  });
});
