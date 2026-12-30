import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Client } from 'pg';
import { waypointDir, type LocalConfig } from '../config';

export interface PgInstallInfo {
  platform: NodeJS.Platform;
  found: boolean;
  binDir: string | null;
  version: string | null;
  installCommand: string;
  note: string;
}

interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

const exe = (name: string): string => (process.platform === 'win32' ? `${name}.exe` : name);

function safeReaddir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function candidateBinDirs(): string[] {
  const dirs: string[] = [];
  const add = (dir: string | undefined) => {
    if (dir && !dirs.includes(dir)) dirs.push(dir);
  };

  if (process.env.WAYPOINT_PG_BIN) add(process.env.WAYPOINT_PG_BIN);

  for (const entry of (process.env.PATH ?? '').split(path.delimiter)) {
    add(entry.replace(/^"|"$/g, ''));
  }

  if (process.platform === 'win32') {
    for (const root of ['C:\\Program Files\\PostgreSQL', 'C:\\Program Files (x86)\\PostgreSQL']) {
      for (const version of safeReaddir(root).sort().reverse()) {
        add(path.join(root, version, 'bin'));
      }
    }
  } else if (process.platform === 'darwin') {
    for (const root of ['/opt/homebrew/opt', '/usr/local/opt']) {
      for (const name of safeReaddir(root).filter((n) => n.startsWith('postgresql'))) {
        add(path.join(root, name, 'bin'));
      }
    }
    for (const version of safeReaddir('/Applications/Postgres.app/Contents/Versions')) {
      add(`/Applications/Postgres.app/Contents/Versions/${version}/bin`);
    }
    add('/opt/homebrew/bin');
    add('/usr/local/bin');
  } else {
    for (const version of safeReaddir('/usr/lib/postgresql').sort().reverse()) {
      add(`/usr/lib/postgresql/${version}/bin`);
    }
    add('/usr/local/pgsql/bin');
    add('/usr/bin');
  }

  return dirs;
}

function hasBinaries(dir: string): boolean {
  return existsSync(path.join(dir, exe('initdb'))) && existsSync(path.join(dir, exe('pg_ctl')));
}

export function installCommandForPlatform(platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') return 'winget install -e --id PostgreSQL.PostgreSQL.17';
  if (platform === 'darwin') return 'brew install postgresql@17';
  if (platform === 'linux') {
    return 'sudo apt install postgresql   (Fedora: sudo dnf install postgresql-server)';
  }
  return 'Install PostgreSQL 15 or newer and make initdb and pg_ctl available on PATH';
}

function runCommand(
  bin: string,
  args: string[],
  options?: { cwd?: string; silent?: boolean }
): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    // pg_ctl start spawns the postgres daemon, which on Windows inherits stdout/stderr
    // pipes and would keep them open forever. Silent mode ignores output so 'close'
    // fires as soon as pg_ctl itself exits.
    const child = options?.silent
      ? spawn(bin, args, { cwd: options?.cwd, windowsHide: true, stdio: 'ignore' })
      : spawn(bin, args, { cwd: options?.cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

async function runChecked(bin: string, args: string[], cwd?: string): Promise<CommandResult> {
  const result = await runCommand(bin, args, { cwd });
  if (result.code !== 0) {
    const detail = (result.stderr.trim() || result.stdout.trim()).split(/\r?\n/).slice(-3).join(' | ');
    throw new Error(`${path.basename(bin)} exited with code ${result.code}: ${detail}`);
  }
  return result;
}

function logTail(logPath: string): string {
  try {
    return readFileSync(logPath, 'utf8').trim().split(/\r?\n/).slice(-3).join(' | ');
  } catch {
    return '';
  }
}

/** Finds initdb + pg_ctl on this machine and the command that installs Postgres. */
export async function detectPgInstall(): Promise<PgInstallInfo> {
  const installCommand = installCommandForPlatform();
  for (const dir of candidateBinDirs()) {
    if (!hasBinaries(dir)) continue;
    let version: string | null = null;
    try {
      const res = await runCommand(path.join(dir, exe('initdb')), ['--version']);
      if (res.code === 0) version = res.stdout.trim().split(/\r?\n/)[0] || null;
    } catch {
      // Version is informational only.
    }
    return {
      platform: process.platform,
      found: true,
      binDir: dir,
      version,
      installCommand,
      note: '',
    };
  }
  return {
    platform: process.platform,
    found: false,
    binDir: null,
    version: null,
    installCommand,
    note: 'Install PostgreSQL, then reopen the app (or click Retry). The app also scans the default install folders, so a new terminal is not always needed.',
  };
}

export function validateLocalName(name: string): void {
  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(name)) {
    throw new Error('Local server name must be 1-32 characters: lowercase letters, numbers, "_" or "-".');
  }
}

export function validateLocalPassword(password: string): void {
  if (!password) throw new Error('Password is required.');
}

export function localDataDir(name: string): string {
  return path.join(waypointDir(), 'pg', name);
}

export function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '127.0.0.1');
  });
}

export async function findFreePort(start = 5432): Promise<number> {
  for (let port = start; port < start + 100; port++) {
    if (await isPortFree(port)) return port;
  }
  throw new Error('No free port found for local Postgres (tried 5432-5631).');
}

const startedByServer = new Map<string, LocalConfig>();

function rememberStarted(local: LocalConfig, wasStartedHere: boolean): void {
  if (wasStartedHere) startedByServer.set(local.name, local);
}

