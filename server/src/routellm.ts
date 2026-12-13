import 'dotenv/config';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { saglayici, type Rol, type Saglayici, type SaglayiciId } from './providers.js';
import { dataDir } from './paths.js';
import { envDegerleriYaz, envDosyaYolu } from './envFile.js';

// Beyin ayarı: hangi sağlayıcı, hangi anahtar, hangi modeller. Kaynak sırası:
//   1) server/data/beyin.json (Ayarlar → Beyin'den kaydedilir; gizli, git'e girmez)
//   2) .env: AI_PROVIDER + AI_API_KEY (+ AI_BASE_URL), geriye uyum için ABACUS_API_KEY
//   3) hiçbiri: DEMO modu (hazır cevaplar + ücretsiz gerçek veriler)
// Değerler `export let`: uygulama çalışırken sağlayıcı değişince bütün modüller yeni değeri okur (ESM canlı bağ).

export interface BeyinAyari {
  saglayici: SaglayiciId;
  anahtar: string;
  /** Yalnızca özel sağlayıcıda zorunlu */
  adres?: string;
  modeller?: Partial<Record<Rol, string>>;
}
interface BeyinDosyasi extends Partial<BeyinAyari> { demo?: boolean; guncellendi?: string }

export const BEYIN_DOSYA = process.env.BEYIN_DOSYA || path.join(dataDir(), 'beyin.json');

export let PROVIDER: Saglayici = saglayici('abacus')!;
export let BASE_URL = '';
export let API_KEY = '';
export let CHAT_MODEL = '';
/** Kamera ve kitaplık taraması */
export let VISION_MODEL = '';
/** Sohbette gönderilen fotoğraf (Abacus'ta varsayılan CHAT_MODEL: route-llm görsel girdiyi kendisi yönlendirir) */
export let PHOTO_MODEL = '';
/** Boş = sunucuda ses tanıma yok (tarayıcının ses tanıması) */
export let STT_MODEL = '';
/** /audio/speech modeli (OpenAI) */
export let TTS_MODEL = '';
/** Temsili görsel üretimi; boş = kapalı */
export let IMAGE_MODEL = '';
export let MOCK = true;
/** Ayar nereden geldi */
export let KAYNAK: 'dosya' | 'env' | 'demo' | 'yok' = 'yok';

/** Son başarılı sohbet modeli (kota dolu modeli tekrar tekrar denememek için) */
let sonIyiModel = '';

const dinleyiciler: (() => void)[] = [];
/** Sağlayıcı değişince (önbellekler sıfırlansın); kayıt anında bir kez de çalışır */
export const beyinDinle = (fn: () => void) => { dinleyiciler.push(fn); fn(); };

export function envAyari(): BeyinAyari | null {
  const e = process.env;
  const m = { chat: e.CHAT_MODEL, vision: e.VISION_MODEL, stt: e.STT_MODEL, tts: undefined as string | undefined };
  if (e.AI_API_KEY && (saglayici(e.AI_PROVIDER) || e.AI_BASE_URL)) {
    const id = saglayici(e.AI_PROVIDER)?.id ?? 'ozel';
    // Abacus'ta TTS_MODEL ses kataloğundaki modeldir (tts.ts okur); /audio/speech'te ise modelin kendisi
    if (saglayici(id)?.tts === 'speech') m.tts = e.TTS_MODEL;
    // Eski .env'deki Abacus model adları başka sağlayıcıda çalışmaz
    for (const k of ['chat', 'vision', 'stt'] as const) if (/^route-llm/i.test(m[k] ?? '')) m[k] = undefined;
    return { saglayici: id, anahtar: e.AI_API_KEY, adres: e.AI_BASE_URL, modeller: m };
  }
  if (e.ABACUS_API_KEY) return { saglayici: 'abacus', anahtar: e.ABACUS_API_KEY, adres: e.ROUTELLM_BASE_URL, modeller: m };
  return null;
}

export function beyinDosyasi(): BeyinDosyasi | null {
  try { return JSON.parse(fs.readFileSync(BEYIN_DOSYA, 'utf8')); } catch { return null; }
}

