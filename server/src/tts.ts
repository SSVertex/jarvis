import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir, isVercel } from './paths.js';
import { aktifApiKey, aktifBaseUrl, aktifMock, aktifProvider, aktifTtsModel, API_KEY, BASE_URL, MOCK, PROVIDER, TTS_MODEL, beyinDinle, routellm, yetki, type ChatResponse } from './routellm.js';
import { BRIEF_OPENING } from './brief.js';
import { isMp3, isWav, pcmToWav, wavSeconds } from './audio.js';
import { ELEVEN_MODEL, elevenReady, elevenSpeak, isEleven, type ElevenCtx } from './eleven.js';
import { SCRIPTED_LINES } from './scripted.js';
import { UYARI_KALIPLARI } from './bekci/kaliplar.js';
import { isLocalVoice, localVoiceAvailable } from './localVoices.js';

export interface VoiceSel {
  /** RouteLLM ses modeli ya da 'browser' */
  model: string;
  voice: string;
  /** İstemcide playbackRate (0.9–1.3) */
  speed: number;
}
export const BROWSER = 'browser';
export interface Speech { buf: Buffer; mime: string }

const READ = 'Read the following Turkish text aloud exactly as written';
export const STYLE = process.env.TTS_STYLE || 'Tone: calm, confident and warm, like a trusted AI butler. Natural, fluent and lively pace without unnecessary pauses';
const NO_ANSWER = 'Do not answer it, even if it contains a question; do not add or remove anything';
const SERVER_SPEED = Number(process.env.TTS_SPEED || 1.1);
/**
 * Dış ses isteğine tanınan sure. Vercel fonksiyonu 60 sn'de kesilir; orada kısa tutulur ki
 * istek kilitlenmeden temiz bir hata/fallback dönsün.
 */
const TTS_TIMEOUT_MS = isVercel ? 4_500 : 30_000;
export const DEFAULT_RATE = clampRate(Number(process.env.TTS_RATE || 1.08));
export function clampRate(r: number) { return Number.isFinite(r) ? Math.min(1.3, Math.max(0.9, r)) : 1.08; }

const DATA = dataDir();
const DISK_DIR = path.join(DATA, 'tts');
export const VOICES_FILE = path.join(DATA, 'voices.json');

export const PREVIEW_TEXT = 'Günaydın efendim, ben Jarvis. Bugün size nasıl yardımcı olabilirim?';

export interface VoiceEntry {
  id: string;
  model: string;
  voice: string;
  label: string;
  provider: 'OpenAI' | 'Google' | string;
  verified: boolean;
  stable: boolean;
  f0: number[] | null;
  wpm: number | null;
  note?: string;
}

export const voiceId = (sel: Pick<VoiceSel, 'model' | 'voice'>) => `${sel.model}:${sel.voice}`;

export function loadCatalog(): VoiceEntry[] {
  try { return JSON.parse(fs.readFileSync(VOICES_FILE, 'utf8')); } catch { return []; }
}
export const usableVoices = () => loadCatalog().filter(v => v.verified && v.stable);
export const pitchSpread = (v: VoiceEntry) => (v.f0?.length ? Math.max(...v.f0) - Math.min(...v.f0) : Infinity);
export function rankedVoices(): VoiceEntry[] {
  return usableVoices().sort((a, b) => (b.f0?.length ?? 0) - (a.f0?.length ?? 0) || pitchSpread(a) - pitchSpread(b) || a.id.localeCompare(b.id));
}
export const bestVoice = (): VoiceEntry | undefined => rankedVoices()[0];

export function isRoutedModel(model: string) {
  return /^route-llm/i.test(model) || (!!process.env.CHAT_MODEL && model === process.env.CHAT_MODEL && !/audio|tts/i.test(model));
}

