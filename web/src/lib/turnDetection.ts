// Adaptif VAD ve çok sinyalli söz sonu (end-of-turn) algılayıcısı.
// Konuşma sırasındaki nefes alma, düşünme ve kelimeler arası kısa duraksamaları
// cümle bitişinden ayırır; geçici sessizlikte ses tamponunu asla sıfırlamaz.

export interface VadConfig {
  /** Başlangıç gürültü tabanı (RMS) */
  initialNoiseFloor?: number;
  /** Minimum konuşma giriş eşiği (RMS) */
  minEnterThreshold?: number;
  /** Minimum konuşma çıkış eşiği (RMS, histerezis için daha düşük) */
  minExitThreshold?: number;
  /** Konuşma bittikten sonra sessizlik sayacının başlaması için gereken askı süresi (ms) */
  hangoverMs?: number;
  /** Duraksama sonrası yeniden konuşma sayılması için gereken kesintisiz süre (ms) - düşme/tıkırtı seslerini eler */
  onsetConfirmMs?: number;
}

export interface VadState {
  heard: boolean;
  isSpeaking: boolean;
  noiseFloor: number;
  enterThreshold: number;
  exitThreshold: number;
  lastRms: number;
  recentRmsAvg: number;
  peakRms: number;
  activeSpeechMs: number;
  silenceDurationMs: number;
  pauseCount: number;
}

export class AdaptiveVad {
  private noiseFloor: number;
  private readonly minEnter: number;
  private readonly minExit: number;
  private readonly hangoverMs: number;
  private readonly onsetConfirmMs: number;

  private heard = false;
  private inSpeech = false;
  private lastTickAt: number | null = null;
  private lastAboveExitAt: number | null = null;
  private silenceStartedAt: number | null = null;
  private onsetStartedAt: number | null = null;
  private activeSpeechMs = 0;
  private pauseCount = 0;
  private lastRms = 0;
  private recentRmsAvg = 0;
  private peakRms = 0;

  constructor(cfg: VadConfig = {}) {
    this.noiseFloor = cfg.initialNoiseFloor ?? 0.008;
    this.minEnter = cfg.minEnterThreshold ?? 0.012;
    this.minExit = cfg.minExitThreshold ?? 0.008;
    this.hangoverMs = cfg.hangoverMs ?? 240;
    this.onsetConfirmMs = cfg.onsetConfirmMs ?? 160;
  }

  private getThresholds() {
    const enterThreshold = Math.max(this.minEnter, this.noiseFloor * (this.heard ? 2.6 : 3.0));
    const exitThreshold = Math.max(this.minExit, this.noiseFloor * 1.85);
    return { enterThreshold, exitThreshold };
  }

  /**
   * Yeni bir ses karesi (RMS) işler.
   * Konuşma yeniden başladığında sessizlik sayacını sıfırlar ve önceki konuşma süresini korur.
   */
  update(rms: number, now: number): VadState {
    const dt = this.lastTickAt === null ? 0 : Math.max(0, Math.min(250, now - this.lastTickAt));
    this.lastTickAt = now;
    this.lastRms = rms;
    this.recentRmsAvg = this.recentRmsAvg === 0 ? rms : this.recentRmsAvg * 0.85 + rms * 0.15;
    if (rms > this.peakRms) this.peakRms = rms;

    const { enterThreshold, exitThreshold } = this.getThresholds();

    // Konuşma yokken ve kare eşik altındayken gürültü tabanını yavaşça güncelle
    if (!this.inSpeech && rms < enterThreshold) {
      const clamped = Math.min(rms, 0.025);
      const rate = clamped < this.noiseFloor ? 0.15 : 0.06;
      this.noiseFloor = this.noiseFloor * (1 - rate) + clamped * rate;
    }

    if (rms >= enterThreshold) {
      if (!this.inSpeech && this.heard && this.silenceStartedAt !== null) {
        // Duraksama sonrası ani düşme/tıkırtı sesini elemek için kesintisiz konuşma başlangıcı (onset) bekle
        if (this.onsetStartedAt === null) {
          this.onsetStartedAt = now;
        }
        if (now - this.onsetStartedAt >= this.onsetConfirmMs) {
          this.inSpeech = true;
          this.silenceStartedAt = null;
          this.onsetStartedAt = null;
          this.lastAboveExitAt = now;
          this.activeSpeechMs += dt;
        }
      } else {
        this.onsetStartedAt = null;
        this.heard = true;
        this.inSpeech = true;
        this.lastAboveExitAt = now;
        this.activeSpeechMs += dt;
      }
    } else if (this.inSpeech) {
      this.onsetStartedAt = null;
      if (rms >= exitThreshold) {
        // Histerezis bandı: alçak sesle devam eden heceleri kesme
        this.lastAboveExitAt = now;
        this.activeSpeechMs += dt;
      } else if (this.lastAboveExitAt !== null && now - this.lastAboveExitAt <= this.hangoverMs) {
        // Kısa hece/nefes düşüşü: askı (hangover) süresi boyunca konuşuyor say
        this.activeSpeechMs += dt;
      } else {
        // Gerçek duraksama başladı
        this.inSpeech = false;
        this.silenceStartedAt = this.lastAboveExitAt ?? now;
        this.pauseCount += 1;
      }
    } else {
      // Kısa anlık darbe söndüyse onset adayını sıfırla (sessizlik sayacı bozulmaz)
      this.onsetStartedAt = null;
    }

    const silenceDurationMs =
      this.heard && !this.inSpeech && this.silenceStartedAt !== null
        ? Math.max(0, now - this.silenceStartedAt)
        : 0;

    return {
      heard: this.heard,
      isSpeaking: this.inSpeech,
      noiseFloor: this.noiseFloor,
      enterThreshold,
      exitThreshold,
      lastRms: this.lastRms,
      recentRmsAvg: this.recentRmsAvg,
      peakRms: this.peakRms,
      activeSpeechMs: this.activeSpeechMs,
      silenceDurationMs,
      pauseCount: this.pauseCount,
    };
  }

