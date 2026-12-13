// Vercel'de /tmp her fonksiyon örneğine özeldir: kaydedilen anahtar başka bir örnekte bulunamaz.
// Bu yüzden Vercel'de beyin ayarı (sağlayıcı + anahtar + modeller) şifreli, HttpOnly bir çerezde de saklanır.
// Çerez SERVER_SECRET ile AES-256-GCM kullanılarak şifrelenir; anahtar düz metin olarak tarayıcıya yazılmaz.
import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import type { BeyinAyari } from './routellm.js';

const COOKIE = 'jarvis_beyin';
const MAX_AGE = 60 * 60 * 24 * 365;

const sir = () => process.env.SERVER_SECRET || '';
const anahtar = () => crypto.createHash('sha256').update(`jarvis-beyin:${sir()}`).digest();

function cerezOku(req: Request): string | null {
  for (const parca of String(req.headers.cookie || '').split(';')) {
    const [ad, ...v] = parca.trim().split('=');
    if (ad === COOKIE) return decodeURIComponent(v.join('='));
  }
  return null;
}

/** Çerezdeki beyin ayarını çözer. Çerez yoksa, bozuksa ya da başka oturuma aitse null döner. */
export function beyinCereziOku(req: Request, kullaniciId: string): BeyinAyari | null {
  if (!process.env.VERCEL || !sir()) return null;
  const ham = cerezOku(req);
  if (!ham) return null;
  try {
    const [ivB, tagB, veriB] = ham.split('.');
    if (!ivB || !tagB || !veriB) return null;
    const cozucu = crypto.createDecipheriv('aes-256-gcm', anahtar(), Buffer.from(ivB, 'base64url'));
    cozucu.setAuthTag(Buffer.from(tagB, 'base64url'));
    const json = JSON.parse(Buffer.concat([cozucu.update(Buffer.from(veriB, 'base64url')), cozucu.final()]).toString('utf8')) as {
      id?: string;
      cfg?: BeyinAyari;
    };
    if (json.id !== kullaniciId || !json.cfg?.saglayici || !json.cfg?.anahtar) return null;
    return json.cfg;
  } catch {
    return null;
  }
}

/** Beyin ayarını şifreli çereze yazar. SERVER_SECRET yoksa atlar (çok kullanıcılı güvenli saklama yok). */
export function beyinCereziYaz(res: Response, kullaniciId: string, cfg: BeyinAyari | null): void {
  if (!process.env.VERCEL) return;
  if (!cfg || !sir()) {
    beyinCereziSil(res);
    return;
  }
  const iv = crypto.randomBytes(12);
  const sifreleyici = crypto.createCipheriv('aes-256-gcm', anahtar(), iv);
  const veri = Buffer.concat([sifreleyici.update(JSON.stringify({ id: kullaniciId, cfg }), 'utf8'), sifreleyici.final()]);
  const deger = [iv.toString('base64url'), sifreleyici.getAuthTag().toString('base64url'), veri.toString('base64url')].join('.');
  res.cookie(COOKIE, deger, {
    httpOnly: true,
    sameSite: 'lax',
    secure: true,
    path: '/',
    maxAge: MAX_AGE * 1000,
  });
}

export function beyinCereziSil(res: Response): void {
  res.clearCookie(COOKIE, { path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.VERCEL === '1' });
}
