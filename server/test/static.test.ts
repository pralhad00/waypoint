import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';

let dir: string | null = null;

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = null;
});

describe('static client serving', () => {
  it('serves built assets, SPA fallback for client routes, and keeps API 404 JSON', async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'waypoint-static-'));
    writeFileSync(path.join(dir, 'index.html'), '<!doctype html><div id="root">spa</div>');
    mkdirSync(path.join(dir, 'assets'));
    writeFileSync(path.join(dir, 'assets/app.js'), 'console.log("app")');
    const app = createApp({ clientDist: dir });

    const root = await request(app).get('/');
    expect(root.status).toBe(200);
    expect(root.text).toContain('spa');

    const deep = await request(app).get('/course/x');
    expect(deep.status).toBe(200);
    expect(deep.text).toContain('spa');

    const setup = await request(app).get('/setup');
    expect(setup.status).toBe(200);
    expect(setup.text).toContain('spa');

    const asset = await request(app).get('/assets/app.js');
    expect(asset.status).toBe(200);
    expect(asset.text).toContain('console.log');

    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ ok: true, name: 'waypoint' });

    const missingApi = await request(app).get('/api/nope');
    expect(missingApi.status).toBe(404);
    expect(missingApi.body).toEqual({ error: 'Not found' });
  });

  it('does nothing when the client build is missing', async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'waypoint-static-'));
    const app = createApp({ clientDist: dir });
    expect((await request(app).get('/')).status).toBe(404);
  });
});
