import './envYukle.js';
import 'dotenv/config';
import express, { type Response } from 'express';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runJarvis } from './agent.js';
import { BRIEF_OPENING, BRIEF_TRIGGER } from './brief.js';
import { buildDashboard } from './dashboard.js';
import { IMG_DIR } from './imagegen.js';
import { aktifChatModel, aktifKaynak, aktifMock, aktifProvider, beyinBaglamiyla, CHAT_MODEL, KAYNAK, MOCK, PROVIDER, RouteLLMError, VISION_MODEL } from './routellm.js';
import { aktifKullanici, ayarKaydet, ayarYukle, kullaniciylaCalistir, kullaniciMiddleware, reqKullanici, type KullaniciAyarlari } from './kullanici.js';
import { hitapDuzelt, sttVar, transcribe, STT_MODEL } from './stt.js';
import { beyinRouter, hataCumlesi } from './beyin.js';
import { beyinCereziOku } from './beyinCerezi.js';
import { gokNote, gokRouter, initGok, setGokRequest, type GokBaglam } from './gok.js';
import { bekciRouter, initBekci } from './bekci/index.js';
import { initUltron, ultronRouter, ultronSesCoz } from './ultron/index.js';
import { toplantiRouter } from './toplanti/index.js';
import {
  BROWSER, DEFAULT_RATE, clampRate, cloudVoice, defaultVoice, isRoutedModel, loadCatalog, preview, providerVoices, synthesize, ttsEnabled, voiceId, warmOpening,
  type VoiceSel,
} from './tts.js';
import { knownImageUrls, type PhotoMode } from './photos.js';
import { DEFAULT_WAKE, greetingPeriod, health, mergeWake, type WakeConfig } from './wake.js';
import { addMemory, getMemory, getProfile, removeMemory, saveProfile } from './profile.js';
import { markBlocked } from './youtube.js';
import { control, homeState, initHome, type DeviceId, type HomeAction } from './home.js';
import { initLibrary, libraryRouter } from './library.js';
import { libraryPartsRouter } from './libraryParts.js';
import { initLab, labNote, setLabRequest } from './lab.js';
import { initNewsCenter, newsCenterRouter } from './newsCenter.js';
import { advisorRouter, initAdvisor, kitapSohbetiNotu } from './bookAdvisor.js';
import { elevenReady, isEleven } from './eleven.js';
import { isLocalVoice, localVoiceAvailable, localVoices } from './localVoices.js';
import { dataDir, isVercel } from './paths.js';
import type { StoredMessage } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
// Web modu: HOST ortam değişkeniyle (varsayılan 0.0.0.0) herkese açık sunulur.
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = dataDir();
const DATA_FILE = path.join(DATA_DIR, 'state.json');
const APP_ROOT = process.env.JARVIS_APP_ROOT || path.join(__dirname, '..', '..');