/** Kayıtlı beyin ayarından sonra .env değiştiyse .env daha yenidir: yeni anahtar eski dosyada kalmasın. */
function envDahaYeni(guncellendi: unknown): boolean {
  const tarih = typeof guncellendi === 'string' ? Date.parse(guncellendi) : NaN;
  if (!Number.isFinite(tarih)) return false;
  try { return fs.statSync(envDosyaYolu()).mtimeMs > tarih; } catch { return false; }
}

/** Ayarı uygular (null = demo). Model boşsa sağlayıcının varsayılanı. */
export function beyinUygula(cfg: BeyinAyari | null, kaynak: typeof KAYNAK) {
  const s = (cfg && saglayici(cfg.saglayici)) || saglayici('abacus')!;
  sonIyiModel = ''; // beyin değişti: eski sağlayıcının modeli kullanılmasın
  const m = cfg?.modeller ?? {};
  const v = s.varsayilan;
  PROVIDER = s;
  API_KEY = cfg?.anahtar?.trim() ?? '';
  BASE_URL = (cfg?.adres?.trim() || s.baseUrl).replace(/\/+$/, '');
  CHAT_MODEL = m.chat || v.chat || '';
  // Sohbet modeli görüntü de anlıyorsa (Gemini, OpenAI, Claude) seçilen sohbet modeli; ayrı görüntü modeli varsa (Groq, Abacus) o
  VISION_MODEL = m.vision || (v.vision && v.vision !== v.chat ? v.vision : CHAT_MODEL);
  PHOTO_MODEL = s.id === 'abacus' ? m.vision || CHAT_MODEL : VISION_MODEL;
  STT_MODEL = s.stt ? m.stt || v.stt || '' : '';
  TTS_MODEL = s.tts === 'speech' ? m.tts || v.tts || '' : '';
  IMAGE_MODEL = s.gorselUretim ? process.env.IMAGE_MODEL ?? s.gorselUretim : '';
  MOCK = process.env.MOCK === '1' || !API_KEY || !BASE_URL || !CHAT_MODEL;
  KAYNAK = MOCK ? (kaynak === 'yok' ? 'yok' : 'demo') : kaynak;
  for (const fn of dinleyiciler) { try { fn(); } catch { /* dinleyici hatası ayarı bozmaz */ } }
}

/** Dosya → env → demo */
export function beyinYukle() {
  const d = beyinDosyasi();
  if (d?.demo) return beyinUygula(null, 'demo');
  if (d?.saglayici && d.anahtar) {
    // Ayarlar → Anahtarlar (.env) kayıtlı ayardan sonra değiştiyse .env kazanır; iptal edilmiş anahtar kullanılmaz.
    const yeniEnv = envDahaYeni(d.guncellendi) ? envAyari() : null;
    if (yeniEnv) {
      console.log('[beyin] .env kayıtlı ayardan daha yeni; .env kullanılıyor');
      return beyinUygula(yeniEnv, 'env');
    }
    return beyinUygula(d as BeyinAyari, 'dosya');
  }
  const e = envAyari();
  beyinUygula(e, e ? 'env' : 'yok');
}

/** Ayarı kaydeder ve hemen uygular. `null` = demoyu seç (anahtar silinir). */
export function beyinKaydet(cfg: BeyinAyari | null) {
  fs.mkdirSync(path.dirname(BEYIN_DOSYA), { recursive: true });
  const veri: BeyinDosyasi = cfg ? { ...cfg, guncellendi: new Date().toISOString() } : { demo: true, guncellendi: new Date().toISOString() };
  fs.writeFileSync(BEYIN_DOSYA, JSON.stringify(veri, null, 2), { mode: 0o600 });
  beyinYukle();
}

/** Beyin sekmesinden kaydedilen ayarı .env'e de yaz: iki dosya hiç çelişmez. */
export function beyinEnvYaz() {
  envDegerleriYaz({
    AI_PROVIDER: PROVIDER.id,
    AI_API_KEY: API_KEY,
    AI_BASE_URL: PROVIDER.adresGirilir ? BASE_URL : '',
    CHAT_MODEL,
    VISION_MODEL,
    STT_MODEL,
  });
}

