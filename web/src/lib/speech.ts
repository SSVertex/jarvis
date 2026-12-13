import { ttsUrl, type TtsCtx } from './api';
import type { VoiceSel } from './types';
import { languageInfo, normalizeLanguage, type Language } from './language';

/** Konuşan karakter. `war` ve `ultron_war`, Ultron'un Savaş Modu profilidir. */
export type Konusan = 'jarvis' | 'ultron' | 'ultron_war' | 'war';
/** Uygulamanın açık modu: konuşan kimliği parametre gelmezse buradan çıkarılır. */
export type SahneModu = 'sohbet' | 'konsey' | 'goz' | 'savas';

const BROWSER = 'browser';
const ULTRON_ADLARI = new Set(['ultron', 'ultron_war', 'ultron-war', 'war', 'savas', 'savaş', 'goz', 'göz', 'ultron_goz', 'ultron_gozu']);

function safeGet(k: string) { try { return localStorage.getItem(k); } catch { return null; } }
function safeSet(k: string, v: string | null) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* yok say */ } }

/**
 * Jarvis'in sesi.
 * - Sunucu TTS'i açıksa RouteLLM ses modeli çalınır, seviye Web Audio analizörüyle ölçülür.
 * - Ses cevaba sabitlenir (reply.voice). Bir sahnenin sunucu sesi alınamazsa bir kez yeniden denenir; yine olmazsa
 *   O CEVABIN KALANI tarayıcı sesine geçer. Önceden tek tek sahneler tarayıcı sesine düşebiliyor, sesler karışıyordu.
 */
class VoiceEngine {
  private audio = new Audio();
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private buf: Uint8Array<ArrayBuffer> | null = null;
  private simulated = 0;
  private simTarget = 0;
  private speakingBrowser = false;
  /** Başka cihaz seslendirirken bu cihazda çekirdeğin "konuşuyor" gibi oynaması için (performance.now sınırı) */
  private mimicUntil = 0;
  /** <audio> öğesi bir kez gerçekten çalabildi mi (iOS kilidi açıldı) */
  private elUnlocked = false;
  private prefetch = new Map<string, Promise<string | null>>();
  private cancelCurrent: (() => void) | null = null;
  /** Sunucu sesi açık mı (seçili ses 'browser' değilse) */
  serverTts = false;
  /** Konuşma hızı (playbackRate), 0.9–1.3 */
  rate = 1.08;
  /** Bu çalmada kullanılan hız: ElevenLabs sesleri hızı sunucuda alır, tarayıcıda esnetilmez (1,0) */
  private playRate = 1.08;
  /** "Jarvis efekti": sahne geçiş sesi */
  sfx = true;
  /** Bu cevap tarayıcı sesine geçti mi */
  private replyBrowser = false;
  language: Language = 'tr';
  /** Ses gerçekten çalmaya başlayınca (ilk ses ölçümü için) */
  onPlay: (() => void) | null = null;
  /** Cevap tarayıcı sesine geçince */
  onFallback: ((reason: string) => void) | null = null;

  constructor() {
    this.audio.preload = 'auto';
    this.audio.setAttribute('playsinline', '');
    this.audio.onplaying = () => this.onPlay?.();
  }

  /** Yeni cevap başlıyor: ses modu sıfırlanır (önceki cevabın yedeğe düşmesi bunu etkilemez). */
  beginReply() { this.replyBrowser = !this.serverTts; }

