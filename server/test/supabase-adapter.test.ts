import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { SupabaseAdapter } from '../src/db/supabase';
import { runDatabaseContract } from './database-contract';
import { createFakeSupabaseClient, type FakeSupabaseOptions } from './fake-supabase';

function makeAdapter(options: FakeSupabaseOptions = {}) {
  const fake = createFakeSupabaseClient(options);
  const adapter = new SupabaseAdapter(fake as unknown as SupabaseClient);
  return { fake, adapter };
}

runDatabaseContract(() => makeAdapter().adapter);

describe('SupabaseAdapter schema checks', () => {
  it('migrate() passes when every required table exists', async () => {
    const { adapter } = makeAdapter();
    await expect(adapter.migrate()).resolves.toBeUndefined();
  });

  it('migrate() names the missing table and points to the schema SQL', async () => {
    const { adapter } = makeAdapter({ missingTables: ['topics'] });
    await expect(adapter.migrate()).rejects.toThrow(
      /schema is missing or incomplete \(table "topics"\).*setup\/supabase\/schema/
    );
  });

  it('ping() fails when the settings table is missing', async () => {
    const { adapter } = makeAdapter({ missingTables: ['settings'] });
    await expect(adapter.ping()).rejects.toThrow(/relation "public\.settings" does not exist/);
  });
});
