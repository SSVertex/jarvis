import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_DIR = path.dirname(fileURLToPath(import.meta.url));

/** Writable state is redirected outside PyInstaller's read-only _MEIPASS tree. */
export const dataDir = () =>
  path.resolve(process.env.JARVIS_DATA_DIR || path.join(SOURCE_DIR, '..', 'data'));

/** Immutable project assets are bundled under the same relative root as in development. */
export const appRoot = () =>
  path.resolve(process.env.JARVIS_APP_ROOT || path.join(SOURCE_DIR, '..', '..'));