/** Anahtarlar sekmesinde (.env) yazılı beyni beyin.json'a da yaz. Anahtar yoksa dosyaya dokunmaz. */
export function beyinEnvdenEsitle(): boolean {
  const ayar = envAyari();
  if (!ayar) return false;
  beyinKaydet(ayar);
  return true;
}

/** Kurulum ekranındaki ayarı siler: .env'e döner */
export function beyinSifirla() {
  fs.rmSync(BEYIN_DOSYA, { force: true });
  beyinYukle();
}

/** Sağlayıcının istediği başlıklar (Anthropic: x-api-key + sürüm) */
export const yetki = (anahtar?: string, s?: Saglayici): Record<string, string> => { const b = beyinBaglami(); const a = anahtar ?? b.anahtar; const p = s ?? b.saglayici; return { Authorization: `Bearer ${a}`, ...p.basliklar?.(a) }; };


// ---------- Web modu: kullaniciya ozel beyin baglami ----------
// Her istek kendi AsyncLocalStorage baglamini tasir; global degiskenler yalnizca varsayilan (yerel) beyindir.
interface BeyinBaglami {
  saglayici: Saglayici;
  baseUrl: string;
  anahtar: string;
  chatModel: string;
  visionModel: string;
  photoModel: string;
  sttModel: string;
  ttsModel: string;
  imageModel: string;
  mock: boolean;
  kaynak: 'dosya' | 'env' | 'demo' | 'yok';
  sonIyiModel: string;
}
const beyinAls = new AsyncLocalStorage<BeyinBaglami>();

function baglamOlustur(cfg: BeyinAyari | null, kaynak: BeyinBaglami['kaynak']): BeyinBaglami {
  const s = (cfg && saglayici(cfg.saglayici)) || saglayici('abacus')!;
  const m = cfg?.modeller ?? {};
  const v = s.varsayilan;
  const chatModel = m.chat || v.chat || '';
  const visionModel = m.vision || (v.vision && v.vision !== v.chat ? v.vision : chatModel);
  const photoModel = s.id === 'abacus' ? m.vision || chatModel : visionModel;
  const sttModel = s.stt ? m.stt || v.stt || '' : '';
  const ttsModel = s.tts === 'speech' ? m.tts || v.tts || '' : '';
  const imageModel = s.gorselUretim ? process.env.IMAGE_MODEL ?? s.gorselUretim : '';
  const mock = process.env.MOCK === '1' || !(cfg?.anahtar?.trim()) || !(cfg?.adres?.trim() || s.baseUrl) || !chatModel;
  return {
    saglayici: s,
    baseUrl: (cfg?.adres?.trim() || s.baseUrl).replace(/\/+$/, ''),
    anahtar: cfg?.anahtar?.trim() ?? '',
    chatModel, visionModel, photoModel, sttModel, ttsModel, imageModel,
    mock,
    kaynak: mock ? (kaynak === 'yok' ? 'yok' : 'demo') : kaynak,
    sonIyiModel: '',
  };
}

export function beyinBaglami(): BeyinBaglami {
  const b = beyinAls.getStore();
  if (b) return b;
  return {
    saglayici: PROVIDER, baseUrl: BASE_URL, anahtar: API_KEY,
    chatModel: CHAT_MODEL, visionModel: VISION_MODEL, photoModel: PHOTO_MODEL,
    sttModel: STT_MODEL, ttsModel: TTS_MODEL, imageModel: IMAGE_MODEL,
    mock: MOCK, kaynak: KAYNAK, sonIyiModel,
  };
}
export function beyinBaglamiyla<T>(cfg: BeyinAyari | null, kaynak: BeyinBaglami['kaynak'], fn: () => T): T {
  return beyinAls.run(baglamOlustur(cfg, kaynak), fn);
}
export const aktifProvider = (): Saglayici => beyinBaglami().saglayici;
export const aktifBaseUrl = (): string => beyinBaglami().baseUrl;
export const aktifApiKey = (): string => beyinBaglami().anahtar;
export const aktifChatModel = (): string => beyinBaglami().chatModel;
export const aktifVisionModel = (): string => beyinBaglami().visionModel;
export const aktifPhotoModel = (): string => beyinBaglami().photoModel;
export const aktifSttModel = (): string => beyinBaglami().sttModel;
export const aktifTtsModel = (): string => beyinBaglami().ttsModel;
export const aktifImageModel = (): string => beyinBaglami().imageModel;
export const aktifMock = (): boolean => beyinBaglami().mock;
export const aktifKaynak = (): BeyinBaglami['kaynak'] => beyinBaglami().kaynak;

