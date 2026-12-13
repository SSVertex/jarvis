// Web modu: her ziyaretçi kendi oturumuyla (cookie) izole çalışır.
// Anahtarlar ve ayarlar SQLite (node:sqlite) içinde yalnızca o kullanıcıya ait satırda durur.
// Sunucu anahtarı (SERVER_SECRET) yoksa oturum çerezi imzalanamaz; bu durumda herkese tek yerel kullanıcı kullanılır.

import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { dataDir, isVercel, tmpGuvenliYol } from './paths.js';
import type { BeyinAyari } from './routellm.js';
import type { VoiceSel } from './tts.js';

export interface KullaniciAyarlari {
  mesajlar: unknown[];
  photoMode: string;
  ses: VoiceSel | null;
  /** Ultron'un sesi: Jarvis'in seçiminden ayrı saklanır */
  ultronSes: VoiceSel | null;
  sfx: boolean | null;
  ui: string | null;
  wake: unknown;
  beyin: BeyinAyari | null;
  profil: string;
  hafiza: { id: string; text: string; at: string }[];
  onay: number;
  olusturuldu: string;
}

const COOKIE = 'jarvis_uid';
// Vercel'de /var/task salt okunur: yol /tmp/jarvis-data altına taşınır.
const DB_YOLU = tmpGuvenliYol(process.env.JARVIS_DB, path.join(dataDir(), 'jarvis.db'));
const SECRET = process.env.SERVER_SECRET || '';

let db: any = null;
function baglanti() {
  if (db) return db;
  // node:sqlite deneysel; tsx/Node 22+ ile çalışır. Başarısızsa JSON yedeğine düşülür.
  try {
    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
    fs.mkdirSync(path.dirname(DB_YOLU), { recursive: true });
    db = new DatabaseSync(DB_YOLU);
    db.exec(`CREATE TABLE IF NOT EXISTS kullanicilar (
      id TEXT PRIMARY KEY, veri TEXT NOT NULL, guncellendi TEXT NOT NULL)`);
    return db;
  } catch {
    return null;
  }
}

const JSON_YOLU = path.join(dataDir(), 'kullanicilar.json');
function jsonOku(): Record<string, KullaniciAyarlari> {
  try { return JSON.parse(fs.readFileSync(JSON_YOLU, 'utf8')); } catch { return {}; }
}
function jsonYaz(m: Record<string, KullaniciAyarlari>) {
  try {
    fs.mkdirSync(path.dirname(JSON_YOLU), { recursive: true });
    fs.writeFileSync(JSON_YOLU, JSON.stringify(m, null, 2));
  } catch (e) {
    // Vercel'de /tmp dışı yazma hatası sunucuyu düşürmesin.
    console.warn('[kullanici] JSON yedeğine yazılamadı:', (e as Error).message);
  }
}

const bosAyar = (): KullaniciAyarlari => ({
  mesajlar: [], photoMode: 'haber', ses: null, ultronSes: null, sfx: null, ui: null, wake: null,
  beyin: null, profil: '', hafiza: [], onay: 0, olusturuldu: new Date().toISOString(),
});

export function ayarYukle(id: string): KullaniciAyarlari {
  const d = baglanti();
  if (d) {
    const row = d.prepare('SELECT veri FROM kullanicilar WHERE id = ?').get(id);
    if (row) { try { return { ...bosAyar(), ...JSON.parse(String(row.veri)) }; } catch { /* yedeğe düş */ } }
    const yeni = bosAyar();
    d.prepare('INSERT OR IGNORE INTO kullanicilar (id, veri, guncellendi) VALUES (?, ?, ?)').run(id, JSON.stringify(yeni), new Date().toISOString());
    return yeni;
  }
  const m = jsonOku();
  if (!m[id]) { m[id] = bosAyar(); jsonYaz(m); }
  return { ...bosAyar(), ...m[id] };
}

export function ayarKaydet(id: string, ayar: KullaniciAyarlari) {
  const d = baglanti();
  const veri = JSON.stringify({ ...ayar, mesajlar: ayar.mesajlar.slice(-100) });
  if (d) {
    d.prepare('INSERT OR REPLACE INTO kullanicilar (id, veri, guncellendi) VALUES (?, ?, ?)').run(id, veri, new Date().toISOString());
    return;
  }
  const m = jsonOku();
  m[id] = ayar;
  jsonYaz(m);
}

// ---------- Oturum (imzalı cookie) ----------
const als = new AsyncLocalStorage<string>();
export const aktifKullanici = (): string => als.getStore() || 'yerel';

function imzala(deger: string): string {
  return createHmac('sha256', SECRET).update(deger).digest('hex');
}
function cookieOku(req: Request): string | null {
  const ham = String(req.headers.cookie || '');
  for (const parca of ham.split(';')) {
    const [ad, ...v] = parca.trim().split('=');
    if (ad === COOKIE) return decodeURIComponent(v.join('='));
  }
  return null;
}
function kimlikDogrula(ham: string | null): string | null {
  if (!ham || !SECRET) return null;
  const [id, imza] = ham.split('.');
  if (!id || !imza) return null;
  const beklenen = imzala(id);
  if (imza.length !== beklenen.length) return null;
  try {
    if (!timingSafeEqual(Buffer.from(imza), Buffer.from(beklenen))) return null;
  } catch { return null; }
  return id;
}

export function kullaniciMiddleware(req: Request, res: Response, next: NextFunction) {
  let id = kimlikDogrula(cookieOku(req));
  if (!id) {
    id = SECRET ? randomUUID() : 'yerel';
    if (SECRET) {
      const deger = `${id}.${imzala(id)}`;
      const secure = req.headers['x-forwarded-proto'] === 'https' || req.protocol === 'https' || isVercel;
      res.appendHeader('Set-Cookie',
        `${COOKIE}=${encodeURIComponent(deger)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 365}${secure ? '; Secure' : ''}`);
    }
  }
  (req as any).kullaniciId = id;
  als.run(id, () => next());
}

export function reqKullanici(req: Request): string {
  return (req as any).kullaniciId || aktifKullanici();
}

/** Arka plandan (zamanlayıcı vb.) gelen işlerde kullanıcı id'sini taşımak için */
export const kullaniciylaCalistir = <T>(id: string, fn: () => T): T => als.run(id, fn);

// Oturum kimliğini kontrol için (testler)
export const _testIcin = { imzala, kimlikDogrula, randomBytes };

export function veritabaniBilgisi() {
  return { sqlite: !!baglanti(), yol: baglanti() ? DB_YOLU : JSON_YOLU };
}
