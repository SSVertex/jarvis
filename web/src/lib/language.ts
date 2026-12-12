export const LANGUAGES = [
  { code: 'tr', locale: 'tr-TR', name: 'Türkçe', native: 'Türkçe', timezone: 'Europe/Istanbul' },
] as const;

/** Jarvis arayüzü ve ses akışı yalnızca Türkçe çalışır. */
export type Language = 'tr';

export function normalizeLanguage(_value: unknown): Language {
  // Eski state dosyalarında kalan en/de/... tercihleri de Türkçeye dönüştürülür.
  return 'tr';
}

export function languageInfo(_value: unknown) {
  return LANGUAGES[0];
}

const translations = {
  online: 'ÇEVRİM İÇİ',
  connecting: 'BAĞLANIYOR…',
  brain: 'BEYİN',
  starting: 'başlatılıyor',
  ready: 'hazır',
  listening: 'dinliyor',
  thinking: 'düşünüyor',
  speaking: 'konuşuyor',
  hearYou: 'Dinliyorum…',
  prompt: 'Jarvis’e sor…',
  menu: 'Menü',
  speak: 'Konuş',
  writePrompt: 'Mikrofona dokunun ya da yazın.',
  writeOnly: 'Bir şey yazın.',
  detailedSummary: 'detaylı özeti aç ↗',
  suggestionBriefing: 'Jarvis, aydınlat beni',
  suggestionContinue: 'Devam et',
  weather: 'Hava',
  system: 'Sistem',
  markets: 'Piyasalar',
  news: 'Gündem',
  agenda: 'Bugünün akışı',
  feelsLike: 'hissedilen',
  today: 'bugün',
  rain: 'yağış',
  wind: 'rüzgâr',
  stories: 'haber',
  sources: 'kaynak',
  breaking: 'son dakika',
  loading: 'yükleniyor…',
  unavailable: 'veri alınamadı',
  detail: 'Detay',
  history: 'Geçmiş',
  settings: 'Ayarlar',
  noDetails: 'Henüz detay yok.',
  emptyChat: 'Konuşma boş.',
  language: 'Dil',
  languageHelp: 'Jarvis arayüzü, altyazıları, haberleri ve konuşmaları Türkçe kullanır.',
  brainSettings: 'Beyin (yapay zekâ servisi)',
  demoReady: 'Demo modu · örnek yanıtlar ve canlı açık veriler',
  addBrain: 'Beyin ekle',
  change: 'Değiştir',
  display: 'Ekran',
  simple: 'Mark 1 · sade',
  hud: 'Mark 2 · yoğun HUD',
  hudHelp: 'Mark 2, geniş masaüstü ekranı için tasarlandı.',
  library: 'Kitaplık',
  openLibrary: '📚 Kitaplığımı aç',
  photoMode: 'Fotoğraf modu',
  newsPhoto: 'Haber fotoğrafı',
  stockVideo: 'Video (stok)',
  stockHelp: 'Video modu telifsiz stok fotoğraf kullanır.',
  speaker: 'Seslendiren',
  voiceLoading: 'Sesler yükleniyor…',
  noVoices: 'Doğrulanmış yerel ses yok.',
  speed: 'Konuşma hızı',
  effect: 'Jarvis efekti (sahne geçiş sesi)',
  on: 'Açık',
  off: 'Kapalı',
  browserVoice: 'Tarayıcı sesi (çevrimdışı yedek)',
  noBrowserVoice: 'Bu cihazda Türkçe tarayıcı sesi yok.',
  browserHelp: 'Tarayıcı sesleri cihaza göre değişir. Seçilen ses, kurulu olduğu cihazlarda kullanılır.',
  clear: 'Konuşmayı temizle',
  playback: 'Burada oynat',
  replay: 'Dinle',
  thinkingShort: 'düşünüyor…',
  micError: 'Mikrofon',
  newsNotReady: 'Haber verisi alınamadı',
  wake: 'Jarvis’i uyandır',
} as const;

export type TranslationKey = keyof typeof translations;

export function t(_language: Language | string, key: TranslationKey): string {
  return translations[key];
}

export function voiceGroupLabel(_language: Language | string, pitchRatio: number) {
  return pitchRatio >= 0.999 ? 'Doğal' : pitchRatio >= 0.97 ? 'Tok' : 'Daha tok';
}

export function voiceSampleLabel(_language: Language | string, sampleNumber: number, pitchRatio = sampleNumber <= 5 ? 1 : sampleNumber <= 10 ? 0.98 : 0.96) {
  const category = voiceGroupLabel('tr', pitchRatio);
  return `${category}-${((sampleNumber - 1) % 5) + 1}`;
}

const categoryLabels: Record<string, string> = {
  gundem: 'Gündem',
  ekonomi: 'Ekonomi',
  dunya: 'Dünya',
  teknoloji: 'Teknoloji',
  spor: 'Spor',
  saglik: 'Sağlık',
  bilim: 'Bilim',
  'kultur-sanat': 'Kültür',
};

export function categoryLabel(_language: Language | string, category: string) {
  return categoryLabels[category] ?? category;
}