  // ---- Tarayıcı sesi (çevrimdışı yedek): her cihazın kendi sesleri var, seçim cihazda saklanır ----
  get browserVoiceName() { return safeGet('jarvis.browserVoice'); }
  set browserVoiceName(v: string | null) { safeSet('jarvis.browserVoice', v); }
  /** Ultron'un tarayıcı sesi Jarvis'inkinden ayrı saklanır (ikisi birbirinin sesini ezmez). */
  get ultronBrowserVoiceName() { return safeGet('jarvis.ultronBrowserVoice'); }
  set ultronBrowserVoiceName(v: string | null) { safeSet('jarvis.ultronBrowserVoice', v); }
  /** Jarvis'in seçili sesi: Ayarlar → Ses. Ayarlar ekranı açık değilken de tek kaynak burasıdır. */
  jarvisSel: VoiceSel | null = null;
  /** Ultron ses seçimi; yoksa Savaş Modu'nun Ultron profili kullanılır */
  ultronSel: VoiceSel | null = null;
  /** Savaş Modu'nun Ultron ses profili; sunucudan (/api/state) bir kez gelir. */
  ultronSunucuSesi: VoiceSel | null = null;
  /** Açık mod: konuşan kimliği parametre gelmezse buradan çıkarılır. */
  aktifMod: SahneModu = 'sohbet';
  /** Konsey odasında son konuşan taraf. */
  konseyKonusan: Konusan = 'jarvis';

  /** Jarvis sesini her yerden güncelle: ayar kaydı, hız değişimi, sunucu olayı aynı yere yazar. */
  setJarvisSel(v: VoiceSel | null) {
    const a = this.jarvisSel;
    if (v && a && v.model === a.model && v.voice === a.voice && v.speed === a.speed) return;
    this.jarvisSel = v;
    this.prefetch.clear();
  }
  setUltronSel(v: VoiceSel | null) {
    const a = this.ultronSel;
    if (v && a && v.model === a.model && v.voice === a.voice && v.speed === a.speed) return;
    this.ultronSel = v;
    this.prefetch.clear();
  }
  /** Mod değişti: Göz ve Savaş modunda konuşan Ultron'dur. */
  setMod(mod: SahneModu) {
    this.aktifMod = mod;
    if (mod === 'savas' || mod === 'goz') this.konseyKonusan = 'ultron';
  }
  /** Konuşan tarafı bildir (konsey sırası vb.). */
  konusan(kim: Konusan) { this.konseyKonusan = kim; }
  browserVoices(): SpeechSynthesisVoice[] {
    if (!('speechSynthesis' in window)) return [];
    const prefix = languageInfo(this.language).locale.toLowerCase().split('-')[0];
    // Gerçek cihaz sesleri (localService) önce gelsin; ağ sesleri yedekte kalsın.
    return speechSynthesis.getVoices()
      .filter(v => v.lang.toLowerCase().startsWith(prefix))
      .sort((a, b) => Number(b.localService) - Number(a.localService) || a.name.localeCompare(b.name));
  }

  /** Ses kimliğinden cihaz sesi ipucu: sample-11 → 'sample-11'; tarayıcı sesi → adı. */
  private tipOf(v?: VoiceSel): string | undefined {
    if (!v) return undefined;
    if (v.model === 'browser') return v.voice;
    if (v.model.startsWith('supertonic-')) return v.voice;
    return undefined;
  }

  setLanguage(language: Language) { this.language = normalizeLanguage(language); }

  /** Kullanıcı dokunuşuyla açılmış ses bağlamı (alkış dinleyicisi aynı bağlamı kullanır); henüz yoksa null. */
  get context(): AudioContext | null { return this.ctx; }

  /** Ses çalabilir durumda mı: bağlam çalışıyor ve <audio> kilidi açılmış. */
  get unlocked(): boolean { return this.ctx?.state === 'running' && this.elUnlocked; }

  /** Dokunuşsuz bağlamı sürdürmeyi dener (iOS ekran kilidinden sonra askıya alır); en fazla 300 ms bekler. */
  async resume(): Promise<boolean> {
    if (!this.ctx) return false;
    if (this.ctx.state !== 'running') await Promise.race([this.ctx.resume().catch(() => {}), new Promise(r => setTimeout(r, 300))]);
    return this.unlocked;
  }