  snapshot(now: number): VadState {
    const { enterThreshold, exitThreshold } = this.getThresholds();
    const silenceDurationMs =
      this.heard && !this.inSpeech && this.silenceStartedAt !== null
        ? Math.max(0, now - this.silenceStartedAt)
        : 0;
    return {
      heard: this.heard,
      isSpeaking: this.inSpeech,
      noiseFloor: this.noiseFloor,
      enterThreshold,
      exitThreshold,
      lastRms: this.lastRms,
      recentRmsAvg: this.recentRmsAvg,
      peakRms: this.peakRms,
      activeSpeechMs: this.activeSpeechMs,
      silenceDurationMs,
      pauseCount: this.pauseCount,
    };
  }
}

export interface TranscriptCompleteness {
  isLikelyIncomplete: boolean;
  isCompleteSentence: boolean;
  isWakeOrFillerOnly: boolean;
  reason: string;
  /** Söz sonu sessizlik eşiğine eklenecek/çıkarılacak süre (ms) */
  modifierMs: number;
}

const TRAILING_CONNECTORS = new Set([
  // Türkçe bağlaçlar, edatlar, belirteçler ve yarım bırakan sözcükler
  've', 'veya', 'ya', 'yada', 'ama', 'fakat', 'lakin', 'ancak', 'çünkü', 'cunku',
  'yani', 'mesela', 'örneğin', 'ornegin', 'sonra', 'ardından', 'ardindan', 'önce', 'once',
  'için', 'icin', 'ile', 'gibi', 'kadar', 'eğer', 'eger', 'şayet', 'sayet', 'madem',
  'ki', 'de', 'da', 'hem', 'ne', 'ise', 'olarak', 'hakkında', 'hakkinda', 'üzerine', 'uzerine',
  'bir', 'bu', 'şu', 'su', 'o', 'hangi', 'nasıl', 'nasil', 'neden', 'niçin', 'nicin',
  'kaç', 'kac', 'kim', 'acaba', 'şey', 'sey', 'hani', 'işte', 'iste', 'biraz', 'daha',
  'çok', 'cok', 'en', 'pek', 'sanki', 'hatta', 'üstelik', 'ustelik', 'ayrıca', 'ayrica',
  'dolayı', 'dolayi', 'göre', 'gore', 'rağmen', 'ragmen', 'karşın', 'karsin',
  // İngilizce bağlaçlar / edatlar
  'and', 'or', 'but', 'because', 'so', 'if', 'then', 'that', 'which', 'who',
  'to', 'for', 'with', 'from', 'in', 'on', 'at', 'by', 'about', 'into', 'like',
  'the', 'a', 'an', 'this', 'that', 'these', 'those', 'my', 'your',
]);