// ---------- Kalıcı durum (tek konuşma, tüm cihazlarda ortak) ----------
interface State {
  messages: StoredMessage[];
  photoMode: PhotoMode;
  /** Uygulama dili sabittir; eski durum dosyalarındaki tercihler açılışta Türkçeye taşınır. */
  language: 'tr';
  /** Ekran: mark1 (sade) · mark2 (yoğun HUD) */
  ui?: 'mark1' | 'mark2';
  lastClient: string | null;
  /** Seslendiren: Ayarlar'dan seçilir. .env yalnızca varsayılan. */
  voice?: VoiceSel;
  /** "Jarvis efekti": sahne geçiş sesi */
  sfx?: boolean;
  /** İki alkışla uyanma ayarları */
  wake?: WakeConfig;
}
let migratedLanguage = false;
function loadState(): State {
  try {
    const saved = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) as State & { fridayVoice?: VoiceSel };
    delete saved.fridayVoice;
    migratedLanguage = saved.language !== 'tr';
    return { ...saved, language: 'tr' };
  } catch {
    return { messages: [], photoMode: 'haber', language: 'tr', lastClient: null };
  }
}
const eskiState = loadState();
// Web modu: durum kullanici basina SQLite'ta tutulur. Eski tek-kullanicili state.json, 'yerel' kullanicisina tasinir.
const kullaniciState: KullaniciAyarlari = ayarYukle('yerel');
if (!kullaniciState.mesajlar.length && eskiState.messages?.length) {
  kullaniciState.mesajlar = eskiState.messages as unknown[];
  kullaniciState.ses = eskiState.voice ?? null;
  kullaniciState.sfx = eskiState.sfx ?? null;
  kullaniciState.ui = eskiState.ui ?? null;
  kullaniciState.wake = eskiState.wake ?? null;
  ayarKaydet('yerel', kullaniciState);
}
const ayarOnbellek = new Map<string, KullaniciAyarlari>();
function aktifAyar(): KullaniciAyarlari {
  const id = aktifKullanici();
  let a = ayarOnbellek.get(id);
  if (!a) { a = ayarYukle(id); ayarOnbellek.set(id, a); }
  return a;
}
ayarOnbellek.set('yerel', kullaniciState);
const state = {
  get messages(): StoredMessage[] { return aktifAyar().mesajlar as StoredMessage[]; },
  set messages(v: StoredMessage[]) { aktifAyar().mesajlar = v as unknown[]; },
  get photoMode(): PhotoMode { return (aktifAyar().photoMode as PhotoMode) || 'haber'; },
  set photoMode(v: PhotoMode) { aktifAyar().photoMode = v; },
  language: 'tr' as const,
  get ui(): 'mark1' | 'mark2' | undefined { return (aktifAyar().ui as any) || undefined; },
  set ui(v: 'mark1' | 'mark2' | undefined) { aktifAyar().ui = v ?? null; },
  lastClient: null as string | null,
  get voice(): VoiceSel | undefined { return aktifAyar().ses || undefined; },
  set voice(v: VoiceSel | undefined) { aktifAyar().ses = v ?? null; },
  get ultronSes(): VoiceSel | null { return aktifAyar().ultronSes ?? null; },
  set ultronSes(v: VoiceSel | null) { aktifAyar().ultronSes = v; },
  get sfx(): boolean | undefined { return aktifAyar().sfx ?? undefined; },
  set sfx(v: boolean | undefined) { aktifAyar().sfx = v ?? null; },
  get wake(): WakeConfig | undefined { return (aktifAyar().wake as WakeConfig) || undefined; },
  set wake(v: WakeConfig | undefined) { aktifAyar().wake = v ?? null; },
};
function saveState() { ayarKaydet(aktifKullanici(), aktifAyar()); }
if (eskiState.voice && isEleven(eskiState.voice.model)) {
  kullaniciState.ses = { model: 'supertonic-3', voice: 'sample-01', speed: clampRate(eskiState.voice.speed) };
  ayarKaydet('yerel', kullaniciState); ayarOnbellek.set('yerel', kullaniciState);
}

// ---------- Ses seçimi ----------
{ const w = defaultVoice().warning; if (w) console.warn(`[tts] UYARI: ${w}`); }
/**
 * Seçili ses şu anki beyinde çalışır mı? Tarayıcı sesi ve ElevenLabs her zaman; sağlayıcı sesi yalnızca o sağlayıcı
 * seslendirme sunuyorsa ve ses onun listesindeyse (Gemini'ye geçince eski gpt-audio sesi cümleleri sessiz bırakmasın).
 */
function validVoice(v: VoiceSel | undefined): v is VoiceSel {
  if (!v || typeof v.model !== 'string' || typeof v.voice !== 'string') return false;
  // Yerel Supertonic sesi yalnızca masaüstünde çalışır: Vercel'de geçersiz sayılır, bulut sesine düşülür.
  if (isLocalVoice(v.model, v.voice)) return localVoiceAvailable();
  if (v.model === BROWSER) return true;
  // ElevenLabs: anahtar varsa ve ses kimliği biçimi doğruysa (sesler hesaptan gelir, npm run voices'tan değil)
  if (isEleven(v.model)) return elevenReady() && /^[A-Za-z0-9]{8,40}$/.test(v.voice);
  if (isRoutedModel(v.model) || aktifMock() || !aktifProvider().tts) return false;
  const list = providerVoices();
  // Abacus'ta katalog hiç ölçülmediyse (npm run voices) .env'deki ses kabul edilir
  return (aktifProvider().tts === 'chat-audio' && !list.length) || list.some(c => c.model === v.model && c.voice === v.voice);
}
if (state.voice && !validVoice(state.voice)) console.warn(`[tts] Kayıtlı ses bu beyinde yok (${voiceId(state.voice)}); varsayılan ses kullanılıyor.`);
/** Kayıtlı ses silinmez: başka beyne geçip dönünce seçim geri gelir. */
const currentVoice = (): VoiceSel => (validVoice(state.voice) ? state.voice : defaultVoice().sel);
/** Ultron'un sesi Jarvis'inkinden ayrı saklanır; seçilmediyse sağlayıcı varsayılanı kullanılır. */
const ultronVoice = (): VoiceSel | null => (validVoice(state.ultronSes ?? undefined) ? state.ultronSes : null);
const sfx = () => state.sfx ?? true;
const wakeCfg = (): WakeConfig => mergeWake(DEFAULT_WAKE, state.wake ?? {});

