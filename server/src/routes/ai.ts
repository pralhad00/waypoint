import { Router } from 'express';
import { z } from 'zod';
import { defaultKeys, readConfig } from '../config';
import type { DatabaseManager } from '../db/manager';
import { HttpError, parseBody } from '../http';
import { testAiConnection } from '../services/ai';
import type { AiQueue } from '../services/ai-queue';
import { fetchFullPlaylist } from '../services/youtube';

const youtubeSchema = z.object({ input: z.string().min(1) });

/** YouTube proxy, AI connection test and the server-side generation queue. */
export function createAiRouter(manager: DatabaseManager, queue: AiQueue): Router {
  const router = Router();

  function configKeys() {
    try {
      return readConfig()?.keys ?? defaultKeys();
    } catch {
      return defaultKeys();
    }
  }

  router.post('/ai/test', async (_req, res) => {
    const config = readConfig();
    if (!config) throw new HttpError(400, 'Waypoint is not configured yet. Run setup first.');
    res.json(await testAiConnection(config.keys));
  });

  router.post('/youtube/playlist', async (req, res) => {
    const body = parseBody(youtubeSchema, req.body);
    res.json(await fetchFullPlaylist(body.input, configKeys().youtubeApiKey));
  });

  router.post('/topics/:id/generate', async (req, res) => {
    const db = await manager.get();
    const state = await db.getState();
    const course = state.courses.find((c) => c.topics.some((t) => t.id === req.params.id));
    if (!course) throw new HttpError(404, 'Topic not found');
    const queued = await queue.enqueue(course.id, [req.params.id]);
    res.status(202).json({ queued });
  });

  router.post('/courses/:id/generate-pending', async (req, res) => {
    const db = await manager.get();
    const state = await db.getState();
    const course = state.courses.find((c) => c.id === req.params.id);
    if (!course) throw new HttpError(404, 'Course not found');
    const ids = course.topics.filter((t) => t.ai.status === 'pending').map((t) => t.id);
    res.status(202).json({ queued: await queue.enqueue(course.id, ids) });
  });

  router.post('/courses/:id/retry-failed', async (req, res) => {
    const db = await manager.get();
    const state = await db.getState();
    const course = state.courses.find((c) => c.id === req.params.id);
    if (!course) throw new HttpError(404, 'Course not found');
    const ids = course.topics.filter((t) => t.ai.status === 'failed').map((t) => t.id);
    res.status(202).json({ queued: await queue.enqueue(course.id, ids) });
  });

  router.get('/courses/:id/ai-status', async (req, res) => {
    const db = await manager.get();
    const state = await db.getState();
    const course = state.courses.find((c) => c.id === req.params.id);
    if (!course) throw new HttpError(404, 'Course not found');
    res.json({ busy: queue.hasCourse(course.id), topics: course.topics });
  });

  return router;
}