beyinYukle();

export class RouteLLMError extends Error {
  constructor(public status: number, public body: string) {
    super(`Model servisi ${status}: ${body.slice(0, 300)}`);
  }
}

/** Sağlayıcı yoğun/kısa kesinti verdiğinde kısa beklemeyle yeniden dene (503, 5xx). */
const tekrarDenenir = (status: number) => [500, 502, 503, 504].includes(status);
const bekle = (ms: number) => new Promise(son => setTimeout(son, ms));

/**
 * Gemini kotası model başına ayrıdır: bir model 429 (kota) ya da 404 (kullanımdan kalktı)
 * verirse diğer model denenir. Son çalışan model hatırlanır; sonraki istekler doğrudan onunla başlar.
 */
const YEDEK_MODELLER: Partial<Record<SaglayiciId, string[]>> = {
  gemini: ['gemini-3.5-flash', 'gemini-flash-lite-latest', 'gemini-3-flash-preview', 'gemini-flash-latest'],
  // İstek sınırı (413) ya da kota (429) gelince daha yüksek limitli modele geç
  groq: ['llama-3.3-70b-versatile', 'openai/gpt-oss-20b'],
  openai: ['gpt-4.1-mini', 'gpt-4o-mini'],
  anthropic: ['claude-haiku-4-5', 'claude-3-5-haiku-latest'],
};

/** İstek çok büyük (413) ya da limit aşıldı: bir sonraki adaya geçilir. */
export const butceReddi = (status: number, govde: string) =>
  status === 413 || (status === 400 && /token|limit|too (large|long)|maximum context|exceed/i.test(govde));

const adayDevam = (status: number, govde: string) =>
  status === 429 || status === 404 || butceReddi(status, govde) || tekrarDenenir(status);

function adayModeller(istenen: string): string[] {
  const b = beyinBaglami();
  const liste = [b.sonIyiModel, istenen, ...(YEDEK_MODELLER[b.saglayici.id] ?? [])].filter(Boolean);
  return [...new Set(liste)];
}

export async function routellm<T = any>(path: string, body?: unknown, method = body ? 'POST' : 'GET', signal?: AbortSignal): Promise<T> {
  const govde = body as { model?: string } | undefined;
  const adaylar = govde?.model ? adayModeller(String(govde.model)) : [''];
  let sonHata = '';
  let sonKod = 0;
  for (const model of adaylar) {
    for (let deneme = 0; deneme < 2; deneme++) {
      const res = await fetch(beyinBaglami().baseUrl + path, {
        method,
        headers: { ...yetki(), 'Content-Type': 'application/json' },
        body: govde ? JSON.stringify(model ? { ...govde, model } : govde) : undefined,
        signal,
      });
      const text = await res.text();
      if (res.ok) {
        if (govde?.model && res.status === 200) { const bb = beyinAls.getStore(); if (bb) bb.sonIyiModel = model; else sonIyiModel = model; }
        return JSON.parse(text) as T;
      }
      sonHata = text;
      sonKod = res.status;
      if (res.status === 429 || res.status === 404 || butceReddi(res.status, text)) break;
      if (!tekrarDenenir(res.status) || deneme === 1) break;
      console.warn(`[beyin] model ${res.status}; 700 ms sonra yeniden denenecek`);
      await bekle(700);
    }
    if (!adayDevam(sonKod, sonHata)) break;
  }
  throw new RouteLLMError(sonKod, sonHata);
}

export interface ToolCallItem {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
  thought_signature?: string;
  extra_content?: Record<string, unknown>;
}

export interface StreamResult {
  content: string;
  tool_calls: ToolCallItem[];
  model: string | null;
  /** İsteğin gönderilmesinden ilk içerik/araç parçasına kadar geçen süre */
  firstTokenMs: number | null;
  totalMs: number;
}

