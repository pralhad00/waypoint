import { randomUUID } from 'node:crypto';
import type { Topic } from '../../../shared/types';
import { defaultKeys, readConfig, type ApiKeys } from '../config';
import type { DatabaseManager } from '../db/manager';
import { generateTopicAI, type AIResult, type TopicInput } from './ai';

export interface AiQueueConfig {
  /** Injected in tests; defaults to the real provider call. */
  generate?: (topics: TopicInput[], courseName: string | undefined, keys: ApiKeys) => Promise<AIResult>;
  /** Injected in tests; defaults to reading `.waypoint/config.json` per job. */
  keys?: () => ApiKeys;
  pacingMs?: number;
  retryDelaysMs?: number[];
  rateLimitBackoffMs?: number;
}

interface Job {
  courseId: string;
  topicId: string;
}

// Free-tier OpenRouter caps `:free` models at 20 requests/minute; pacing near
// 3.5s keeps a queue comfortably under that. Same classification as the old
// client queue: selective retries for bad model output, one backoff on rate
// limits, and a hard stop on key/credit errors that would fail every topic.
const FREE_TIER_PACING_MS = 3500;
const RETRY_DELAYS_MS = [1000, 2500];
const RATE_LIMIT_BACKOFF_MS = 5000;
const RETRYABLE_ERROR = /invalid json|empty|no content|reasoning/i;
const RATE_LIMIT_ERROR = /429|rate limit/i;
const FATAL_ERROR = /HTTP 40[123]|API error: 40[123]|insufficient|credits|invalid (x-api-)?key|api key|key invalid/i;

function wait(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function configKeys(): ApiKeys {
  try {
    return readConfig()?.keys ?? defaultKeys();
  } catch {
    return defaultKeys();
  }
}

/**
 * Single-worker AI generation queue. Topics are processed one at a time in
 * enqueue order; every status change is persisted on the topic row so the
 * client can poll `ai-status` and a restart can safely re-queue work.
 */
export class AiQueue {
  private readonly queue: Job[] = [];
  private active: Job | null = null;
  private running = false;
  private readonly generate: NonNullable<AiQueueConfig['generate']>;
  private readonly keys: () => ApiKeys;
  private readonly pacingMs: number;
  private readonly retryDelaysMs: number[];
  private readonly rateLimitBackoffMs: number;

  constructor(
    private readonly manager: DatabaseManager,
    config: AiQueueConfig = {}
  ) {
    this.generate = config.generate ?? ((topics, courseName, keys) => generateTopicAI(topics, courseName, keys));
    this.keys = config.keys ?? configKeys;
    this.pacingMs = config.pacingMs ?? FREE_TIER_PACING_MS;
    this.retryDelaysMs = config.retryDelaysMs ?? RETRY_DELAYS_MS;
    this.rateLimitBackoffMs = config.rateLimitBackoffMs ?? RATE_LIMIT_BACKOFF_MS;
  }

  /** True while the queue holds or is processing a topic for this course. */
  hasCourse(courseId: string): boolean {
    return this.active?.courseId === courseId || this.queue.some((job) => job.courseId === courseId);
  }

  private isQueued(topicId: string): boolean {
    return this.active?.topicId === topicId || this.queue.some((job) => job.topicId === topicId);
  }

  /**
   * Marks the given topics `loading` and queues them. Topics already queued are
   * skipped. Returns the topic ids that were newly queued.
   */
  async enqueue(courseId: string, topicIds: string[]): Promise<string[]> {
    const db = await this.manager.get();
    const queued: string[] = [];
    for (const topicId of topicIds) {
      if (this.isQueued(topicId)) continue;
      const updated = await db.updateTopic(topicId, { ai: { status: 'loading' } });
      if (!updated) continue;
      this.queue.push({ courseId, topicId });
      queued.push(topicId);
    }
    if (queued.length > 0) void this.run();
    return queued;
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length > 0) {
        const job = this.queue.shift()!;
        this.active = job;
        let fatalError: string | undefined;
        try {
          fatalError = await this.processJob(job);
        } catch (err) {
          // DB/adapter failure: fail this topic and keep the queue moving.
          fatalError = undefined;
          console.error('[ai queue] job failed:', err instanceof Error ? err.message : err);
        } finally {
          this.active = null;
        }

        if (fatalError) {
          await this.failRemaining(fatalError);
          break;
        }
        if (this.queue.length > 0) await wait(this.pacingMs);
      }
    } finally {
      this.running = false;
    }
  }

  private async failRemaining(error: string): Promise<void> {
    const remaining = this.queue.splice(0, this.queue.length);
    if (remaining.length === 0) return;
    try {
      const db = await this.manager.get();
      for (const job of remaining) {
        await db.updateTopic(job.topicId, { ai: { status: 'failed', error } });
      }
    } catch (err) {
      console.error('[ai queue] could not fail remaining topics:', err instanceof Error ? err.message : err);
    }
  }

  /** Returns a fatal error message when the queue must stop. */
  private async processJob(job: Job): Promise<string | undefined> {
    const db = await this.manager.get();
    const state = await db.getState();
    const course = state.courses.find((c) => c.id === job.courseId);
    const topic = course?.topics.find((t) => t.id === job.topicId);
    if (!course || !topic) return undefined;

    const input: TopicInput = {
      id: topic.id,
      title: topic.originalTitle,
      description: topic.description,
      durationSeconds: topic.durationSeconds,
    };
    const keys = this.keys();
    let result = await this.generate([input], course.name, keys);

    if (result.error && RETRYABLE_ERROR.test(result.error)) {
      for (const delayMs of this.retryDelaysMs) {
        await wait(delayMs);
        result = await this.generate([input], course.name, keys);
        if (!result.error) break;
      }
    }

    if (result.error && RATE_LIMIT_ERROR.test(result.error)) {
      await wait(this.rateLimitBackoffMs);
      result = await this.generate([input], course.name, keys);
    }

    const out = result.error ? undefined : result.topics[0];
    if (out) {
      await this.applyResult(db, topic, out);
      return undefined;
    }

    const error = result.error ?? 'No AI result';
    await db.updateTopic(topic.id, { ai: { status: 'failed', error } });
    return FATAL_ERROR.test(error) ? error : undefined;
  }

  private async applyResult(
    db: Awaited<ReturnType<DatabaseManager['get']>>,
    topic: Topic,
    out: { cleanedTitle: string; mustKnow: string[] }
  ): Promise<void> {
    await db.updateTopic(topic.id, {
      title: out.cleanedTitle || topic.originalTitle,
      // Manual must-know items are never overwritten; only an empty list is filled.
      ...(topic.mustKnow.length === 0
        ? { mustKnow: out.mustKnow.map((text) => ({ id: randomUUID(), text, needsReview: false })) }
        : {}),
      ai: { status: 'done' },
    });
  }
}

/** Interrupted `loading` topics return to `pending` when the server starts. */
export async function resetLoadingTopics(manager: DatabaseManager): Promise<number> {
  const db = await manager.get();
  const state = await db.getState();
  let count = 0;
  for (const course of state.courses) {
    for (const topic of course.topics) {
      if (topic.ai.status !== 'loading') continue;
      await db.updateTopic(topic.id, { ai: { status: 'pending' } });
      count++;
    }
  }
  return count;
}