  /** Sunucu sesi ya da tarayıcı sesi şu an çalıyor mu (alkış dinleyicisi bu sürede kapalı) */
  isPlaying(): boolean { return !this.audio.paused || this.speakingBrowser || (typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking); }

  /** Karşılamayı başka cihaz seslendirirken burada çekirdek ms boyunca konuşuyormuş gibi oynar. */
  mimic(ms: number) { this.mimicUntil = performance.now() + ms; }

  /** Kullanıcı hareketi (tıklama) sırasında çağrılmalı: iOS'ta sesin kilidini açar. Zaten açıksa dokunmaz (çalan sesi kesmez). */
  unlock() {
    if (this.unlocked) return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        this.ctx = new AC();
        const src = this.ctx.createMediaElementSource(this.audio);
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 512;
        this.buf = new Uint8Array(this.analyser.fftSize);
        src.connect(this.analyser);
        this.analyser.connect(this.ctx.destination);
      }
      this.ctx.resume();
      this.audio.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
      this.audio.play().then(() => { this.elUnlocked = true; }).catch(() => {});
      if ('speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(''));
    } catch { /* yok say */ }
  }

  progress(): number | null {
    const a = this.audio;
    if (a.paused || !a.src.startsWith('blob:') || !Number.isFinite(a.duration) || a.duration <= 0) return null;
    return Math.min(1, a.currentTime / a.duration);
  }

  level(): number {
    if (this.analyser && this.buf && !this.audio.paused) {
      this.analyser.getByteTimeDomainData(this.buf);
      let sum = 0;
      for (let i = 0; i < this.buf.length; i++) { const v = (this.buf[i] - 128) / 128; sum += v * v; }
      return Math.min(1, Math.sqrt(sum / this.buf.length) * 3.2);
    }
    if (this.speakingBrowser || performance.now() < this.mimicUntil) {
      if (Math.random() < 0.18) this.simTarget = 0.25 + Math.random() * 0.6;
      this.simulated += (this.simTarget - this.simulated) * 0.25;
      return this.simulated;
    }
    this.simulated *= 0.85;
    return this.simulated;
  }

  blip() {
    if (!this.sfx) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t0 = ctx.currentTime;

    const master = ctx.createGain();
    master.gain.value = 0.16;
    master.connect(ctx.destination);

    [1046.5, 1568].forEach((hz, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t0);
      const start = t0 + i * 0.07;
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(1, start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.26);
      osc.connect(g);
      g.connect(master);
      osc.start(start);
      osc.stop(start + 0.3);
    });

    const noise = ctx.createBufferSource();
    const len = Math.floor(ctx.sampleRate * 0.22);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
    noise.buffer = buf;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.setValueAtTime(900, t0);
    band.frequency.exponentialRampToValueAtTime(2600, t0 + 0.22);
    band.Q.value = 1.4;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.1, t0);
    ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
    noise.connect(band);
    band.connect(ng);
    ng.connect(master);
    noise.start(t0);
    noise.stop(t0 + 0.24);
  }

  chime() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t0 = ctx.currentTime + 0.01;
    const master = ctx.createGain();
    master.gain.value = 0.22;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(600, t0);
    lp.frequency.exponentialRampToValueAtTime(5200, t0 + 0.9);
    lp.connect(master);
    master.connect(ctx.destination);

    [0, 7].forEach(cents => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sawtooth';
      o.detune.value = cents;
      o.frequency.setValueAtTime(110, t0);
      o.frequency.exponentialRampToValueAtTime(220, t0 + 0.85);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.3);
      o.connect(g);
      g.connect(lp);
      o.start(t0);
      o.stop(t0 + 1.35);
    });
    [[1318.5, 0.55], [1975.5, 0.72]].forEach(([hz, at]) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = hz;
      const s = t0 + at;
      g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(0.35, s + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.7);
      o.connect(g);
      g.connect(master);
      o.start(s);
      o.stop(s + 0.75);
    });
    const len = Math.floor(ctx.sampleRate * 0.9);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / len);
    const n = ctx.createBufferSource();
    n.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6000;
    const ng = ctx.createGain();
    ng.gain.value = 0.05;
    n.connect(hp);
    hp.connect(ng);
    ng.connect(master);
    n.start(t0 + 0.3);
  }

  private key(text: string, v?: VoiceSel) { return `${this.language}\u0000${v ? `${v.model}:${v.voice}` : ''}\u0000${text}`; }

  preload(text: string, v?: VoiceSel, i?: number, n?: number, force = false, ctx: TtsCtx = {}): Promise<string | null> {
    if (!this.serverTts || (this.replyBrowser && !force)) return Promise.resolve(null);
    const k = this.key(text, v);
    if (!this.prefetch.has(k)) {
      this.prefetch.set(
        k,
        fetch(ttsUrl(text, v, i, n, ctx))
          .then(r => (r.status === 200 ? r.blob() : null))
          .then(b => (b ? URL.createObjectURL(b) : null))
          .catch(() => null),
      );
    }
    return this.prefetch.get(k)!;
  }

  private play(url: string): Promise<boolean> {
    const a = this.audio;
    return new Promise<boolean>(resolve => {
      let guard: ReturnType<typeof setTimeout> | undefined;
      const finish = (v: boolean) => {
        clearTimeout(guard);
        a.onended = a.onerror = a.onpause = a.onloadedmetadata = null;
        resolve(v);
      };
      this.cancelCurrent = () => finish(true);
      a.onended = () => finish(true);
      a.onerror = () => finish(false);
      a.onpause = () => { if (a.duration && a.currentTime >= a.duration - 0.3) finish(true); };
      a.onloadedmetadata = () => { if (Number.isFinite(a.duration)) guard = setTimeout(() => finish(true), (a.duration / this.playRate + 1.5) * 1000); };
      a.src = url;
      a.defaultPlaybackRate = a.playbackRate = this.playRate;
      a.preservesPitch = true;
      (a as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
      a.play().then(() => { this.elUnlocked = true; }).catch(() => finish(false));
    });
  }

  async speak(text: string, v?: VoiceSel, i?: number, n?: number, ctx: TtsCtx = {}): Promise<void> {
    // Ses verilmediyse Jarvis'in seçili sesi kullanılır: başka bir sese düşülmez.
    const sec = v ?? resolveVoiceForSpeaker('jarvis');
    this.stop();
    const gen = this.gen;
    if (sec.model === BROWSER) return this.speakBrowser(text, sec.voice || undefined);
    this.playRate = sec.model.startsWith('eleven_') ? 1 : this.rate;
    if (this.serverTts && !this.replyBrowser) {
      for (const wait of [0, 600, 1500, 3000]) {
        if (wait) await new Promise(r => setTimeout(r, wait));
        if (this.gen !== gen) return;
        if (wait) this.prefetch.delete(this.key(text, sec));
        const url = await this.preload(text, sec, i, n, false, ctx);
        if (this.gen !== gen) return;
        if (!url) continue;
        const ok = await this.play(url);
        this.cancelCurrent = null;
        if (ok || this.gen !== gen) return;
      }
      // Sunucu sesi (TTS) alınamadı: sessiz geçmek yerine tarayıcının yerleşik sesine geç.
      // Bu cevabın kalanı da tarayıcı sesiyle okunur (sesler karışmasın).
      this.replyBrowser = true;
      this.onFallback?.('seçili ses alınamadı; tarayıcı sesine geçildi');
      return this.speakBrowser(text, this.tipOf(sec));
    }
    return this.speakBrowser(text, this.tipOf(sec));
  }

  /** Sunucuya hiç gitmeden cihaz sesiyle konuş (Ultron ve sunucusuz ortamlar). */
  speakDevice(text: string, tip?: string): Promise<void> {
    this.stop();
    return this.speakBrowser(text, tip);
  }

  private speakBrowser(text: string, tip?: string): Promise<void> {
    if (!('speechSynthesis' in window)) return new Promise(r => setTimeout(r, Math.max(1500, text.length * 55)));
    return new Promise(resolve => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = languageInfo(this.language).locale;
      const voices = this.browserVoices();
      const kadin = tip === 'tr-kadin';
      const ultron = tip === 'ultron';
      // Her karakterin kendi tarayıcı sesi: Ultron Jarvis'in seçimini, Jarvis Ultron'unkini kullanmaz.
      const kayitli = ultron ? this.ultronBrowserVoiceName : this.browserVoiceName;
      const chosen = kayitli ? voices.find(v => v.name === kayitli) : undefined;
      // sample-01…15: ses-örnekleri profili → cihazdaki 5 temel ses × 3 perde.
      const sample = /^sample-(0?[1-9]|1[0-5])$/.exec(tip ?? '');
      const no = sample ? Number(sample[1]) : 0;
      const grup = no ? Math.floor((no - 1) / 5) : 0; // 0 doğal · 1 tok · 2 daha tok
      const cihaz = voices.filter(v => v.localService);
      const havuz = cihaz.length >= 5 ? cihaz : voices;
      const preferred = kadin
        ? voices.find(v => /yelda|filiz|seda|female|kadın/i.test(v.name) && v.name !== this.browserVoiceName) || voices.find(v => v.name !== chosen?.name) || voices[0]
        : ultron
          ? chosen || voices.find(v => /male|erkek|tolga|david|mark|george|deep|derin/i.test(v.name)) || voices[0]
          : sample
            ? havuz[(no - 1) % havuz.length] || chosen || voices[0]
            : chosen || voices.find(v => /google|premium|enhanced/i.test(v.name)) || voices[0];
      if (preferred) u.voice = preferred;
      u.rate = ultron ? 1.1 : this.rate;
      u.onstart = () => this.onPlay?.();
      u.pitch = kadin ? 1.12 : ultron ? 0.72 : sample ? [1, 0.98, 0.96][grup] : 0.95;
      const done = () => { this.speakingBrowser = false; resolve(); };
      u.onend = done;
      u.onerror = done;
      u.onboundary = () => { this.simTarget = 0.5 + Math.random() * 0.5; };
      this.cancelCurrent = done;
      this.speakingBrowser = true;
      speechSynthesis.speak(u);
      setTimeout(() => this.speakingBrowser && done(), 4000 + text.length * 120);
    });
  }

  /**
   * Ultron konuşur. Sıra: başlı Ultron sesi (Ayarlar → Ultron) → Savaş Modu'nun Ultron sesi
   * (/api/ultron/konus) → cihazdaki Ultron profili. Jarvis'in seçili sesi burada asla kullanılmaz.
   */
  /** Ultron sesi için sunucu sesi: Jarvis tarayıcı sesindeyken de çalışır. */
  private async ultronSesUrl(text: string, v: VoiceSel): Promise<string | null> {
    try {
      const r = await fetch(ttsUrl(text.slice(0, 600), v, undefined, undefined, { speaker: 'ultron' }));
      if (r.status !== 200) return null;
      const b = await r.blob();
      return b.size > 200 ? URL.createObjectURL(b) : null;
    } catch { return null; }
  }

  async speakUltron(text: string, sel?: VoiceSel | null): Promise<void> {
    this.stop();
    const gen = this.gen;
    // Tek merkez: Ayarlar'daki Ultron sesi → Savaş Modu profili → cihazın Ultron profili.
    const v = sel ?? resolveVoiceForSpeaker('ultron');
    if (v.model !== BROWSER) {
      this.playRate = v.model.startsWith('eleven_') ? 1 : this.rate;
      const url = await this.ultronSesUrl(text, v);
      if (this.gen !== gen) return;
      if (url && (await this.play(url))) return;
    }
    // Sunucunun Savaş Modu Ultron sesi (/api/ultron/konus).
    if (this.serverTts) {
      try {
        const r = await fetch(`/api/ultron/konus?metin=${encodeURIComponent(text.slice(0, 600))}`);
        if (r.status === 200) {
          const url = URL.createObjectURL(await r.blob());
          if (this.gen !== gen) { URL.revokeObjectURL(url); return; }
          this.playRate = this.rate;
          if (await this.play(url)) return;
        }
      } catch { /* sunucu sesi yok: cihaz sesi */ }
    }
    if (this.gen !== gen) return;
    console.warn('[ses] Ultron sunucu sesi alınamadı; cihazın Ultron profili kullanılıyor.');
    return this.speakDevice(text, 'ultron');
  }

  /** Tek merkezli konuşma: karakter belliyse kendi sesiyle, değilse jarvis. */
  async speakAs(kim: Konusan | string, text: string, i?: number, n?: number, ctx: TtsCtx = {}): Promise<void> {
    if (speakerIdentity(kim) === 'ultron') { this.konusan('ultron'); return this.speakUltron(text); }
    this.konusan('jarvis');
    return this.speak(text, undefined, i, n, ctx);
  }

  private gen = 0;

  stop() {
    this.gen++;
    this.audio.pause();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    this.speakingBrowser = false;
    const c = this.cancelCurrent;
    this.cancelCurrent = null;
    c?.();
  }
}

