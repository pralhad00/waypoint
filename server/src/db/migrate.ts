import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';

export const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../migrations'
);

export function migrationFiles(): string[] {
  return readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

/** Full schema SQL for the Supabase SQL editor (the supabase-js API cannot run DDL). */
export function schemaSql(): string {
  return migrationFiles()
    .map((file) => `-- ${file}\n${readFileSync(path.join(migrationsDir, file), 'utf8').trim()}\n`)
    .join('\n');
}

/** Applies pending .sql files in order and records them in schema_migrations. */
export async function runMigrations(pool: Pool): Promise<string[]> {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version text PRIMARY KEY,
       applied_at timestamptz NOT NULL DEFAULT now()
     )`
  );
  const rows = await pool.query<{ version: string }>('SELECT version FROM schema_migrations');
  const applied = new Set(rows.rows.map((r) => r.version));
  const newlyApplied: string[] = [];

  for (const file of migrationFiles()) {
    if (applied.has(file)) continue;
    const sql = readFileSync(path.join(migrationsDir, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
      await client.query('COMMIT');
      newlyApplied.push(file);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  return newlyApplied;
}
