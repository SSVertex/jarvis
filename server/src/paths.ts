import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_DIR = path.dirname(fileURLToPath(import.meta.url));

/** Vercel (serverless) ortamı: proje klasörü salt okunurdur, yazma yalnızca /tmp altındadır. */
export const isVercel = Boolean(process.env.VERCEL);

/** Vercel'de her zaman /tmp/jarvis-data; yerelde JARVIS_DATA_DIR ya da server/data. */
export const dataDir = (): string => {
  if (isVercel) {
    const tmp = path.join(os.tmpdir(), 'jarvis-data');
    const istenen = process.env.JARVIS_DATA_DIR;
    // Açıkça /tmp altında bir yol verildiyse ona uy; /var/task altını asla kabul etme.
    return istenen && path.resolve(istenen).startsWith(path.resolve(os.tmpdir()))
      ? path.resolve(istenen)
      : tmp;
  }
  return path.resolve(process.env.JARVIS_DATA_DIR || path.join(SOURCE_DIR, '..', 'data'));
};

/** JARVIS_DB gibi tek dosya yolları için: Vercel'de /var/task altındaki yol /tmp'ye taşınır. */
export const tmpGuvenliYol = (verilen: string | undefined, varsayilan: string): string => {
  const yol = path.resolve(verilen || varsayilan);
  if (!isVercel) return yol;
  const tmp = path.resolve(os.tmpdir());
  if (yol.startsWith(tmp)) return yol;
  return path.join(tmp, 'jarvis-data', path.basename(yol));
};

/** Immutable project assets are bundled under the same relative root as in development. */
export const appRoot = () =>
  path.resolve(process.env.JARVIS_APP_ROOT || path.join(SOURCE_DIR, '..', '..'));
