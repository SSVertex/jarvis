import type { Dashboard, Health, ServerEvent, StoredMessage, UiMode, VoiceOption, VoiceSel, WakeConfig } from './types';
import type { Language } from './language';


export const clientId = (() => {
  let id = sessionStorage.getItem('jarvis.client');
  if (!id) {
    id = Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem('jarvis.client', id);
  }
  return id;
})();

export const headers = (): HeadersInit => ({ 'Content-Type': 'application/json' });
/** Tüm istekler cookie oturumunu taşır (aynı köken varsayılanı yeterli; açıkça da gönder). */
export const fetchSecenek = { credentials: 'include' as RequestCredentials };

export interface AppState {
  messages: StoredMessage[];
  photoMode: 'haber' | 'video';
  tts: boolean;
  voice: VoiceSel;
  /** Ultron'un ayrı saklanan sesi; yoksa sunucu varsayılanı */
  ultronVoice?: VoiceSel | null;
  /** Savaş Modu'nun Ultron ses profili (Göz ve Konsey de bunu kullanır) */
  ultronWarVoice?: VoiceSel | null;
  sfx: boolean;
  wake: WakeConfig;
  ui: UiMode;
  language: Language;
  userName?: string;
  mock: boolean;
  model: string;
  /** Sunucuda ses tanıma var mı (yoksa tarayıcının ses tanıması) */
  stt?: boolean;
  beyin?: { saglayici: string; ad: string; kaynak: 'dosya' | 'env' | 'demo' | 'yok' };
}

/** Beyin ses tanıma sunmuyorsa (Claude, OpenRouter, demo …) mikrofon doğrudan tarayıcının ses tanımasını kullanır */
export let serverStt = true;
export const setServerStt = (v: boolean) => { serverStt = v; };

// ---------- Beyin (yapay zekâ sağlayıcısı) ----------
export type Rol = 'chat' | 'vision' | 'stt' | 'tts';
export interface SaglayiciBilgi {
  id: string; ad: string; aciklama: string; ucretsiz: boolean; baseUrl: string; anahtarAdresi: string;
  stt: boolean; tts: boolean; adresGirilir: boolean; varsayilan: Partial<Record<Rol, string>>;
}
export interface BeyinDurumu {
  saglayicilar: SaglayiciBilgi[];
  aktif: {
    saglayici: string; ad: string; kaynak: 'dosya' | 'env' | 'demo' | 'yok'; demo: boolean; anahtar: string; adres: string;
    modeller: Record<Rol, string>; yetenek: { stt: boolean; tts: boolean; gorselUretim: boolean };
  };
  kurulumGerekli: boolean;
  /** Vercel'de kalıcılık uyarısı (ör. SERVER_SECRET yok) */
  uyari?: string;
}
export interface BeyinIstek { saglayici: string; anahtar?: string; adres?: string; modeller?: Partial<Record<Rol, string>> }
export interface BeyinTestSonucu { ok: boolean; hata?: string; ms?: number; modeller: string[]; secilen: Partial<Record<Rol, string>>; cevap?: string }
const beyinJson = async <T,>(r: Response): Promise<T> => {
  const j = await r.json().catch(() => ({}));
  if (!r.ok && !('ok' in j)) throw new Error(j.error || j.hata || 'beyin ayarı kaydedilemedi');
  return j as T;
};
export const getBeyin = () => fetch('/api/beyin', { headers: headers(), ...fetchSecenek }).then(r => beyinJson<BeyinDurumu>(r));
export const testBeyin = (b: BeyinIstek) => fetch('/api/beyin/test', { method: 'POST', headers: headers(), ...fetchSecenek, body: JSON.stringify(b) }).then(r => beyinJson<BeyinTestSonucu>(r));
export const saveBeyin = (b: BeyinIstek) => fetch('/api/beyin', { method: 'POST', headers: headers(), ...fetchSecenek, body: JSON.stringify(b) }).then(r => beyinJson<BeyinDurumu>(r));
export const demoBeyin = () => fetch('/api/beyin/demo', { method: 'POST', headers: headers(), ...fetchSecenek }).then(r => beyinJson<BeyinDurumu>(r));
export const resetBeyin = () => fetch('/api/beyin', { method: 'DELETE', headers: headers(), ...fetchSecenek }).then(r => beyinJson<BeyinDurumu>(r));