/** Karşılama cümleleri seçili sesle önceden üretilip diske yazılır: uyanışta ağ beklemeden çalsın. */
function warmGreetings(v: VoiceSel = currentVoice()) {
  if (!ttsEnabled(v)) return;
  const g = wakeCfg().greetings;
  for (const [period, text] of Object.entries(g)) {
    synthesize(text, v, `karşılama (${period})`, true).catch(() => {});
  }
}

// ---------- SSE: istemciye anlık olaylar ----------
interface Client { id: string; res: Response }
const clients = new Map<string, Client>();
function broadcast(event: object) {
  const data = `data: ${JSON.stringify(event)}\n\n`;
  for (const c of clients.values()) {
    if (c.res.writableEnded) { clients.delete(c.id); continue; }
    c.res.write(data);
  }
}
initHome(broadcast);
initLab(broadcast);
initGok(broadcast);
initBekci(broadcast);
initUltron({ jarvisSes: () => currentVoice(), ultronSes: () => ultronVoice() });
initNewsCenter(broadcast);
initAdvisor(broadcast);
initLibrary(broadcast);

const app = express();
app.disable('x-powered-by');
app.use(kullaniciMiddleware);
// Kullanici beyni: kullanicinin kaydettigi anahtar varsa onu, yoksa sunucu .env beynini kullanir.
app.use((req, _res, next) => {
  const id = reqKullanici(req);
  const a = ayarYukle(id);
  // Vercel'de /tmp örnek başına: kayıtlı ayar yoksa şifreli çerezdeki beyin kullanılır.
  const beyin = a.beyin ?? beyinCereziOku(req, id);
  beyinBaglamiyla(beyin, beyin ? 'dosya' : 'env', () => next());
});
app.use(express.json({ limit: '12mb' })); // fotoğraf (istemci ~1280 px JPEG'e küçültür)

/** Vercel fonksiyonu 60 sn'de kesilir. Bağlantıyı ondan önce kendimiz kapatıp istemcinin yeniden bağlanmasını sağlarız. */
const SSE_YASAM_MS = isVercel ? 30_000 : 0;

app.get('/api/events', (req, res) => {
  const id = String(req.query.client || Math.random());
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  // EventSource bu süre sonra yeniden bağlanır (Vercel'de bağlantı 30 sn'de kapanır).
  res.write(`retry: ${isVercel ? 2000 : 3000}\n\n`);
  res.write(': bağlandı\n\n');
  clients.set(id, { id, res });
  const ping = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 20000);
  let yasam: ReturnType<typeof setTimeout> | null = null;
  if (SSE_YASAM_MS) {
    yasam = setTimeout(() => {
      if (res.writableEnded) return;
      // Son bir yorum satırı + düzgün kapanış: istemci hata görmez, kendi yeniden bağlanır.
      res.write(': yenile\n\n');
      res.end();
    }, SSE_YASAM_MS);
    yasam.unref?.();
  }
  req.on('close', () => {
    clearInterval(ping);
    if (yasam) clearTimeout(yasam);
    // Aynı istemci yeniden bağlandıysa eski bağlantının kapanışı yenisini silmesin
    if (clients.get(id)?.res !== res) return;
    clients.delete(id);
  });
});

const uiMode = () => state.ui ?? 'mark1';
const settingsEvent = () => ({ type: 'settings', photoMode: state.photoMode, voice: currentVoice(), ultronVoice: ultronVoice(), sfx: sfx(), wake: wakeCfg(), ui: uiMode(), language: state.language });
/** Beyin (sağlayıcı/anahtar) değişti: sesi tazele, istemcilere haber ver. Anahtarlar ve Beyin sekmeleri aynı işi yapar. */
const beyinDegisti = () => {
  const v = currentVoice();
  console.log(`[tts] seslendiren: ${voiceId(v)}`);
  if (ttsEnabled(v)) { warmOpening(v).catch(() => {}); warmGreetings(v); }
  broadcast({ type: 'beyin' });
  broadcast(settingsEvent());
};

app.get('/api/onay', (req, res) => {
  const a = ayarYukle(reqKullanici(req));
  res.json({ onay: a.onay || 0 });
});
app.post('/api/onay', (req, res) => {
  const a = ayarYukle(reqKullanici(req));
  a.onay = Date.now();
  ayarKaydet(reqKullanici(req), a);
  res.json({ ok: true });
});