async function resolveBinDir(binDir?: string): Promise<string> {
  if (binDir) return binDir;
  const info = await detectPgInstall();
  if (!info.found || !info.binDir) {
    throw new Error(
      `PostgreSQL is not installed (initdb and pg_ctl not found). Run: ${info.installCommand}`
    );
  }
  return info.binDir;
}

async function pgCtlStart(local: LocalConfig, binDir: string): Promise<void> {
  const dataDir = localDataDir(local.name);
  const logPath = path.join(dataDir, 'server.log');
  const res = await runCommand(
    path.join(binDir, exe('pg_ctl')),
    [
      '-D',
      dataDir,
      '-o',
      `-p ${local.port} -h 127.0.0.1`,
      '-w',
      '-t',
      '60',
      '-l',
      logPath,
      'start',
    ],
    { silent: true }
  );
  if (res.code !== 0) {
    const tail = logTail(logPath);
    throw new Error(`pg_ctl start exited with code ${res.code}${tail ? `: ${tail}` : ''}`);
  }
}

async function pgCtlStop(dataDir: string, binDir: string | null, mode: 'fast' | 'immediate'): Promise<void> {
  if (!binDir) return;
  await runCommand(
    path.join(binDir, exe('pg_ctl')),
    ['-D', dataDir, '-m', mode, '-w', '-t', '60', 'stop'],
    { silent: true }
  );
}

export async function isLocalClusterRunning(name: string, binDir?: string): Promise<boolean> {
  const dataDir = localDataDir(name);
  if (!existsSync(dataDir)) return false;
  const bin = (binDir ?? (await detectPgInstall()).binDir) as string | null;
  if (!bin) return false;
  const res = await runCommand(
    path.join(bin, exe('pg_ctl')),
    ['-D', dataDir, 'status'],
    { silent: true }
  );
  return res.code === 0;
}

/** Creates a fresh cluster + database and starts it. Returns the local connection config. */
export async function initializeLocalCluster(options: {
  name: string;
  password: string;
  binDir?: string;
}): Promise<LocalConfig> {
  const { name, password } = options;
  validateLocalName(name);
  validateLocalPassword(password);
  const binDir = await resolveBinDir(options.binDir);

  const dataDir = localDataDir(name);
  if (existsSync(dataDir) && safeReaddir(dataDir).length > 0) {
    throw new Error(`A local Postgres server named "${name}" already exists.`);
  }

  mkdirSync(path.dirname(dataDir), { recursive: true });
  const passwordFile = path.join(
    os.tmpdir(),
    `waypoint-pg-pw-${randomBytes(8).toString('hex')}.txt`
  );
  writeFileSync(passwordFile, `${password}\n`, { encoding: 'utf8', mode: 0o600 });

  let started = false;
  try {
    await runChecked(path.join(binDir, exe('initdb')), [
      '-D',
      dataDir,
      '-U',
      'postgres',
      `--pwfile=${passwordFile}`,
      '--auth=scram-sha-256',
      '-E',
      'UTF8',
    ]);
    const port = await findFreePort(5432);
    const local: LocalConfig = { name, password, port };

    await pgCtlStart(local, binDir);
    started = true;

    const admin = new Client({
      host: '127.0.0.1',
      port,
      user: 'postgres',
      password,
      database: 'postgres',
    });
    await admin.connect();
    try {
      // name is validated to [a-z0-9_-], safe as a quoted identifier.
      await admin.query(`CREATE DATABASE "${name}"`);
    } finally {
      await admin.end();
    }

    rememberStarted(local, true);
    return local;
  } catch (err) {
    if (existsSync(dataDir)) {
      if (started) {
        await pgCtlStop(dataDir, binDir, 'immediate').catch(() => {});
      }
      rmSync(dataDir, { recursive: true, force: true });
    }
    throw err;
  } finally {
    try {
      unlinkSync(passwordFile);
    } catch {
      // Already gone or never written.
    }
  }
}

/** Starts an existing cluster if it is not already running. */
export async function startLocalCluster(local: LocalConfig, binDir?: string): Promise<void> {
  const dataDir = localDataDir(local.name);
  if (!existsSync(dataDir) || !statSync(dataDir).isDirectory()) {
    throw new Error(`Local Postgres data folder not found for "${local.name}". Run local setup again.`);
  }
  const bin = await resolveBinDir(binDir);
  if (await isLocalClusterRunning(local.name, bin)) return;
  await pgCtlStart(local, bin);
  rememberStarted(local, true);
}

/** Stops a running cluster if it is running. */
export async function stopLocalCluster(local: LocalConfig, binDir?: string): Promise<void> {
  const dataDir = localDataDir(local.name);
  if (!existsSync(dataDir)) {
    startedByServer.delete(local.name);
    return;
  }
  const bin = (binDir ?? (await detectPgInstall()).binDir) as string | null;
  if (!bin) {
    startedByServer.delete(local.name);
    return;
  }
  if (await isLocalClusterRunning(local.name, bin)) {
    await pgCtlStop(dataDir, bin, 'fast');
  }
  startedByServer.delete(local.name);
}

/** Stops every cluster this server process started (called on shutdown). */
export async function stopStartedLocalClusters(): Promise<void> {
  for (const local of [...startedByServer.values()]) {
    await stopLocalCluster(local).catch(() => {});
  }
}

/** Test helper: remove a cluster folder after it has been stopped. */
export function removeLocalClusterDir(name: string): void {
  rmSync(localDataDir(name), { recursive: true, force: true });
  startedByServer.delete(name);
}