const FILLER_WORDS = new Set([
  'ee', 'eee', 'eeee', 'ıı', 'ııı', 'ıııı', 'aa', 'aaa', 'mm', 'mmm', 'hm', 'hmm',
  'şey', 'sey', 'yani', 'işte', 'iste', 'um', 'uh', 'umm', 'uhh', 'er', 'erm',
]);

const WAKE_ONLY_PATTERN = /^(?:hey\s+)?(?:jarvis|cervis|çarvis|jervis)(?:\s+(?:şey|sey|ee+|ıı+|mm+|bir\s+saniye|bekle))?$/i;

const COMPLETE_ENDING_PATTERN =
  /(?:[.?!…]|\b(?:mi|mı|mu|mü|misin|mısın|musun|müsün|midir|mıdır|mudur|müdür|acaba|lütfen|lutfen|musunuz|misiniz|mısınız|müsünüz|yap|aç|ac|kapat|başlat|baslat|durdur|söyle|soyle|anlat|bul|göster|goster|oku|yaz|ekle|sil|kaldır|kaldir|ver|al|git|gel|bak|bekle|kontrol\s+et|özetle|ozetle))$/i;

const JARVIS_PHONETIC_STEMS =
  'chervis|cervis|cerviz|charvis|chavis|çarvis|çarviz|şarvis|carvis|carviz|jervis|jerviz|jarviz|jarvıs|jarus|jarvus|garvis|javis|jarves|jarbis|ciervis|carves|jarvis';

const JARVIS_SUFFIX_RE = new RegExp(
  `\\b(?:${JARVIS_PHONETIC_STEMS})(?:['’]?(?:e|a|i|ı|u|ü|ye|ya|yi|yı|yu|yü|de|da|te|ta|den|dan|ten|tan|in|ın|un|ün|nin|nın|nun|nün))?(?=[\\s,.!?]|$)`,
  'giu',
);

const JARVIS_BARE_RE = new RegExp(`^(?:${JARVIS_PHONETIC_STEMS})$`, 'iu');

/**
 * Web Speech / STT tarafından "chervis", "chervise", "cervis", "charvis" vb.
 * yanlış yazılan Jarvis hitaplarını Türkçe ekini koruyarak "Jarvis" olarak düzeltir.
 */
