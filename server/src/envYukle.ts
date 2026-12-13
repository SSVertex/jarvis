// Ayarlar birden çok .env dosyasında olabilir: kaynak sürüm server/.env,
// masaüstü sürümü JarvisData/.env kullanır. Sunucu hepsini okur.
// Sıra: önce genel dosyalar, en son yönetilen dosya (JARVIS_ENV_FILE) kazanır.
// Çalışan süreçte zaten var olan değerler (jarvis.py'nin verdiği yönetilen .env) korunur.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const kok = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const dosyalar = [
  path.join(kok, '.env'),
  process.env.JARVIS_APP_ROOT ? path.join(process.env.JARVIS_APP_ROOT, '.env') : '',
  path.join(kok, 'server', '.env'),
  process.env.JARVIS_DATA_DIR ? path.join(process.env.JARVIS_DATA_DIR, '.env') : '',
  // Vercel: /tmp/jarvis-data/.env her fonksiyon çağrısında okunmalı (soğuk başlangıçta JARVIS_DATA_DIR henüz yok).
  process.env.VERCEL ? path.join(os.tmpdir(), 'jarvis-data', '.env') : '',
  path.join(process.cwd(), '.env'),
  process.env.JARVIS_ENV_FILE || '',
  process.env.DOTENV_CONFIG_PATH || '',
].filter((dosya): dosya is string => Boolean(dosya));

const okunan: Record<string, string> = {};
for (const dosya of dosyalar) {
  try {
    Object.assign(okunan, dotenv.parse(fs.readFileSync(dosya)));
  } catch {
    // dosya yok ya da okunamıyor: sonraki dosyaya geç
  }
}

for (const [anahtar, deger] of Object.entries(okunan)) {
  if (process.env[anahtar] === undefined) process.env[anahtar] = deger;
}