app.get('/api/state', (_req, res) => {
  res.json({
    messages: state.messages.slice(-50),
    photoMode: state.photoMode,
    language: state.language,
    tts: ttsEnabled(currentVoice()),
    voice: currentVoice(),
    ultronVoice: ultronVoice(),
    // Savaş Modu'nun Ultron ses profili: istemci Göz/Konsey'de de bunu kullanır
    ultronWarVoice: ultronSesCoz(),
    sfx: sfx(),
    wake: wakeCfg(),
    ui: uiMode(),
    // Sunucuda ses tanıma yoksa istemci doğrudan tarayıcının ses tanımasını kullanır
    stt: sttVar(),
    beyin: { saglayici: aktifProvider().id, ad: aktifProvider().ad, kaynak: aktifKaynak() },
    // El Kontrolü yüz HUD etiketi ("AD · TANINDI"); ad repoda değil .env'de
    userName: process.env.USER_NAME || '',
    mock: aktifMock(),
    model: aktifChatModel(),
  });
});

// ---------- Sabah panosu ----------
const lastModel = () => [...state.messages].reverse().find(m => m.reply?.model)?.reply?.model ?? CHAT_MODEL;
const dashboard = () => buildDashboard({ model: lastModel() });

app.get('/api/dashboard', async (_req, res) => {
  try {
    res.json(await dashboard());
  } catch (e: any) {
    console.error('Pano hatası:', e);
    res.status(500).json({ error: String(e?.message || e) });
  }
});

// 5 dakikada bir istemciye taze pano (kaynakların kendi önbellekleri 10 dk).
setInterval(() => {
  if (!clients.size) return;
  dashboard()
    .then(data => broadcast({ type: 'dashboard', data }))
    .catch(e => console.warn('Pano yayınlanamadı:', e));
}, 5 * 60_000).unref();

// ---------- Seslendiren ----------
app.get('/api/voices', (_req, res) => {
  const list = providerVoices().map(({ id, model, voice, label, provider, f0, wpm }) => ({
    id, model, voice, label, provider, wpm,
    f0: f0?.length ? Math.round(f0.reduce((a, b) => a + b, 0) / f0.length) : null,
  }));
  // Yerel sesler Vercel'de listede görünmez: seçilse bile çalınamıyor.
  res.json({ voices: [...(localVoiceAvailable() ? localVoices : []), ...list], current: currentVoice(), ultron: ultronVoice(), tested: loadCatalog().length });
});

app.get('/api/voices/preview', async (req, res) => {
  try {
    const [model, voice] = String(req.query.id || '').split(':');
    const sel = { model, voice, speed: DEFAULT_RATE };
    if (isLocalVoice(model, voice) && localVoiceAvailable()) {
      const number = Number(voice.slice(-2));
      const samplePath = path.join(APP_ROOT, 'ses-ornekleri', `örnek-${number}.wav`);
      if (fs.existsSync(samplePath)) {
        res.setHeader('Content-Type', 'audio/wav');
        res.setHeader('Cache-Control', 'public, max-age=604800');
        return res.sendFile(samplePath);
      }
    }
    if (!model || !voice || model === BROWSER || !validVoice(sel)) return res.status(400).json({ error: 'geçersiz ses', fallback: 'browser' });
    const s = await preview(sel).catch(e => { console.warn('[tts] önizleme hatası:', String(e?.message || e)); return null; });
    if (!s) return res.status(503).json({ error: 'önizleme üretilemedi', fallback: 'browser' });
    res.setHeader('Content-Type', s.mime);
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.end(s.buf);
  } catch (e: any) {
    console.warn('[tts] önizleme hatası:', String(e?.message || e));
    if (res.headersSent) return res.end();
    res.status(503).json({ error: 'önizleme üretilemedi', fallback: 'browser' });
  }
});