export function normalizeJarvisTranscript(text: string): string {
  if (!text) return text;
  return text.replace(JARVIS_SUFFIX_RE, match => {
    if (JARVIS_BARE_RE.test(match)) return 'Jarvis';
    const suffixMatch = new RegExp(
      `^(?:${JARVIS_PHONETIC_STEMS})(['’]?(?:e|a|i|ı|u|ü|ye|ya|yi|yı|yu|yü|de|da|te|ta|den|dan|ten|tan|in|ın|un|ün|nin|nın|nun|nün))$`,
      'iu',
    ).exec(match);
    if (!suffixMatch) return 'Jarvis';
    const rawSuffix = suffixMatch[1].replace(/^['’]/, '');
    return `Jarvis'${rawSuffix}`;
  });
}

/**
 * Kısmi veya nihai transkripsiyonun dilbilgisel olarak tamamlanıp tamamlanmadığını analiz eder.
 */
export function analyzeTranscriptCompleteness(rawText: string): TranscriptCompleteness {
  const trimmed = normalizeJarvisTranscript(rawText).trim();
  if (!trimmed) {
    return {
      isLikelyIncomplete: true,
      isCompleteSentence: false,
      isWakeOrFillerOnly: true,
      reason: 'empty',
      modifierMs: 1000,
    };
  }

  // Noktalama işaretleri: virgül, iki nokta, tire veya üç nokta yarım cümle işaretidir
  if (/[,;:\-–—]$|\.{2,}$/.test(trimmed)) {
    return {
      isLikelyIncomplete: true,
      isCompleteSentence: false,
      isWakeOrFillerOnly: false,
      reason: 'trailing_punctuation',
      modifierMs: 1200,
    };
  }

  const normalized = trimmed
    .toLocaleLowerCase('tr')
    .replace(/[.?!…]+$/g, '')
    .trim();

  if (!normalized) {
    return {
      isLikelyIncomplete: true,
      isCompleteSentence: false,
      isWakeOrFillerOnly: true,
      reason: 'punctuation_only',
      modifierMs: 1000,
    };
  }

  const words = normalized.split(/\s+/).filter(Boolean);
  const lastWord = words[words.length - 1] ?? '';

  // Sadece dolgu sesi / duraksama kelimeleri
  if (words.every(w => FILLER_WORDS.has(w))) {
    return {
      isLikelyIncomplete: true,
      isCompleteSentence: false,
      isWakeOrFillerOnly: true,
      reason: 'filler_only',
      modifierMs: 1500,
    };
  }

  // Sadece "Jarvis" hitabı (henüz komut/soru söylenmemiş)
  if (WAKE_ONLY_PATTERN.test(normalized)) {
    return {
      isLikelyIncomplete: true,
      isCompleteSentence: false,
      isWakeOrFillerOnly: true,
      reason: 'wake_only',
      modifierMs: 1500,
    };
  }

  // Son kelime dolgu veya bağlaç/edat ise cümle henüz devam ediyor
  if (FILLER_WORDS.has(lastWord) || TRAILING_CONNECTORS.has(lastWord)) {
    return {
      isLikelyIncomplete: true,
      isCompleteSentence: false,
      isWakeOrFillerOnly: false,
      reason: `trailing_word:${lastWord}`,
      modifierMs: 1350,
    };
  }

  // Açık soru işareti / ünlem / nokta veya tamamlanmış yüklem/emir kalıbı
  if (/[.?!]$/.test(trimmed) || (words.length >= 2 && COMPLETE_ENDING_PATTERN.test(normalized))) {
    return {
      isLikelyIncomplete: false,
      isCompleteSentence: true,
      isWakeOrFillerOnly: false,
      reason: 'complete_ending',
      modifierMs: -250,
    };
  }

  // Tek kelimelik belirsiz parça (ör. "yarın", "bugün", "hava")
  if (words.length === 1) {
    return {
      isLikelyIncomplete: true,
      isCompleteSentence: false,
      isWakeOrFillerOnly: false,
      reason: 'single_word',
      modifierMs: 750,
    };
  }

  return {
    isLikelyIncomplete: false,
    isCompleteSentence: false,
    isWakeOrFillerOnly: false,
    reason: 'neutral',
    modifierMs: 0,
  };
}

export interface TranscriptSignal {
  /** Onaylanmış + ara metin birleşimi */
  text: string;
  /** Halen geçici (interim) parça var mı */
  hasInterim: boolean;
  /** Tanıma güven skoru (0..1; bilinmiyorsa 0) */
  confidence: number;
  /** Son transkripsiyon güncelleme zamanı (ms) */
  lastResultAt: number;
}

export interface TurnDecision {
  shouldEndTurn: boolean;
  reason: 'none' | 'adaptive_silence' | 'post_transcript_timeout' | 'no_speech' | 'max_duration';
  effectiveSilenceMs: number;
  silenceDurationMs: number;
  completeness: TranscriptCompleteness;
  /** Cümle yarım / sadece dolgu ise komuta dönüştürülmemeli */
  isIncompleteFragment: boolean;
}

export interface TurnDetectorConfig {
  /** Başlangıç söz sonu sessizlik eşiği (varsayılan ~2000 ms) */
  baseSilenceMs?: number;
  /** Minimum adaptif eşik (ms) */
  minSilenceMs?: number;
  /** Maksimum adaptif eşik (ms) */
  maxSilenceMs?: number;
  /** Hiç konuşma duyulmazsa bekleme süresi (ms) */
  noSpeechMs?: number;
  /** Tek oturum için azami kayıt süresi (ms) */
  maxTurnMs?: number;
  /** Yazıya döküldükten sonra yeni konuşma gelmezse (konuşma dışı sesleri yok sayarak) gönderme süresi (ms) */
  postTranscriptTimeoutMs?: number;
}

export class TurnDetector {
  private readonly baseSilenceMs: number;
  private readonly minSilenceMs: number;
  private readonly maxSilenceMs: number;
  private readonly noSpeechMs: number;
  private readonly maxTurnMs: number;
  private readonly postTranscriptTimeoutMs: number;
  private readonly startedAt: number;
  private lastTextSnapshot = '';
  private lastTextChangedAt: number | null = null;

  constructor(startedAt: number, cfg: TurnDetectorConfig = {}) {
    this.startedAt = startedAt;
    this.baseSilenceMs = cfg.baseSilenceMs ?? 2000;
    this.minSilenceMs = cfg.minSilenceMs ?? 1500;
    this.maxSilenceMs = cfg.maxSilenceMs ?? 4200;
    this.noSpeechMs = cfg.noSpeechMs ?? 5500;
    this.maxTurnMs = cfg.maxTurnMs ?? 45000;
    this.postTranscriptTimeoutMs = cfg.postTranscriptTimeoutMs ?? 5000;
  }

  evaluate(now: number, vad: VadState, transcript?: TranscriptSignal): TurnDecision {
    const text = normalizeJarvisTranscript(transcript?.text ?? '').trim();
    if (text && text !== this.lastTextSnapshot) {
      this.lastTextSnapshot = text;
      this.lastTextChangedAt = transcript?.lastResultAt && transcript.lastResultAt > 0 ? transcript.lastResultAt : now;
    }
    const completeness = analyzeTranscriptCompleteness(text);
    const hasSpeechOrText = vad.heard || text.length > 0;

    // 1. Konuşma hızı uyarlaması
    let speedModifier = 0;
    if (text && vad.activeSpeechMs >= 800) {
      const words = text.split(/\s+/).filter(Boolean).length;
      const wps = words / (vad.activeSpeechMs / 1000);
      if (wps < 1.8) speedModifier = 450; // Yavaş/düşünerek konuşma → daha fazla nefes payı
      else if (wps > 3.2) speedModifier = -200; // Akıcı/hızlı konuşma
    }

    // 2. Ses şiddeti uyarlaması (kısık ses veya gürültüye yakın konuşma)
    let volumeModifier = 0;
    if (vad.heard && vad.recentRmsAvg > 0 && vad.recentRmsAvg < vad.noiseFloor * 3.5) {
      volumeModifier = 350;
    }

    // 3. Transkripsiyon durumu ve güven skoru uyarlaması
    let transcriptModifier = 0;
    const recentInterim =
      !!transcript?.hasInterim &&
      transcript.lastResultAt > 0 &&
      now - transcript.lastResultAt < 1200;

    if (recentInterim) {
      transcriptModifier += 750;
    }
    if (transcript && transcript.confidence > 0) {
      if (transcript.confidence < 0.65) transcriptModifier += 500;
      else if (transcript.confidence >= 0.85 && !transcript.hasInterim && completeness.isCompleteSentence) {
        transcriptModifier -= 150;
      }
    }

    const rawThreshold =
      this.baseSilenceMs +
      completeness.modifierMs +
      speedModifier +
      volumeModifier +
      transcriptModifier;

    const effectiveSilenceMs = Math.max(
      this.minSilenceMs,
      Math.min(this.maxSilenceMs, Math.round(rawThreshold)),
    );

    const elapsed = Math.max(0, now - this.startedAt);
    const isIncompleteFragment =
      text.length > 0 && (completeness.isWakeOrFillerOnly || completeness.isLikelyIncomplete);

    if (!hasSpeechOrText && elapsed >= this.noSpeechMs) {
      return {
        shouldEndTurn: true,
        reason: 'no_speech',
        effectiveSilenceMs,
        silenceDurationMs: vad.silenceDurationMs,
        completeness,
        isIncompleteFragment: true,
      };
    }

    if (elapsed >= this.maxTurnMs) {
      return {
        shouldEndTurn: true,
        reason: 'max_duration',
        effectiveSilenceMs,
        silenceDurationMs: vad.silenceDurationMs,
        completeness,
        isIncompleteFragment,
      };
    }

    // Konuşma tamamen yazıya döküldükten sonra 5 saniye içinde yeni bir konuşma girdisi gelmezse,
    // arada düşme/tıkırtı gibi konuşma dışı sesler gelse bile onları yok sayıp Jarvis'e gönder.
    if (
      text.length > 0 &&
      !recentInterim &&
      this.lastTextChangedAt !== null &&
      now - this.lastTextChangedAt >= this.postTranscriptTimeoutMs
    ) {
      return {
        shouldEndTurn: true,
        reason: 'post_transcript_timeout',
        effectiveSilenceMs,
        silenceDurationMs: vad.silenceDurationMs,
        completeness,
        isIncompleteFragment,
      };
    }

    // Söz sonu: konuşma aktif olmamalı, taze bir interim güncellemesi akıyor olmamalı
    // ve sessizlik süresi adaptif eşiği aşmalı.
    const canFinish =
      hasSpeechOrText &&
      !vad.isSpeaking &&
      !recentInterim &&
      vad.silenceDurationMs >= effectiveSilenceMs;

    return {
      shouldEndTurn: canFinish,
      reason: canFinish ? 'adaptive_silence' : 'none',
      effectiveSilenceMs,
      silenceDurationMs: vad.silenceDurationMs,
      completeness,
      isIncompleteFragment,
    };
  }
}