export const voice = new VoiceEngine();

/**
 * TEK MERKEZİ SES ÇÖZÜMLEYİCİ.
 * Konuşan kimliğini çözer: `war` / `ultron_war` / `ultron` → Ultron, aksi hâlde Jarvis.
 * Kimlik verilmezse açık moddan çıkarılır (göz ve savaş → Ultron, konsey → son konuşan, sohbet → Jarvis).
 */
export function speakerIdentity(speaker?: Konusan | string | null, mod?: SahneModu | null): 'jarvis' | 'ultron' {
  const s = String(speaker ?? '').toLowerCase();
  if (ULTRON_ADLARI.has(s)) return 'ultron';
  if (s === 'jarvis' || s === 'assistant' || s === 'asistan' || s === 'default') return 'jarvis';
  const m = mod ?? voice.aktifMod;
  if (m === 'savas' || m === 'goz') return 'ultron';
  if (m === 'konsey') return voice.konseyKonusan === 'ultron' ? 'ultron' : 'jarvis';
  return 'jarvis';
}

/**
 * Konuşanın sesini tek yerden çözer. Ultron her zaman Savaş Modu profilini
 * (Ayarlar seçimi → sunucunun Ultron sesi → cihazın Ultron profili) kullanır;
 * Jarvis her zaman Ayarlar'daki Jarvis sesini. Hiçbir zaman null dönmez.
 */