app.post('/api/settings', (req, res) => {
  // Eski istemciler dil gönderebilir; tercih olarak kaydetmeden Türkçeyi sabit tut.
  state.language = 'tr';
  if (req.body.photoMode === 'haber' || req.body.photoMode === 'video') state.photoMode = req.body.photoMode;
  if (typeof req.body.sfx === 'boolean') state.sfx = req.body.sfx;
  if (req.body.ui === 'mark1' || req.body.ui === 'mark2') state.ui = req.body.ui;
  if (req.body.voice) {
    const v = req.body.voice;
    const sel: VoiceSel = { model: String(v.model ?? ''), voice: String(v.voice ?? ''), speed: clampRate(Number(v.speed ?? currentVoice().speed)) };
    if (!validVoice(sel)) return res.status(400).json({ error: 'Bu ses doğrulanmış listede yok (npm run voices)' });
    const changed = voiceId(sel) !== voiceId(currentVoice());
    state.voice = sel;
    console.log(`[tts] seslendiren: ${voiceId(sel)} · hız ${sel.speed}${changed ? ' (yeni cevaptan itibaren)' : ''}`);
    if (changed) {
      warmOpening(sel).catch(() => {});
      warmGreetings(sel);
    }
  }
  // Ultron'un sesi ayrı kaydedilir: Jarvis'in seçimi Ultron'u, Ultron'unki Jarvis'i değiştirmez.
  if (req.body.ultronVoice) {
    const u: any = req.body.ultronVoice;
    const sel: VoiceSel = { model: String(u.model ?? ''), voice: String(u.voice ?? ''), speed: clampRate(Number(u.speed ?? 0.94)) };
    if (sel.model !== BROWSER && !validVoice(sel)) return res.status(400).json({ error: 'Ultron için seçilen ses doğrulanmış listede yok' });
    state.ultronSes = sel;
    console.log(`[tts] Ultron sesi: ${voiceId(sel)} · hız ${sel.speed}`);
  }
  if (req.body.wake) {
    const before = JSON.stringify(wakeCfg().greetings);
    state.wake = mergeWake(wakeCfg(), req.body.wake);
    if (JSON.stringify(state.wake.greetings) !== before) warmGreetings();
  }
  saveState();
  broadcast(settingsEvent());
  res.json({ ok: true, voice: currentVoice(), sfx: sfx(), language: state.language });
});

// Web modu: masaüstü eylem köprüsü yok — tarayıcıda masaüstü otomasyonu çalıştırılamaz.
// ---------- Beyin (sağlayıcı + anahtar; Ayarlar → Beyin) ----------
app.use(gokRouter());
app.use(bekciRouter());
app.use(ultronRouter());
app.use(toplantiRouter());
app.use(beyinRouter({ degisti: beyinDegisti }));

// ---------- Kitaplık (El Kontrolü: raf haritası, kapak, özet, notlar) ----------
app.use(advisorRouter());
app.use(libraryPartsRouter());
app.use(libraryRouter());
app.use(newsCenterRouter(() => state.photoMode));

// ---------- Akıllı ev ----------
app.get('/api/home', (_req, res) => res.json(homeState()));
app.post('/api/home/:id', (req, res) => {
  const r = control(req.params.id as DeviceId, req.body as HomeAction);
  if ('hata' in r) return res.status(400).json({ error: r.hata });
  res.json(homeState());
});

// ---------- Profil (Hakkımda) ve hafıza ----------
app.get('/api/profile', (_req, res) => res.json({ profile: getProfile(), memory: getMemory() }));
app.post('/api/profile', (req, res) => {
  if (typeof req.body?.text !== 'string' || !req.body.text.trim()) return res.status(400).json({ error: 'tanıtım boş olamaz' });
  const p = saveProfile(req.body.text);
  console.log(`[profil] güncellendi · ${p.text.length} karakter`);
  res.json({ profile: p });
});
app.post('/api/memory', (req, res) => {
  const item = addMemory(String(req.body?.text ?? ''));
  if (!item) return res.status(400).json({ error: 'not boş ya da zaten var' });
  console.log(`[hafıza] elle eklendi [${item.id}] ${item.text}`);
  res.json({ item, memory: getMemory() });
});
app.delete('/api/memory/:id', (req, res) => {
  const item = removeMemory(req.params.id);
  if (!item) return res.status(404).json({ error: 'not bulunamadı' });
  console.log(`[hafıza] elle silindi [${item.id}] ${item.text}`);
  res.json({ memory: getMemory() });
});

// Oynatıcı "sahibi bu sitede oynatılmasını engelledi" dedi (oEmbed bunu göremiyor; ör. LaLiga): bir daha önerilmesin
app.post('/api/video-blocked', (req, res) => {
  const id = String(req.body?.id ?? '');
  markBlocked(id);
  console.log(`[youtube] Jarvis içinde oynamıyor (kod ${req.body?.code ?? '?'}): ${id}`);
  res.json({ ok: true });
});

// ---------- İki alkışla uyanma ----------
// Saat senkronu: istemci gidiş-dönüş süresinin yarısını düşerek sunucu saatine göre ofsetini hesaplar.
app.get('/api/time', (_req, res) => res.json({ now: Date.now() }));

// Açılış sekansındaki sistem kontrolleri: hepsi gerçek ölçüm.
app.get('/api/health', async (_req, res) => res.json(await health()));

