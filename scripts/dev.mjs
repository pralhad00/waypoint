import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tsxCli = path.join(root, 'node_modules/tsx/dist/cli.mjs');
const viteCli = path.join(root, 'node_modules/vite/bin/vite.js');

// Share stdin only in a real terminal; an inherited pipe can stall Vite on Windows.
const stdio = [process.stdin.isTTY ? 'inherit' : 'ignore', 'inherit', 'inherit'];
const children = [
  spawn(process.execPath, [tsxCli, 'watch', 'server/src/index.ts'], { cwd: root, stdio }),
  spawn(process.execPath, [viteCli], { cwd: path.join(root, 'client'), stdio }),
];

let stopping = false;

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null) child.kill();
  }
  process.exitCode = code;
  // Do not hang if a child ignores the kill.
  setTimeout(() => process.exit(code), 1000).unref();
}

for (const child of children) {
  child.on('exit', (code) => shutdown(code ?? 1));
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
