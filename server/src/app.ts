import express from 'express';
import { errorHandler } from './http';
import { DatabaseManager } from './db/manager';
import { createDataRouter } from './routes/data';
import { createSetupRouter, type SetupRouterOptions } from './routes/setup';
import { createYoutubeRouter } from './routes/youtube';
import { attachClient } from './static';

export interface AppOptions extends SetupRouterOptions {
  /** Built client directory to serve with SPA fallback (production). */
  clientDist?: string;
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  const manager = options.dbManager ?? new DatabaseManager(options.openAdapter);

  const api = express.Router();
  api.get('/health', (_req, res) => {
    res.json({ ok: true, name: 'waypoint' });
  });
  api.use(createSetupRouter(options));
  api.use(createDataRouter(manager));
  api.use(createYoutubeRouter());

  app.use('/api/v1', api);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  if (options.clientDist) attachClient(app, options.clientDist);

  app.use(errorHandler);
  app.locals.dbManager = manager;
  return app;
}