// Çift alkış duyuldu → "dikkat" (ya da süre doldu → geri uykuya)
app.post('/api/attention', (req, res) => {
  const end = req.body?.end === true;
  console.log(`[uyanış] ${end ? 'dikkat bitti' : 'çift alkış → dikkat'}${req.body?.heard ? ` · duyulan: "${String(req.body.heard).slice(0, 60)}"` : ''}`);
  broadcast(end ? { type: 'attention_end' } : { type: 'attention', ms: 6000 });
  res.json({ ok: true });
});

// Uyanış: açılış sekansı aynı anda (sunucu zamanı + 350 ms) başlar.
/** Sabah özeti günde bir kez: günün ilk, öğleden önceki uyanışında */
let sabahGunu = '';
app.post('/api/wake', (req, res) => {
  const cfg = wakeCfg();
  const gun = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
  const saat = Number(new Date().toLocaleString('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', hour12: false }));
  const sabah = !!cfg.sabahOzeti && sabahGunu !== gun && saat < 13;
  if (sabah) sabahGunu = gun;
  const period = greetingPeriod();
  const at = Date.now() + 350;
  console.log(`[uyanış] ${String(req.body?.via || 'test')} · sekans ${new Date(at).toISOString().slice(11, 23)} · karşılama (${period})${req.body?.heard ? ` · duyulan: "${String(req.body.heard).slice(0, 60)}"` : ''}`);
  broadcast({ type: 'wake', at, greeting: { period, text: cfg.greetings[period] }, brief: cfg.briefOnWake && !sabah, sabah, voice: currentVoice(), via: String(req.body?.via || 'test') });
  res.json({ ok: true, at });
});

app.post('/api/sleep', (_req, res) => {
  console.log('[uyanış] uykuya geçildi');
  broadcast({ type: 'sleep' });
  res.json({ ok: true });
});

app.post('/api/clear', (_req, res) => {
  state.messages = [];
  state.lastClient = null;
  saveState();
  broadcast({ type: 'cleared' });
  res.json({ ok: true });
});

