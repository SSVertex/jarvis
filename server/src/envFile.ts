// Ayarlar tek bir .env dosyasında tutulur. Ayarlar → Anahtarlar ve Ayarlar → Beyin aynı
// dosyaya yazar; böylece kayıtlı beyin ayarı (beyin.json) ile .env hiç çelişmez.
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { dataDir, isVercel, tmpGuvenliYol } from './paths.js';

/** Yönetilen ayar dosyası (masaüstü uygulaması JarvisData/.env verir, kaynak sürümde server/.env) */
export function envDosyaYolu(): string {
  // Vercel'de proje klasörü salt okunur: .env yalnızca /tmp/jarvis-data altında yazılır.
  if (isVercel) return tmpGuvenliYol(process.env.JARVIS_ENV_FILE, path.join(dataDir(), '.env'));
  return process.env.JARVIS_ENV_FILE || path.resolve(process.cwd(), '.env');
}

/** Dosyadaki değerler (dosya yoksa boş) */
export function envDegerleriOku(file = envDosyaYolu()): Record<string, string> {
  try {
    return dotenv.parse(fs.readFileSync(file));
  } catch {
    return {};
  }
}

function quoteEnv(value: string): string {
  // dotenv understands JSON-style quoted escapes, including embedded newlines.
  return JSON.stringify(value);
}

function writeEnv(file: string, updates: Record<string, string>) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let original = '';
  try {
    original = fs.readFileSync(file, 'utf8');
  } catch {
    // A new persistent .env is created on first save.
  }
  const remaining = new Map(Object.entries(updates));
  const seen = new Set<string>();
  const lines = original ? original.replace(/\r\n/g, '\n').split('\n') : [];
  const output = lines.map(line => {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (!match || !remaining.has(match[1])) return line;
    const key = match[1];
    if (seen.has(key)) return `# duplicate ${key} removed`;
    seen.add(key);
    const value = remaining.get(key)!;
    remaining.delete(key);
    return `${key}=${quoteEnv(value)}`;
  });
  if (remaining.size) {
    while (output.length && output[output.length - 1] === '') output.pop();
    if (output.length) output.push('');
    for (const [key, value] of remaining) output.push(`${key}=${quoteEnv(value)}`);
  }
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, `${output.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temp, file);
}

/** Anahtarları .env dosyasına ve çalışan sürecin ortamına yazar (yeniden başlatma beklemez). */
export function envDegerleriYaz(updates: Record<string, string>, file = envDosyaYolu()): void {
  writeEnv(file, updates);
  for (const [key, value] of Object.entries(updates)) process.env[key] = value;
}