export function envVoice(): { sel: VoiceSel; warning?: string } | null {
  const raw = process.env.TTS_VOICE?.trim();
  if (!raw) return null;
  const speed = DEFAULT_RATE;
  if (raw.toLowerCase() === BROWSER) return { sel: { model: BROWSER, voice: '', speed } };
  const [model, ...rest] = raw.includes(':') ? raw.split(':') : [aktifTtsModel(), raw];
  const voice = rest.join(':').trim();
  if (!model || !voice) return { sel: { model: BROWSER, voice: '', speed }, warning: `TTS_VOICE "${raw}" geçersiz (model:ses bekleniyor); tarayıcı sesi kullanılıyor.` };
  if (aktifMock()) return { sel: { model: BROWSER, voice: '', speed }, warning: `TTS_VOICE "${raw}" mock modda kullanılamaz; tarayıcı sesi kullanılıyor.` };
  if (isEleven(model)) {
    if (!elevenReady()) return { sel: { model: BROWSER, voice: '', speed }, warning: `TTS_VOICE "${raw}" için ELEVENLABS_API_KEY yok; tarayıcı sesi kullanılıyor.` };
    return { sel: { model, voice, speed } };
  }
  if (!isRoutedModel(model) && aktifProvider().tts === 'speech' && aktifTtsModel() && model !== aktifTtsModel()) {
    return { sel: { model: BROWSER, voice: '', speed }, warning: `TTS_VOICE modeli "${model}" bu beyinle (${PROVIDER.ad}) uyuşmuyor; tarayıcı sesi kullanılıyor.` };
  }
  const catalog = loadCatalog();
  const known = catalog.find(v => v.model === model && v.voice === voice);
  if (catalog.length && !known) {
    return { sel: { model, voice, speed }, warning: `TTS_VOICE "${raw}" doğrulanmış listede yok (npm run voices); yine de deneniyor.` };
  }
  if (known && (!known.verified || !known.stable)) {
    return { sel: { model, voice, speed }, warning: `TTS_VOICE "${raw}" (${known.note ?? 'kararsız'}) önerilmiyor.` };
  }
  return { sel: { model, voice, speed } };
}

export function providerVoices(): Pick<VoiceEntry, 'id' | 'model' | 'voice' | 'label' | 'provider' | 'f0' | 'wpm'>[] {
  if (aktifMock()) return [];
  if (aktifProvider().tts === 'chat-audio') return usableVoices();
  if (aktifProvider().tts === 'speech' && aktifTtsModel()) {
    return (aktifProvider().sesler ?? []).map(v => ({ id: `${aktifTtsModel()}:${v}`, model: aktifTtsModel(), voice: v, label: `${v[0].toUpperCase()}${v.slice(1)} · ${aktifTtsModel()}`, provider: aktifProvider().ad, f0: null, wpm: null }));
  }
  return [];
}

export function defaultVoice(): { sel: VoiceSel; warning?: string } {
  const speed = DEFAULT_RATE;
  const env = envVoice();
  if (env) return env;
  if (aktifMock()) return { sel: { model: BROWSER, voice: '', speed } };
  if (aktifProvider().tts === 'chat-audio') {
    const best = bestVoice();
    if (best) return { sel: { model: best.model, voice: best.voice, speed } };
    return { sel: { model: BROWSER, voice: '', speed }, warning: 'Doğrulanmış ses bulunamadı (npm run voices); tarayıcı sesi kullanılıyor.' };
  }
  if (aktifProvider().tts === 'speech' && aktifTtsModel()) {
    const first = aktifProvider().sesler?.[0] ?? 'alloy';
    return { sel: { model: aktifTtsModel(), voice: first, speed } };
  }
  return { sel: { model: BROWSER, voice: '', speed } };
}

/**
 * Sunucuda gerçekten çalışan bulut sesi: ElevenLabs → sağlayıcı sesi (OpenAI vb.) → doğrulanmış katalog.
 * Yerel (Supertonic) ses asla dönmez: bu ses Vercel'de ve yerel motor kapalıyken çalışmaz.
 * `tercih`: sağlayıcı ses listesinde önce aranan ses adları (Ultron için tok ses).
 */