// ---------- Sohbet: sahneler hazır oldukça akar ----------
let busy = false;
app.post('/api/chat', async (req, res) => {
  // Tarayıcının ses tanımasından gelen metinde de yanlış duyulmuş hitap düzelir ("Cervis" → "Jarvis")
  const text = hitapDuzelt(String(req.body.text || '').trim().slice(0, 2000));
  const image = typeof req.body.image === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(req.body.image) ? req.body.image : undefined;
  const client = String(req.body.client || '');
  // Uzay Laboratuvarı açıksa ekrandaki durum (istemcinin gönderdiği JSON, en çok 24 KB; tarama sonuçları dahil)
  const labRaw = req.body.lab && typeof req.body.lab === 'object' ? JSON.stringify(req.body.lab) : '';
  const labOk = !!labRaw && labRaw.length <= 24_000;
  // Gece Gökyüzü Modu açıksa ekranın özeti (istemci hesaplar: katalog + astrometri çözümü)
  const gokRaw = req.body.gok && typeof req.body.gok === 'object' ? JSON.stringify(req.body.gok) : '';
  const gokOk = !!gokRaw && gokRaw.length <= 32_000 && Array.isArray(req.body.gok.yildizlar);
  const desktopContext = typeof req.body.desktopContext === 'string' && req.body.desktopContext.length <= 6_000
    ? req.body.desktopContext
    : undefined;
  if (!text && !image) return res.status(400).json({ error: 'boş mesaj' });
  if (busy) return res.status(409).json({ error: 'Jarvis şu an başka bir cevabı hazırlıyor' });
  busy = true;
  const t0 = Date.now();

  state.lastClient = client;

  // Ses bu cevaba sabitlenir: cevap sürerken Ayarlar'dan değişse de bu cevap tek sesle biter.
  const voice = { ...currentVoice() };
  const replyId = randomUUID();
  const userMsg: StoredMessage = { role: 'user', text: image ? `📷 ${text || 'Bu ne?'}` : text, at: new Date().toISOString() };
  const history = state.messages.slice();
  state.messages.push(userMsg);
  broadcast({ type: 'user', message: userMsg, origin: client });
  // Açılışın sesi diskte hazır: brifing yazılmayı beklemeden Jarvis hemen cevap versin.
  if (BRIEF_TRIGGER.test(text)) broadcast({ type: 'opening', text: BRIEF_OPENING, voice, origin: client });

  let total = 0;
  let firstTts = false;
  setLabRequest(labOk ? { ctx: req.body.lab, client } : null);
  const lab = labOk ? labNote() : undefined;
  setGokRequest(gokOk ? { ctx: req.body.gok as GokBaglam, client } : null);
  const gok = gokNote();
  // Kitap sohbeti: { id, ilk } (istemci sohbet modundayken gönderir)
  const ks = req.body.kitapSohbeti;
  const kitapNotu = ks && typeof ks.id === 'string' ? kitapSohbetiNotu(ks.id, ks.ilk === true) ?? undefined : undefined;
  try {
    const reply = await runJarvis({
      text,
      image,
      lab,
      gok,
      kitapNotu,
      desktopContext,
      history,
      photoMode: state.photoMode,
      progress: line => broadcast({ type: 'progress', line, origin: client }),
      onScene: (index, sahne) => {
        total = index + 1;
        broadcast({ type: 'scene', replyId, index, sahne, voice, origin: client });
        // Sesi sahne gelir gelmez üret (aynı anda en fazla 3; istemcinin isteği bu işi paylaşır).
        synthesize(sahne.ses, voice, `sahne ${index + 1}`).then(s => {
          if (s && !firstTts) {
            firstTts = true;
            console.log(`[zaman] ilk TTS hazır · sahne ${index + 1} · ${Date.now() - t0} ms`);
          }
        }).catch(() => {});
      },
      onSceneUpdate: (index, foto) => broadcast({ type: 'scene_update', replyId, index, foto, origin: client }),
      onScenesDone: count => broadcast({ type: 'scene_end', replyId, count, origin: client }),
    });
    const full = { ...reply, id: replyId, voice };
    console.log(`[beyin] ${full.router} → ${full.model} · ${full.sahneler.length} sahne · ${Date.now() - t0} ms`);
    const msg: StoredMessage = { role: 'assistant', text: full.sahneler.map(s => s.ses).join(' '), at: full.created_at, reply: full };
    state.messages.push(msg);
    saveState();
    broadcast({ type: 'reply', message: msg, origin: client });
    res.json({ ok: true, scenes: total });
  } catch (e: any) {
    console.error(e);
    // Teknik hatayı gizleme; kullanıcıya gerçek nedeni söyle (anahtar, kota, model, ağ).
    const mesaj = e instanceof RouteLLMError
      ? hataCumlesi(e.status, e.body, aktifChatModel())
      : /fetch failed|network|abort|timeout|ETIMEDOUT/i.test(String(e?.message || e))
        ? hataCumlesi(null)
        : String(e?.message || e);
    // İstek sınırı: teknik 413 yerine açık Türkçe cümle, 502 yerine 200 (akış çökmesin).
    const sinir = e instanceof RouteLLMError && (e.status === 413 || /token|limit|too (large|long)|maximum context|exceed/i.test(e.body));
    const son = sinir ? 'Bu soru için gereken bağlam modelin istek sınırını aşıyor efendim. Soruyu kısaltıp yeniden deneyin.' : mesaj;
    broadcast({ type: 'error', error: son, origin: client });
    res.status(200).json({ ok: false, error: son });
  } finally {
    busy = false;
    setLabRequest(null);
    setGokRequest(null);
  }
});

// Sahne sesi. v = cevaba sabitlenmiş ses (model:voice); i/n yalnızca log için.
app.get('/api/tts', async (req, res) => {
  try {
    // sp: konuşan. ultron → Savaş Modu'nun Ultron sesi (Göz ve Konsey aynı profili kullanır).
    const sp = String(req.query.sp || '').toLowerCase();
    const spk = sp === 'ultron' || sp === 'war' || sp === 'ultron_war';
    const varsayilan = (spk ? ultronSesCoz() : null) ?? currentVoice();
    const [model, voice] = String(req.query.v || '').split(':');
    let sel: VoiceSel = model && voice ? { model, voice, speed: varsayilan.speed } : varsayilan;
    // İstemci yerel bir ses isteyebilir (eski cevap ya da eski ayar): bu ortamda çalışmıyorsa bulut sesine geç.
    if (isLocalVoice(sel.model, sel.voice) && !localVoiceAvailable()) {
      const bulut = cloudVoice([], varsayilan.speed);
      if (bulut) { console.warn(`[tts] ${sel.model}:${sel.voice} bu ortamda yok; bulut sesine geçildi (${bulut.model}:${bulut.voice})`); sel = bulut; }
      else return res.status(204).end();
    }
    if (!validVoice(sel) || !ttsEnabled(sel)) return res.status(204).end();
    const label = req.query.i ? `sahne ${req.query.i}/${req.query.n ?? '?'}` : 'istek';
    // ElevenLabs: önceki/sonraki cümle bağlamı (tonlama cümleden cümleye kopmasın)
    const ctx = { prev: req.query.prev ? String(req.query.prev).slice(0, 500) : undefined, next: req.query.next ? String(req.query.next).slice(0, 500) : undefined };
    const speech = await synthesize(String(req.query.text || '').slice(0, 1000), sel, label, false, ctx);
    if (!speech) return res.status(503).end(); // istemci bir kez yeniden dener, olmazsa cevabın kalanı tarayıcı sesine geçer
    res.setHeader('Content-Type', speech.mime);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.end(speech.buf);
  } catch (e) {
    console.error('TTS hatası:', e);
    res.status(503).end();
  }
});

