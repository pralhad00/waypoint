import { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAppStore } from '../store';
import { v4 as uuidv4 } from 'uuid';
import { flushWrites, request } from '../lib/api';
import { extractPlaylistId, type FetchPlaylistResult, type PlaylistVideo } from '@shared/youtube';
import { requiredHoursPerDay, studyDaysLeft, remainingMinutes } from '@shared/plan';
import { todayISO, addDays } from '@shared/dates';
import { useToday } from '../hooks/useToday';
import type { Course } from '@shared/types';
import { Button, Input, DateInput, Notice, EmptyState, ConfirmDialog } from '../components';

interface FetchResult {
  title: string;
  videos: PlaylistVideo[];
  skippedCount: number;
}

export function AddCoursePage() {
  const navigate = useNavigate();
  const [playlistInput, setPlaylistInput] = useState('');
  const [courseName, setCourseName] = useState('');
  const [deadline, setDeadline] = useState('');
  const [startDate, setStartDate] = useState(() => todayISO());
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isFetchingPreview, setIsFetchingPreview] = useState(false);
  const [fetchResult, setFetchResult] = useState<FetchResult | null>(null);
  const [fetchedPlaylistId, setFetchedPlaylistId] = useState<string | null>(null);
  const [duplicateConfirmName, setDuplicateConfirmName] = useState<string | null>(null);
  const lastAutoTitle = useRef<string | null>(null);

  const { addCourse, generatePendingTopics, courses, settings } = useAppStore();

  const today = useToday();
  const deadlineError = deadline && deadline < today ? 'Deadline cannot be in the past' : null;
  const shownError = error ?? deadlineError;

  // Auto-fetch the playlist when the link changes (debounced). Cleanup marks the
  // request stale so a slow answer from an old link can never overwrite a newer one.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (!playlistInput.trim()) {
        setIsFetchingPreview(false);
        setFetchResult(null);
        setFetchedPlaylistId(null);
        return;
      }
      const playlistId = extractPlaylistId(playlistInput);
      if (!playlistId) {
        setIsFetchingPreview(false);
        setFetchResult(null);
        setFetchedPlaylistId(null);
        return;
      }
      if (playlistId === fetchedPlaylistId) {
        setIsFetchingPreview(false);
        return;
      }

      setIsFetchingPreview(true);
      setFetchResult(null);
      setError(null);

      try {
        const result = await request<FetchPlaylistResult>('/youtube/playlist', {
          method: 'POST',
          body: { input: playlistInput },
        });
        if (cancelled) return;
        if (result.error) {
          setError(result.error);
          setFetchedPlaylistId(null);
        } else {
          setFetchedPlaylistId(playlistId);
          setFetchResult({ title: result.playlist.title, videos: result.videos, skippedCount: result.skippedCount });

          // Auto-fill the course name unless the user typed their own
          setCourseName((prev) => {
            if (!prev.trim() || prev.trim() === playlistInput.trim() || prev.trim() === lastAutoTitle.current) {
              lastAutoTitle.current = result.playlist.title;
              return result.playlist.title;
            }
            return prev;
          });

          // Default deadline: 30 days from the start date (local-date math, never UTC)
          if (!deadline) {
            setDeadline(addDays(startDate, 30));
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to fetch playlist info');
          setFetchedPlaylistId(null);
        }
      } finally {
        if (!cancelled) setIsFetchingPreview(false);
      }
    }, 600);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [playlistInput, fetchedPlaylistId, deadline, startDate, courseName]);

  // Preview derived live from the fetched videos + current dates, so editing the
  // deadline or start date recomputes days-left and required hours immediately.
  const preview = useMemo(() => {
    if (!fetchResult) return null;
    const { videos, title: playlistTitle, skippedCount } = fetchResult;
    // The real plan formulas, fed the fetched topics as an all-fresh course:
    // remaining minutes and days-left produce the honest "about Xh/day" line.
    const syntheticCourse = {
      startDate,
      deadline,
      topics: videos.map((v) => ({
        id: v.id,
        videoId: v.id,
        originalTitle: v.title,
        title: v.title,
        description: v.description,
        durationSeconds: v.durationSeconds,
        completedAt: null,
        notTodayDate: null,
        mustKnow: [],
        ai: { status: 'pending' as const },
        tasks: [],
      })),
    } as unknown as Course;

    const totalDurationMinutes = videos.reduce((sum, v) => sum + v.durationSeconds, 0) / 60;
    const studyHours = remainingMinutes(syntheticCourse, settings) / 60;
    const daysLeft = studyDaysLeft(syntheticCourse, today);
    const required = requiredHoursPerDay(syntheticCourse, today, settings);

    return {
      playlistTitle,
      videoCount: videos.length,
      skippedCount,
      totalDurationMinutes: Math.round(totalDurationMinutes),
      studyHours: Math.round(studyHours * 10) / 10,
      daysLeft,
      dailyHours: required.hours,
    };
  }, [fetchResult, deadline, startDate, settings, today]);

  const createCourse = () => {
    if (!fetchResult) return;
    const playlistId = extractPlaylistId(playlistInput);
    if (!playlistId) return;

    setIsLoading(true);

    try {
      // Create topics with ai.status: 'pending' (store the description for the AI step)
      const topics = fetchResult.videos.map((video) => ({
        id: uuidv4(),
        videoId: video.id,
        originalTitle: video.title,
        title: video.title, // Will be replaced by AI
        description: video.description,
        durationSeconds: video.durationSeconds,
        completedAt: null,
        notTodayDate: null,
        mustKnow: [],
        ai: { status: 'pending' as const },
        tasks: [],
      }));

      const courseId = addCourse({
        name: courseName.trim(),
        playlistId,
        playlistUrl: `https://www.youtube.com/playlist?list=${playlistId}`,
        startDate,
        deadline,
        topics,
      });

      // AI runs in the server queue (one topic at a time); the client polls
      // status while it is busy, so navigating away or reloading is safe.
      if (topics.length > 0) {
        void flushWrites().then(() => generatePendingTopics(courseId));
      }

      navigate('/');
    } catch {
      setError('Failed to add course. Please try again.');
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const playlistId = extractPlaylistId(playlistInput);
    if (!playlistId) {
      setError('Enter a YouTube playlist link or ID');
      return;
    }

    if (!courseName.trim()) {
      setError('Course name is required');
      return;
    }

    if (!deadline) {
      setError('Deadline is required');
      return;
    }

    if (deadline < today) {
      setError('Deadline cannot be in the past');
      return;
    }

    // Duplicate playlist: warn, let the user choose to continue anyway (spec)
    const existing = courses.find((c) => c.playlistId === playlistId);
    if (existing) {
      setDuplicateConfirmName(existing.name);
      return;
    }

    if (!fetchResult || fetchResult.videos.length === 0) {
      setError(
        fetchResult && fetchResult.skippedCount > 0
          ? 'No playable videos in this playlist (all private or deleted).'
          : 'Please wait for the playlist to load, or enter a valid playlist.'
      );
      return;
    }

    createCourse();
  };

  return (
    <main className="pt-28 px-4 sm:px-6 max-w-[960px] mx-auto pb-20">
      {/* Back link (replaces the old bottom Cancel button) */}
      <Link to="/" className="inline-flex items-center gap-2 text-body text-text-secondary hover:text-text-primary mb-8 transition-colors">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <line x1="19" y1="12" x2="5" y2="12" />
          <polyline points="12 19 5 12 12 5" />
        </svg>
        Back
      </Link>

      {/* Masthead */}
      <header>
        <h1 className="text-display-1 text-text-primary">Add Course</h1>
        <p className="mt-3 text-body text-text-secondary">
          Paste a YouTube playlist — Waypoint reads the videos and derives your plan.
        </p>
      </header>

      {shownError && (
        <Notice variant="danger" className="mt-8">
          {shownError}
          {/API key|Settings|key/i.test(shownError) && (
            <>
              {' '}
              <Link to="/settings" className="underline">Open Settings</Link>
            </>
          )}
        </Notice>
      )}

      {/* Fields — flat preference rows, same language as Settings.
          A real <form> so Enter submits from any field. */}
      <form onSubmit={handleSubmit} className="mt-14 max-w-3xl" aria-label="Course details">
        <div className="divide-y divide-border-subtle">
          {/* Playlist link */}
          <div className="py-6 grid gap-y-3 sm:flex sm:items-center sm:justify-between sm:gap-x-10">
            <label htmlFor="playlist-link" className="block min-w-0">
              <span className="text-body font-medium text-text-primary">Playlist link or ID</span>
              <span className="mt-1 block text-small text-text-muted max-w-md">
                Full playlist URL or a bare playlist ID. The videos are fetched automatically when you paste.
              </span>
            </label>
            <div className="relative shrink-0 sm:w-80">
              <Input
                id="playlist-link"
                type="text"
                value={playlistInput}
                onChange={(e) => setPlaylistInput(e.target.value)}
                placeholder="https://www.youtube.com/playlist?list=…"
                disabled={isLoading || isFetchingPreview}
              />
              {isFetchingPreview && (
                <div
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 border-2 border-accent-primary-green border-t-transparent rounded-full animate-spin pointer-events-none"
                  aria-label="Reading playlist"
                />
              )}
            </div>
          </div>

          {/* Course name */}
          <div className="py-6 grid gap-y-3 sm:flex sm:items-center sm:justify-between sm:gap-x-10">
            <label htmlFor="course-name" className="block min-w-0">
              <span className="text-body font-medium text-text-primary">Course name</span>
              <span className="mt-1 block text-small text-text-muted max-w-md">
                Fills from the playlist title — rename it to whatever you'd call it.
              </span>
            </label>
            <div className="shrink-0 sm:w-80">
              <Input
                id="course-name"
                type="text"
                value={courseName}
                onChange={(e) => setCourseName(e.target.value)}
                placeholder="Auto-filled from playlist title"
                disabled={isLoading}
              />
            </div>
          </div>

          {/* Start date */}
          <div className="py-6 grid gap-y-3 sm:flex sm:items-center sm:justify-between sm:gap-x-10">
            <label htmlFor="start-date" className="block min-w-0">
              <span className="text-body font-medium text-text-primary">Start date</span>
              <span className="mt-1 block text-small text-text-muted max-w-md">
                The day the countdown starts — today by default.
              </span>
            </label>
            <div className="shrink-0 sm:w-80">
              <DateInput
                id="start-date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                disabled={isLoading}
              />
            </div>
          </div>

          {/* Deadline */}
          <div className="py-6 grid gap-y-3 sm:flex sm:items-center sm:justify-between sm:gap-x-10">
            <label htmlFor="deadline-date" className="block min-w-0">
              <span className="text-body font-medium text-text-primary">Deadline</span>
              <span className="mt-1 block text-small text-text-muted max-w-md">
                Defaults to 30 days out. Extend it if the required hours feel too heavy.
              </span>
            </label>
            <div className="shrink-0 sm:w-80">
              <DateInput
                id="deadline-date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                min={today}
                disabled={isLoading}
              />
            </div>
          </div>

          {/* Submit row */}
          <div className="py-6 flex justify-end">
            <Button
              variant="primary"
              type="submit"
              isLoading={isLoading}
              disabled={isLoading || !preview || fetchResult?.videos.length === 0}
              className="w-full sm:w-auto"
              size="lg"
            >
              {isLoading ? 'Building your plan…' : 'Generate roadmap'}
            </Button>
          </div>
        </div>
      </form>

      {/* Preview standing — the plan you're about to commit, as plain numbers */}
      {preview && (
        <section className="wp-rise mt-10" aria-labelledby="preview-heading">
          <h2 id="preview-heading" className="sr-only">Playlist preview</h2>
          <p className="text-subheading text-text-secondary min-w-0 break-words max-w-2xl">
            {preview.playlistTitle}
            <span className="text-text-muted"> · {preview.videoCount} video{preview.videoCount !== 1 ? 's' : ''}</span>
            {preview.skippedCount > 0 && (
              <span className="text-accent-gold-yellow"> · {preview.skippedCount} private/deleted skipped</span>
            )}
          </p>
          <div className="mt-6 flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
            <div>
              <p className="text-display-2 text-text-primary tabular-nums">{preview.dailyHours}<span className="text-heading-1">h</span></p>
              <p className="mt-1 text-body text-text-secondary">required per study day</p>
            </div>
            <div className="flex flex-wrap gap-x-10 gap-y-2 pb-3 tabular-nums">
              <div className="text-right">
                <p className="text-small text-text-muted">Video time</p>
                <p className="text-body font-medium text-text-primary">
                  {Math.floor(preview.totalDurationMinutes / 60)}h {Math.round(preview.totalDurationMinutes % 60)}m
                </p>
              </div>
              <div className="text-right">
                <p className="text-small text-text-muted">Study time (×{settings.studyMultiplier})</p>
                <p className="text-body font-medium text-text-primary">{preview.studyHours}h</p>
              </div>
              <div className="text-right">
                <p className="text-small text-text-muted">Days left</p>
                <p className="text-body font-medium text-text-primary">{preview.daysLeft}</p>
              </div>
            </div>
          </div>
          {(preview.dailyHours > 6 || preview.daysLeft <= 0) && (
            <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-body font-medium">
              {preview.dailyHours > 6 && (
                <span className="text-accent-gold-yellow" role="status">
                  High load — {preview.dailyHours}h/day. Consider a later deadline.
                </span>
              )}
              {preview.daysLeft <= 0 && (
                <span className="text-accent-soft-coral" role="status">
                  No study days left before this deadline.
                </span>
              )}
            </p>
          )}
        </section>
      )}

      {/* Waiting for a playlist — hairline block, no card fill */}
      {!preview && (
        <div className={`mt-10 border-y border-border-subtle ${isFetchingPreview ? 'opacity-60' : ''}`}>
          <EmptyState
            message={isFetchingPreview
              ? 'Reading the playlist…'
              : shownError
                ? 'Fix the issue above or paste another playlist to see a preview.'
                : 'Enter a YouTube playlist link or ID to see a preview.'}
          />
        </div>
      )}

      {/* Duplicate playlist: warn, allow continue (spec 5.5) */}
      {duplicateConfirmName && (
        <ConfirmDialog
          isOpen
          title="Playlist already added"
          message={`This playlist is already in your app as "${duplicateConfirmName}". Add a second copy anyway?`}
          confirmText="Add anyway"
          onConfirm={() => {
            setDuplicateConfirmName(null);
            createCourse();
          }}
          onCancel={() => setDuplicateConfirmName(null)}
        />
      )}
    </main>
  );
}