export function resolveVoiceForSpeaker(speaker?: Konusan | string | null, mod?: SahneModu | null): VoiceSel {
  if (speakerIdentity(speaker, mod) === 'ultron') {
    return voice.ultronSel ?? voice.ultronSunucuSesi ?? { model: BROWSER, voice: 'ultron', speed: 1.08 };
  }
  return voice.jarvisSel ?? { model: BROWSER, voice: '', speed: 1.08 };
}

let activeLanguage: Language = 'tr';

export function configureSpeechLanguage(language: Language) {
  activeLanguage = normalizeLanguage(language);
  voice.setLanguage(activeLanguage);
}

export function speechRecognitionLocale() { return languageInfo(activeLanguage).locale; }

// ---------------- Konuşma tanıma (bas-konuş) ----------------
export interface Recognizer { start(): void; stop(): void }

export interface RecognizerMeta {
  hasInterim: boolean;
  confidence: number;
  isFinalSegment: boolean;
}

export interface RecognizerHandlers {
  onInterim(t: string, meta?: RecognizerMeta): void;
  onFinal(t: string): void;
  onEnd(): void;
  onError(msg: string): void;
  /** true iken kısa nefes/düşünme duraksamalarında oturum kesilmez, parçalar birleştirilir */
  continuous?: boolean;
  /** continuous modda tarayıcı oturumu erken kapatırsa önceki metni koruyarak yeniden başlatır */
  autoRestart?: boolean;
}