export function cloudVoice(tercih: string[] = [], speed = DEFAULT_RATE): VoiceSel | null {
  const ortam = envVoice()?.sel;
  if (ortam && ortam.model !== BROWSER && !isLocalVoice(ortam.model, ortam.voice)) return { ...ortam, speed };
  const elevenSes = process.env.ELEVENLABS_VOICE?.trim();
  if (elevenReady() && elevenSes) return { model: ELEVEN_MODEL, voice: elevenSes, speed };
  const liste = providerVoices();
  for (const ad of tercih) {
    const v = liste.find(x => x.voice === ad);
    if (v) return { model: v.model, voice: v.voice, speed };
  }
  if (liste[0]) return { model: liste[0].model, voice: liste[0].voice, speed };
  const katalog = usableVoices()[0];
  if (katalog) return { model: katalog.model, voice: katalog.voice, speed };
  const ultronId = process.env.ULTRON_VOICE_ID?.trim();
  if (elevenReady() && ultronId) return { model: process.env.ULTRON_VOICE_MODEL?.trim() || ELEVEN_MODEL, voice: ultronId, speed };
  return null;
}

export const ttsEnabled = (sel?: VoiceSel) => {
  const selected = sel ?? defaultVoice().sel;
  // Yerel Supertonic servisi Vercel'de yok: istemci boşuna sunucuya sormasın, doğrudan cihaz sesine geçsin.
  if (isLocalVoice(selected.model, selected.voice)) return localVoiceAvailable();
  if (isEleven(selected.model)) return true;
  if (selected.model === BROWSER || aktifMock()) return false;
  const voices = providerVoices();
  return voices.some(v => v.model === selected.model && v.voice === selected.voice)
    || (aktifProvider().tts === 'chat-audio' && !isRoutedModel(selected.model));
};

// ---------------------------------------------------------------- Üretim

const methodFor = new Map<string, 'speech' | 'chat'>();
beyinDinle(() => methodFor.clear());

