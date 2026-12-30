import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { isConfigured, readConfig } from './config';
import type { DatabaseManager } from './db/manager';
import { startLocalCluster, stopStartedLocalClusters } from './db/local-pg';

async function main(): Promise<void> {
  // Bring up the local cluster whenever one is configured so switching to it
  // later in Settings works without a restart.
  try {
    const config = readConfig();
    if (isConfigured(config) && config?.local) {
      await startLocalCluster(config.local);
    }
  } catch (err) {
    console.error('[waypoint] could not start local Postgres:', err instanceof Error ? err.message : err);
  }

  const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
  const app = createApp({ clientDist });
  const manager = app.locals.dbManager as DatabaseManager;
  const port = Number(process.env.PORT ?? 3001);
  const host = process.env.HOST ?? '127.0.0.1';
  const server = app.listen(port, host, () => {
    console.log(`[waypoint] listening on http://${host}:${port}`);
  });

  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    const finish = async () => {
      await manager.close().catch(() => {});
      await stopStartedLocalClusters().catch(() => {});
      process.exit(0);
    };
    server.close(() => {
      void finish();
    });
    // Do not hang forever on open keep-alive connections.
    setTimeout(() => {
      void finish();
    }, 3000).unref();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

void main();