export function speechRecognitionSupported() {
  return !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

export function createRecognizer(h: RecognizerHandlers): Recognizer | null {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!SR) return null;

  const continuous = h.continuous ?? false;
  const autoRestart = h.autoRestart ?? false;

  let rec: any = null;
  let finalText = '';
  let lastInterim = '';
  let stoppedByCaller = false;
  let ended = false;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;

  const joinParts = (a: string, b: string) => {
    const left = a.trim();
    const right = b.trim();
    if (!left) return right;
    if (!right) return left;
    return `${left} ${right}`;
  };

  const attachAndStart = () => {
    if (stoppedByCaller || ended) return;
    rec = new SR();
    rec.lang = speechRecognitionLocale();
    rec.interimResults = true;
    rec.continuous = continuous;

    rec.onresult = (e: any) => {
      if (stoppedByCaller || ended) return;
      let interim = '';
      let confidenceSum = 0;
      let confidenceCount = 0;
      let sawFinalSegment = false;

      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const alt = res[0];
        const t = String(alt?.transcript ?? '');
        const conf = typeof alt?.confidence === 'number' && alt.confidence > 0 ? alt.confidence : 0;
        if (conf > 0) {
          confidenceSum += conf;
          confidenceCount += 1;
        }
        if (res.isFinal) {
          finalText = joinParts(finalText, t);
          sawFinalSegment = true;
        } else {
          interim = joinParts(interim, t);
        }
      }

      lastInterim = interim;
      const combined = joinParts(finalText, interim);
      const avgConfidence = confidenceCount > 0 ? confidenceSum / confidenceCount : 0;
      h.onInterim(combined, {
        hasInterim: interim.length > 0,
        confidence: avgConfidence,
        isFinalSegment: sawFinalSegment,
      });
    };

    rec.onerror = (e: any) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      // continuous+autoRestart modunda geçici ağ/servis kesintisinde mevcut metni kaybetme
      if (!stoppedByCaller && continuous && autoRestart && (e.error === 'network' || e.error === 'audio-capture')) {
        return;
      }
      h.onError(e.error);
    };

    rec.onend = () => {
      if (ended) return;
      if (!stoppedByCaller && continuous && autoRestart) {
        // Tarayıcı kendi iç sessizlik zaman aşımından kapandıysa, finalText'i koruyup devam et
        if (lastInterim.trim()) {
          finalText = joinParts(finalText, lastInterim);
          lastInterim = '';
        }
        restartTimer = setTimeout(() => {
          restartTimer = null;
          if (!stoppedByCaller && !ended) {
            try {
              attachAndStart();
            } catch {
              ended = true;
              const t = joinParts(finalText, lastInterim);
              finalText = '';
              lastInterim = '';
              if (t) h.onFinal(t);
              h.onEnd();
            }
          }
        }, 60);
        return;
      }

      ended = true;
      const t = joinParts(finalText, lastInterim);
      finalText = '';
      lastInterim = '';
      if (t) h.onFinal(t);
      h.onEnd();
    };

    rec.start();
  };

  return {
    start: () => {
      stoppedByCaller = false;
      ended = false;
      attachAndStart();
    },
    stop: () => {
      stoppedByCaller = true;
      if (restartTimer) {
        clearTimeout(restartTimer);
        restartTimer = null;
      }
      try {
        rec?.stop();
      } catch {
        // Zaten durmuş olabilir
      }
    },
  };
}