/**
 * Akışlı sohbet isteği (`stream: true`). İçerik geldikçe `onContent` çağrılır; araç çağrıları parçalardan birleştirilir.
 * Sahne JSON'u bu sayede tamamı bitmeden okunmaya başlar (ilk sahne hazır olunca TTS'i başlar).
 */
export async function routellmStream(body: object, onContent?: (delta: string, full: string) => void, signal?: AbortSignal): Promise<StreamResult> {
  const t0 = performance.now();
  const istenen = String((body as { model?: string }).model || beyinBaglami().chatModel);
  let res: Response | null = null;
  let sonHata = '';
  let sonKod = 0;
  let oldu = false;
  // Kota (429), kullanımdan kalkan model (404) ya da yoğunluk (503): model/model dene.
  for (const modelAday of adayModeller(istenen)) {
    for (let deneme = 0; deneme < 2; deneme++) {
      res = await fetch(beyinBaglami().baseUrl + '/chat/completions', {
        method: 'POST',
        headers: { ...yetki(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, model: modelAday, stream: true }),
        signal,
      });
      if (res.ok && res.body) {
        { const bb = beyinAls.getStore(); if (bb) bb.sonIyiModel = modelAday; else sonIyiModel = modelAday; }
        oldu = true;
        break;
      }
      sonHata = await res.text();
      sonKod = res.status;
      if (res.status === 429 || res.status === 404 || butceReddi(res.status, sonHata) || !tekrarDenenir(res.status)) break;
      if (deneme === 1) break;
      console.warn(`[beyin] akış ${res.status}; 700 ms sonra yeniden denenecek`);
      await bekle(700);
    }
    if (oldu) break;
    if (!adayDevam(sonKod, sonHata)) break;
  }
  if (!res || !res.ok || !res.body) throw new RouteLLMError(sonKod || res?.status || 0, sonHata);
  const dec = new TextDecoder();
  let buf = '';
  let content = '';
  let model: string | null = null;
  let firstTokenMs: number | null = null;
  const calls: {
    id: string;
    name: string;
    args: string;
    thought_signature?: string;
    extra_content?: Record<string, unknown>;
  }[] = [];
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buf += dec.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      let j: any;
      try { j = JSON.parse(data); } catch { continue; }
      model ??= j.model ?? null;
      const d = j.choices?.[0]?.delta ?? {};
      if ((d.content || d.tool_calls) && firstTokenMs === null) firstTokenMs = Math.round(performance.now() - t0);
      for (const tc of d.tool_calls ?? []) {
        const i = tc.index ?? 0;
        calls[i] ??= { id: '', name: '', args: '' };
        if (tc.id) calls[i].id = tc.id;
        if (tc.function?.name) calls[i].name += tc.function.name;
        if (tc.function?.arguments) calls[i].args += tc.function.arguments;
        const sig =
          tc.thought_signature ??
          tc.extra_content?.google?.thought_signature ??
          tc.extra_content?.thought_signature;
        if (typeof sig === 'string' && sig) calls[i].thought_signature = sig;
        if (tc.extra_content && typeof tc.extra_content === 'object') {
          calls[i].extra_content = { ...(calls[i].extra_content ?? {}), ...tc.extra_content };
        }
      }
      if (typeof d.content === 'string' && d.content) {
        content += d.content;
        onContent?.(d.content, content);
      }
    }
  }
  return {
    content,
    tool_calls: calls.filter(Boolean).map((c, i) => ({
      id: c.id || `call_${i}`,
      type: 'function' as const,
      function: { name: c.name, arguments: c.args },
      ...(c.thought_signature ? { thought_signature: c.thought_signature } : {}),
      ...(c.extra_content ? { extra_content: c.extra_content } : {}),
    })),
    model,
    firstTokenMs,
    totalMs: Math.round(performance.now() - t0),
  };
}

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
  | { type: 'input_audio'; input_audio: { data: string; format: string } };

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null | ContentPart[];
  tool_calls?: ToolCallItem[];
  tool_call_id?: string;
}

export interface ChatResponse {
  model?: string;
  choices: {
    message: ChatMessage & {
      audio?: { data: string };
      audios?: { id: string; data: string; expires_at: number; transcript: string }[];
    };
    finish_reason: string;
  }[];
}
