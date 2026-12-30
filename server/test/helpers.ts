import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Creates a temp dir + config path and points WAYPOINT_CONFIG at it. */
export function makeTempConfig(prefix = 'waypoint-test-'): {
  dir: string;
  configFile: string;
  restoreEnv: () => void;
  cleanup: () => void;
} {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  const configFile = path.join(dir, 'config.json');
  const previous = process.env.WAYPOINT_CONFIG;
  process.env.WAYPOINT_CONFIG = configFile;
  return {
    dir,
    configFile,
    restoreEnv: () => {
      if (previous === undefined) delete process.env.WAYPOINT_CONFIG;
      else process.env.WAYPOINT_CONFIG = previous;
    },
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