// ---------- Ses tanıma: MediaRecorder kaydı → RouteLLM ----------
app.post('/api/stt', express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '10mb' }), async (req, res) => {
  const mime = String(req.headers['content-type'] || '');
  if (!sttVar()) return res.status(501).json({ error: 'sunucuda ses tanıma yok', tarayici: true });
  if (!Buffer.isBuffer(req.body) || req.body.length < 1000) return res.status(400).json({ error: 'kayıt boş' });
  const controller = new AbortController();
  req.on('aborted', () => controller.abort());
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  try {
    // Bağlam: son konuşma (belirsiz kelime doğru seçilsin, "ağır gelmesi" → "yağmur gelmesi" olmasın)
    const r = await transcribe(req.body, mime, state.messages.slice(-4).map(m => m.text), controller.signal);
    console.log(`[stt] ${r.model} · ${mime.split(';')[0]} · ${Math.round(req.body.length / 1024)} KB · ${r.ms} ms · "${r.text.slice(0, 60)}"`);
    res.json(r);
  } catch (e: any) {
    console.warn(`[stt] ${STT_MODEL} başarısız: ${String(e?.message || e).slice(0, 160)}`);
    // 502 sohbet akışını çökertiyordu: istemci boş metin görüp tarayıcının
    // SpeechRecognition yedeğine düşer (200 + boş metin + "tarayici: true").
    if (!res.destroyed) res.status(200).json({ text: '', tarayici: true, error: 'ses yazıya çevrilemedi' });
  }
});

// İstemcinin ölçtüğü süreler (ilk ses çalmaya başladı vb.) sunucu loguna düşsün.
app.post('/api/metrics', (req, res) => {
  const { event, ms, detail } = req.body ?? {};
  if (typeof event === 'string' && typeof ms === 'number') console.log(`[zaman] istemci · ${event} · ${Math.round(ms)} ms${detail ? ' · ' + String(detail).slice(0, 80) : ''}`);
  res.json({ ok: true });
});

// Yapay zekayla üretilmiş temsili görseller
app.get('/api/genimg/:file', (req, res) => {
  const file = path.basename(req.params.file);
  if (!/^[0-9a-f]{20}\.png$/.test(file)) return res.status(404).end();
  res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
  res.sendFile(path.join(IMG_DIR, file), err => err && res.status(404).end());
});

// Haber fotoğrafları için proxy (bazı siteler başka sitelerden gösterimi engelliyor)
app.get('/api/img', async (req, res) => {
  const u = String(req.query.u || '');
  if (!knownImageUrls.has(u)) return res.status(404).end();
  try {
    const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) return res.status(502).end();
    res.setHeader('Content-Type', r.headers.get('content-type') || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch {
    res.status(502).end();
  }
});

// Üretim: derlenmiş arayüzü aynı porttan sun (HOST ile her arayüze açılır)
const dist = path.join(APP_ROOT, 'web', 'dist');
if (!isVercel && fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

export default app;

if (!isVercel) {
  app.listen(PORT, HOST, () => {
  const v = currentVoice();
  console.log(`Jarvis sunucusu: http://${HOST}:${PORT}  ${aktifMock() ? '(DEMO MODU — beyin yok; Ayarlar → Beyin)' : `(beyin: ${aktifProvider().ad} · ${aktifChatModel()})`}`);
  console.log(`[tts] seslendiren: ${voiceId(v)} · STT: ${STT_MODEL || 'tarayıcı'}`);
  if (aktifProvider().tts === 'chat-audio' && !aktifMock() && !providerVoices().length) console.warn('[tts] Doğrulanmış ses kataloğu yok: `npm run voices` çalıştırın.');
  warmOpening(v).catch(e => console.warn('Açılış sesi hazırlanamadı:', e));
  warmGreetings(v);
  });
}