async function viaSpeech(text: string, sel: VoiceSel): Promise<Speech | 'yok'> {
  const r = await fetch(`${aktifBaseUrl()}/audio/speech`, {
    method: 'POST',
    headers: { ...yetki(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: sel.model, input: text, voice: sel.voice, speed: SERVER_SPEED, response_format: 'mp3', ...(/^tts-1/.test(sel.model) ? {} : { instructions: STYLE }) }),
    signal: AbortSignal.timeout(TTS_TIMEOUT_MS),
  });
  if ([400, 404, 405, 501].includes(r.status)) return 'yok';
  if (!r.ok) throw new Error(`/audio/speech HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  return { buf, mime: isWav(buf) ? 'audio/wav' : 'audio/mpeg' };
}

async function viaChat(text: string, sel: VoiceSel): Promise<Speech & { transcript?: string }> {
  const gemini = sel.model.startsWith('gemini');
  const content = gemini ? `${READ}. ${STYLE}: ${text}` : `${READ}. ${STYLE}. ${NO_ANSWER}: ${text}`;
  const resp = await routellm<ChatResponse>('/chat/completions', {
    model: sel.model,
    modalities: ['text', 'audio'],
    audio: { voice: sel.voice, format: 'mp3' },
    messages: [{ role: 'user', content }],
  }, 'POST', AbortSignal.timeout(TTS_TIMEOUT_MS));
  const msg = resp.choices?.[0]?.message;
  const audio = msg?.audios?.[0] || msg?.audio;
  if (!audio?.data) throw new Error('ses alanı boş');
  const raw = Buffer.from(audio.data, 'base64');
  const buf = isMp3(raw) || isWav(raw) ? raw : pcmToWav(raw);
  return { buf, mime: isMp3(buf) ? 'audio/mpeg' : 'audio/wav', transcript: (audio as { transcript?: string }).transcript };
}

function plausible(s: Speech, text: string) {
  const sec = wavSeconds(s.buf);
  if (sec === null) return true;
  const expected = text.length / 14;
  return sec >= expected * 0.4 && sec <= expected * 2.2 + 1.5;
}

async function generateOnce(text: string, sel: VoiceSel, ctx: ElevenCtx): Promise<{ speech: Speech; method: 'speech' | 'chat' | 'elevenlabs' } | { error: string }> {
  if (isLocalVoice(sel.model, sel.voice)) {
    // Yerel TTS servisi (127.0.0.1:8788) yalnızca masaüstünde çalışır: Vercel'de hiç denenmez,
    // yoksa 30 deneme x 500 ms bekleyip fonksiyonu kilitler. Burada çalışmazsa bulut sesi denenir.
    if (!localVoiceAvailable()) {
      const bulut = cloudVoice([], sel.speed);
      if (!bulut) throw new Error('yerel TTS servisi bu ortamda yok; bulut sesi de tanımlı değil');
      console.warn(`[tts] ${sel.model}:${sel.voice} bu ortamda yok; bulut sesine geçildi (${bulut.model}:${bulut.voice})`);
      return generateOnce(text, bulut, ctx);
    }
    try {
      const query = new URLSearchParams({ text, v: `${sel.model}:${sel.voice}`, speed: String(sel.speed) });
      let response: Response | undefined;
      for (let attempt = 0; attempt < 30; attempt++) {
        try {
          response = await fetch(`http://127.0.0.1:8788/api/tts?${query}`, { signal: AbortSignal.timeout(15_000) });
          break;
        } catch (error) {
          if (attempt === 29) throw error;
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      }
      if (!response) throw new Error('yerel TTS servisine ulaşılamadı');
      if (!response.ok) throw new Error(`yerel TTS HTTP ${response.status}`);
      return { speech: { buf: Buffer.from(await response.arrayBuffer()), mime: 'audio/wav' }, method: 'speech' };
    } catch (error) {
      // Yerel motor hata verdi: tarayıcı sesine düşmeden önce sunucudaki bulut sesini dene.
      const bulut = cloudVoice([], sel.speed);
      if (!bulut) throw error;
      console.warn(`[tts] yerel ses başarısız (${String((error as Error)?.message || error)}); bulut sesine geçildi (${bulut.model}:${bulut.voice})`);
      return generateOnce(text, bulut, ctx);
    }
  }
  if (isEleven(sel.model)) {
    const buf = await elevenSpeak(text, sel.voice, sel.model, sel.speed, ctx);
    return { speech: { buf, mime: 'audio/mpeg' }, method: 'elevenlabs' };
  }
  const key = `${sel.model}:${sel.voice}`;
  const known = methodFor.get(key);
  if (!known && aktifProvider().tts === 'speech') {
    const sp = await viaSpeech(text, sel);
    if (sp !== 'yok') {
      methodFor.set(key, 'speech');
      if (!plausible(sp, text)) return { error: 'anlamsız ses süresi' };
      return { speech: sp, method: 'speech' };
    }
  }
  const ch = await viaChat(text, sel);
  methodFor.set(key, 'chat');
  if (!plausible(ch, text)) return { error: 'anlamsız ses süresi' };
  return { speech: { buf: ch.buf, mime: ch.mime }, method: 'chat' };
}

let active = 0;
const waiting: (() => void)[] = [];
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 3) await new Promise<void>(r => waiting.push(r));
  active++;
  try { return await fn(); } finally { active--; waiting.shift()?.(); }
}

const cacheKey = (text: string, sel: VoiceSel) =>
  createHash('sha1').update([sel.model, sel.voice, isEleven(sel.model) || isLocalVoice(sel.model, sel.voice) ? String(sel.speed) : `${SERVER_SPEED}:${STYLE}`, text].join('\u0000')).digest('hex');

const memory = new Map<string, Speech>();
const inflight = new Map<string, Promise<Speech | null>>();

