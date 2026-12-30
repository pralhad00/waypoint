import { Router } from 'express';
import { z } from 'zod';
import { defaultKeys, readConfig } from '../config';
import { parseBody } from '../http';
import { fetchFullPlaylist } from '../services/youtube';

const youtubeSchema = z.object({ input: z.string().min(1) });

/** YouTube playlist proxy. */
export function createYoutubeRouter(): Router {
  const router = Router();

  function configKeys() {
    try {
      return readConfig()?.keys ?? defaultKeys();
    } catch {
      return defaultKeys();
    }
  }

  router.post('/youtube/playlist', async (req, res) => {
    const body = parseBody(youtubeSchema, req.body);
    res.json(await fetchFullPlaylist(body.input, configKeys().youtubeApiKey));
  });

  return router;
}