export interface EnvSettingField {
  key: string;
  type: 'text' | 'number' | 'multiline' | 'boolean';
  secret?: boolean;
  description?: string;
  trueValue?: string;
  falseValue?: string;
  value: string;
}
export interface EnvSettingGroup {
  id: string;
  label: string;
  fields: EnvSettingField[];
}
export interface EnvSettings {
  groups: EnvSettingGroup[];
  restartManaged: boolean;
  /** İstek Jarvis bilgisayarından mı geldi (kaydetme izni) */
  yerel?: boolean;
}
export const getEnvSettings = async (): Promise<EnvSettings> => {
  const r = await fetch('/api/env-settings', { headers: headers(), cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Ayarlar okunamadı.');
  return j as EnvSettings;
};
export const saveEnvSettings = async (values: Record<string, string>) => {
  const r = await fetch('/api/env-settings', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ values }),
  });
  const result = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(result.error || 'Ayarlar kaydedilemedi.');
  return result as { ok: boolean; restartManaged: boolean };
};

export interface DesktopActionResult {
  handled: boolean;
  kind?: string;
  ok?: boolean;
  verified?: boolean;
  requiresConfirmation?: boolean;
  confirmationId?: string;
  duplicateBlocked?: boolean;
  message?: string;
  results?: { title: string; url: string; snippet: string }[];
  url?: string;
  researchQuery?: string;
  researchContext?: string;
}
// Web modu: masaüstü otomasyon köprüsü yok. Eski çağrılar hatasız geçsin diye boş sonuç döner.
export const runDesktopAction = async (_text: string): Promise<DesktopActionResult> => ({ handled: false });

export async function getState(): Promise<AppState> {
  const r = await fetch('/api/state', { headers: headers() });
  if (!r.ok) throw new Error('sunucuya ulaşılamadı');
  return r.json();
}