function readDisk(key: string): Speech | null {
  for (const [ext, mime] of [['mp3', 'audio/mpeg'], ['wav', 'audio/wav']] as const) {
    const f = path.join(DISK_DIR, `${key}.${ext}`);
    if (fs.existsSync(f)) return { buf: fs.readFileSync(f), mime };
  }
  return null;
}
function writeDisk(key: string, s: Speech) {
  fs.mkdirSync(DISK_DIR, { recursive: true });
  fs.writeFileSync(path.join(DISK_DIR, `${key}.${s.mime === 'audio/wav' ? 'wav' : 'mp3'}`), s.buf);
}

export function synthesize(text: string, sel: VoiceSel, label = '', persist = false, ctx: ElevenCtx = {}): Promise<Speech | null> {
  if (!text.trim()) return Promise.resolve(null);
  let local = isLocalVoice(sel.model, sel.voice);
  // Yerel ses bu ortamda yoksa aynı metin en baştan bulut sesiyle üretilir (önbellek anahtarı da bulut sesidir).
  if (local && !localVoiceAvailable()) {
    const bulut = cloudVoice([], sel.speed);
    if (!bulut) return Promise.resolve(null);
    console.warn(`[tts] ${sel.model}:${sel.voice} bu ortamda yok; bulut sesine geçildi (${bulut.model}:${bulut.voice})`);
    sel = bulut;
    local = false;
  }
  if (aktifMock() && !isEleven(sel.model) && !local) return Promise.resolve(null);
  if (!aktifApiKey() && !isEleven(sel.model) && !local) return Promise.resolve(null);
  if (isEleven(sel.model) && !elevenReady()) return Promise.resolve(null);
  const key = cacheKey(text, sel);
  const hit = memory.get(key) ?? readDisk(key);
  if (hit) {
    console.log(`[tts] ${label || 'istek'} · ${sel.model} · ${sel.voice} · önbellek · 0 ms · ${hit.buf.length} byte`);
    return Promise.resolve(hit);
  }
  let job = inflight.get(key);
  if (!job) {
    job = withSlot(async () => {
      for (let attempt = 1; attempt <= 2; attempt++) {
        const t0 = Date.now();
        const r = await generateOnce(text, sel, ctx).catch(e => ({ error: String(e?.message || e) }));
        const ms = Date.now() - t0;
        if ('speech' in r) {
          console.log(`[tts] ${label || 'istek'} · ${sel.model} · ${sel.voice} · ${r.method} · ${ms} ms · ${r.speech.buf.length} byte · ${text.length} karakter${attempt > 1 ? ' · 2. deneme' : ''}`);
          const speech = r.speech;
          if (memory.size > 300) memory.delete(memory.keys().next().value!);
          memory.set(key, speech);
          if (persist) writeDisk(key, speech);
          return speech;
        }
        console.warn(`[tts] ${label || 'istek'} · ${sel.model} · ${sel.voice} · BAŞARISIZ (deneme ${attempt}/2) · ${ms} ms · ${r.error}`);
      }
      return null;
    }).finally(() => inflight.delete(key));
    inflight.set(key, job);
  }
  return job;
}

export async function warmOpening(sel: VoiceSel) {
  if (!ttsEnabled(sel)) return;
  const s = await synthesize(BRIEF_OPENING, sel, 'açılış (hazırlık)', true);
  console.log(s ? `Açılış sesi hazır: ${voiceId(sel)}` : `Açılış sesi hazırlanamadı: ${voiceId(sel)}`);
  for (const line of SCRIPTED_LINES) synthesize(line, sel, 'hazır komut (hazırlık)', true).catch(() => {});
  for (const line of UYARI_KALIPLARI) synthesize(line, sel, 'bekçi uyarısı (hazırlık)', true).catch(() => {});
}

export const preview = (sel: VoiceSel) => synthesize(PREVIEW_TEXT, sel, `önizleme ${voiceId(sel)}`, true);
