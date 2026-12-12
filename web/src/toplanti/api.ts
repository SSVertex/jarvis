// Toplantı Modu · sunucu çağrıları (server/src/toplanti).
import { headers } from '../lib/api';

async function sor<T>(yol: string, govde: object): Promise<T> {
  const r = await fetch(yol, { method: 'POST', headers: headers(), body: JSON.stringify(govde), signal: AbortSignal.timeout(45_000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j as T;
}

export interface KonseyCevap { metin: string; model?: string }

/** 1. söz: Jarvis'in cevabı */
export const jarvisCevap = (metin: string) => sor<KonseyCevap>('/api/toplanti/jarvis', { metin });

/** 2. söz: Ultron'un cevabı (soru + Jarvis'in cevabı gönderilir) */
export const ultronCevap = (metin: string, jarvis: string) => sor<KonseyCevap>('/api/toplanti/ultron', { metin, jarvis });

/** Ultron'un Savaş Modu sesiyle konuşması; ses yoksa null (çağıran tarayıcı sesine düşer). */
export async function ultronKonus(metin: string): Promise<Blob | null> {
  const r = await fetch(`/api/ultron/konus?metin=${encodeURIComponent(metin)}`, { headers: headers() });
  if (!r.ok) return null;
  const b = await r.blob();
  return b.size > 200 ? b : null;
}