/** image: fotoğraf (data URL). lab: Uzay Laboratuvarı açıksa ekrandaki durum. Cevap SSE ile sahne sahne gelir. */
export async function sendChat(text: string, image?: string, lab?: object | null, kitapSohbeti?: { id: string; ilk: boolean } | null, gok?: object | null, desktopContext?: string) {
  const r = await fetch('/api/chat', { method: 'POST', headers: headers(), body: JSON.stringify({ text, client: clientId, image, ...(lab ? { lab } : {}), ...(kitapSohbeti ? { kitapSohbeti } : {}), ...(gok ? { gok } : {}), ...(desktopContext ? { desktopContext } : {}) }) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'hata');
}

export async function getVoices(): Promise<{ voices: VoiceOption[]; current: VoiceSel; tested: number }> {
  const r = await fetch('/api/voices', { headers: headers() });
  if (!r.ok) throw new Error('ses listesi alınamadı');
  return r.json();
}
/** Yerel (Supertonic) seslerin gerçek kayıtları web/public/ses altında: sunucu olmadan da çalar. */
export const previewUrl = (id: string) => {
  const m = /^supertonic-3:sample-(\d{1,2})$/.exec(id);
  if (m) return `/ses/ornek-${Number(m[1])}.wav`;
  return `/api/voices/preview?id=${encodeURIComponent(id)}`;
};
/** Sunucu sesiyle okunan örnek cümle (sunucu üretemezse tarayıcı sesiyle okunur) */
export const PREVIEW_TEXT = 'Günaydın efendim, ben Jarvis. Bugün size nasıl yardımcı olabilirim?';

/** Ses seçimi sunucuda saklanır ve SSE ile istemciye yayılır. */
export async function saveSettings(patch: { voice?: VoiceSel; ultronVoice?: VoiceSel | null; sfx?: boolean; wake?: Partial<WakeConfig>; ui?: UiMode }) {
  const r = await fetch('/api/settings', { method: 'POST', headers: headers(), body: JSON.stringify(patch) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'kaydedilemedi');
  return r.json() as Promise<{ ok: boolean; language: Language; voice?: VoiceSel; ultronVoice?: VoiceSel | null }>;
}

/** Mikrofon kaydını sunucudaki ses tanımayla (beynin STT modeli) yazıya çevirir. */
export async function stt(audio: Blob, signal?: AbortSignal): Promise<string> {
  const timeout = AbortSignal.timeout(5000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const r = await fetch('/api/stt', { method: 'POST', headers: { 'Content-Type': audio.type || 'audio/webm' }, body: audio, signal: requestSignal });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'ses yazıya çevrilemedi');
  return (await r.json()).text ?? '';
}

/** İstemcide ölçülen süreler sunucu loguna düşsün (ör. ilk sesin çalmaya başlaması). */
export function metric(event: string, ms: number, detail?: string) {
  fetch('/api/metrics', { method: 'POST', headers: headers(), body: JSON.stringify({ event, ms, detail }), keepalive: true }).catch(() => {});
}

// ---------- Profil (Hakkımda) ve hafıza ----------
export interface MemoryItem { id: string; text: string; at: string }
export interface ProfileData { profile: { text: string; updated_at: string | null }; memory: MemoryItem[] }
async function json<T>(r: Response): Promise<T> {
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'kaydedilemedi');
  return r.json();
}
export const getProfile = () => fetch('/api/profile', { headers: headers() }).then(r => json<ProfileData>(r));
export const saveProfile = (text: string) => fetch('/api/profile', { method: 'POST', headers: headers(), body: JSON.stringify({ text }) }).then(r => json<{ profile: ProfileData['profile'] }>(r));
export const addMemory = (text: string) => fetch('/api/memory', { method: 'POST', headers: headers(), body: JSON.stringify({ text }) }).then(r => json<{ memory: MemoryItem[] }>(r));
export const deleteMemory = (id: string) => fetch(`/api/memory/${encodeURIComponent(id)}`, { method: 'DELETE', headers: headers() }).then(r => json<{ memory: MemoryItem[] }>(r));

/** Oynatıcı "sahibi bu sitede oynatılmasını engelledi" dedi: sunucu bir daha Jarvis içinde önermesin */
export const reportVideoBlocked = (id: string, code: number) => post('/api/video-blocked', { id, code });

// ---------- İki alkışla uyanma ----------
const post = (url: string, body: object = {}) => fetch(url, { method: 'POST', headers: headers(), body: JSON.stringify(body) }).then(r => r.ok);
/** Çift alkış duyuldu ("dikkat"); end: komut gelmedi, uykuya dön. heard: sunucu loguna */
export const postAttention = (end = false, heard?: string) => post('/api/attention', { end, heard });
/** Senkron uyanış. via: "alkış + ses", "test (W)"… */
export const postWake = (via: string, heard?: string) => post('/api/wake', { via, heard });
export const postSleep = () => post('/api/sleep');
export async function getHealth(): Promise<Health | null> {
  try {
    const r = await fetch('/api/health', { headers: headers() });
    return r.ok ? r.json() : null;
  } catch {
    return null;
  }
}
export async function serverTime(): Promise<number> {
  const r = await fetch('/api/time', { headers: headers(), cache: 'no-store' });
  return (await r.json()).now;
}

export async function getDashboard(): Promise<Dashboard> {
  const r = await fetch('/api/dashboard', { headers: headers() });
  if (!r.ok) throw new Error('pano alınamadı');
  return r.json();
}

export async function setPhotoMode(photoMode: 'haber' | 'video') {
  await fetch('/api/settings', { method: 'POST', headers: headers(), body: JSON.stringify({ photoMode }) });
}

export async function clearConversation() {
  await fetch('/api/clear', { method: 'POST', headers: headers() });
}

/** Önceki/sonraki cümle: ElevenLabs tonlamayı cümleler arasında sürdürsün diye */
export interface TtsCtx { prev?: string; next?: string; /** Konuşan: ultron ise sunucu Savaş Modu Ultron sesini verir */ speaker?: 'jarvis' | 'ultron' }

/** v: cevaba sabitlenmiş ses; i/n yalnızca sunucu logu için ("sahne 3/6"). */
export function ttsUrl(text: string, voice?: VoiceSel, i?: number, n?: number, ctx: TtsCtx = {}) {
  const q = new URLSearchParams({ text });
  if (ctx.prev) q.set('prev', ctx.prev);
  if (ctx.next) q.set('next', ctx.next);
  if (voice) q.set('v', `${voice.model}:${voice.voice}`);
  if (ctx.speaker) q.set('sp', ctx.speaker);
  if (i !== undefined) q.set('i', String(i));
  if (n !== undefined) q.set('n', String(n));
  return `/api/tts?${q}`;
}

export function subscribe(onEvent: (e: ServerEvent) => void, onStatus: (ok: boolean) => void) {
  let es: EventSource | null = null;
  let closed = false;
  /** Bu bağlantı ne zaman açıldı (0 = hiç açılmadı) */
  let openedAt = 0;
  const open = () => {
    es = new EventSource(`/api/events?client=${clientId}`);
    es.onopen = () => { openedAt = Date.now(); onStatus(true); };
    es.onmessage = m => { try { onEvent(JSON.parse(m.data)); } catch { /* yok say */ } };
    es.onerror = () => {
      es?.close();
      if (closed) return;
      // Vercel'de sunucu SSE bağlantısını ~30 sn'de kendisi kapatır. Bu normaldir:
      // hemen yeniden bağlan ve ekranı "bağlantı yok"a düşürme. Gerçek kesintide (hiç açılmadıysa) haber ver.
      const kisaOmur = openedAt > 0 && Date.now() - openedAt < 90_000;
      if (!kisaOmur) onStatus(false);
      setTimeout(open, kisaOmur ? 500 : 1500);
    };
  };
  open();
  return () => { closed = true; es?.close(); };
}
