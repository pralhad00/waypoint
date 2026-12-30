import { readConfig, type DbKind } from '../server/src/config';
import { copyData } from '../server/src/db/copy';
import { openAdapter } from '../server/src/db/factory';
import { stopStartedLocalClusters } from '../server/src/db/local-pg';

function parseKind(value: string | undefined, flag: string): DbKind | undefined {
  if (value === undefined) return undefined;
  if (value === 'local' || value === 'supabase') return value;
  throw new Error(`${flag} must be "local" or "supabase" (got "${value}").`);
}

function parseArgs(argv: string[]): { from?: DbKind; to?: DbKind } {
  const result: { from?: DbKind; to?: DbKind } = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--from') result.from = parseKind(argv[++i], '--from');
    else if (argv[i] === '--to') result.to = parseKind(argv[++i], '--to');
    else if (argv[i] === '--help' || argv[i] === '-h') {
      console.log('Usage: npm run db:copy [-- --from local|supabase] [-- --to local|supabase]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument "${argv[i]}". Use --from, --to or --help.`);
    }
  }
  return result;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  let config;
  try {
    config = readConfig();
  } catch (err) {
    throw new Error(`Could not read config: ${err instanceof Error ? err.message : 'unknown error'}`);
  }
  if (!config) {
    throw new Error('Waypoint is not configured yet. Open the app setup first.');
  }

  const from = args.from ?? config.activeDb;
  const to = args.to ?? (from === 'local' ? 'supabase' : 'local');
  if (from === to) {
    throw new Error('Source and target database are the same. Pass --from and/or --to.');
  }
  if (from === 'local' && !config.local) throw new Error('Local Postgres is not configured.');
  if (from === 'supabase' && !(config.supabase?.url && config.supabase.serviceRoleKey)) {
    throw new Error('Supabase is not configured.');
  }
  if (to === 'local' && !config.local) throw new Error('Local Postgres is not configured.');
  if (to === 'supabase' && !(config.supabase?.url && config.supabase.serviceRoleKey)) {
    throw new Error('Supabase is not configured.');
  }

  const source = await openAdapter(config, from);
  let target;
  try {
    target = await openAdapter(config, to);
    const { counts } = await copyData(source, target);
    console.log(
      `Copied ${from} -> ${to}: ${counts.courses} courses, ${counts.topics} topics, ` +
        `${counts.optionalTasks} optional tasks.`
    );
  } finally {
    await source.close().catch(() => {});
    await target?.close().catch(() => {});
    await stopStartedLocalClusters();
  }
}

main().catch((err) => {
  console.error(`db:copy failed: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
