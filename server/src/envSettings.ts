import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { envDegerleriYaz, envDegerleriOku, envDosyaYolu } from './envFile.js';
import { beyinEnvdenEsitle, beyinSifirla, beyinYukle, envAyari } from './routellm.js';
import { beyinCereziYaz } from './beyinCerezi.js';
import { reqKullanici } from './kullanici.js';

type FieldType = 'text' | 'number' | 'multiline' | 'boolean';
interface Field {
  key: string;
  type: FieldType;
  secret?: boolean;
  description?: string;
  trueValue?: string;
  falseValue?: string;
}
interface Group {
  id: string;
  label: string;
  fields: Field[];
}

const field = (key: string, type: FieldType = 'text', extra: Partial<Field> = {}): Field => ({
  key,
  type,
  secret: /(?:_KEY|TOKEN|SECRET|CREDENTIAL|PASSWORD|WEBHOOK)/i.test(key),
  ...extra,
});
const bool = (key: string, trueValue = 'true', falseValue = 'false') =>
  field(key, 'boolean', { trueValue, falseValue });
const number = (key: string) => field(key, 'number');
const multi = (key: string, extra: Partial<Field> = {}) => field(key, 'multiline', extra);

export const ENV_GROUPS: Group[] = [
  {
    id: 'brain',
    label: 'Beyin ve Modeller',
    fields: [
      field('AI_PROVIDER'), field('AI_API_KEY'), field('AI_BASE_URL'), field('ABACUS_API_KEY'),
      field('CHAT_MODEL'), field('STT_MODEL'), field('IMAGE_MODEL'), field('VISION_MODEL'),
      field('BEKCI_MODEL'), field('JARVIS_MODEL'), field('FRIDAY_MODEL'), field('JUDGE_MODEL'),
      field('ULTRON_MODEL'),
    ],
  },
  {
    id: 'voice',
    label: 'Ses ve ElevenLabs',
    fields: [
      field('TTS_MODEL'), field('TTS_VOICE'), number('TTS_RATE'), number('TTS_SPEED'),
      field('TTS_STYLE', 'multiline'), field('ELEVENLABS_VOICE'), field('ELEVENLABS_API_KEY'),
      field('ELEVENLABS_MODEL'), field('FRIDAY_VOICE_ID'), field('ULTRON_VOICE_ID'),
      number('VAD_SILENCE_MS'),
    ],
  },
  {
    id: 'user',
    label: 'Kullanıcı ve Erişim',
    fields: [
      field('USER_NAME'), multi('USER_ABOUT'), number('PORT'),
      bool('MOCK', '1', ''),
    ],
  },
  {
    id: 'desktop',
    label: 'Masaüstü uygulamaları',
    fields: [
      multi('WHATSAPP_CONTACTS', {
        secret: true,
        description: 'İsteğe bağlı JSON: kişi adı → telefon numarası. Yalnızca WhatsApp Masaüstü arama alanında kullanılır.',
      }),
    ],
  },
  {
    id: 'media',
    label: 'Medya ve Stok',
    fields: [
      field('PEXELS_API_KEY'), field('UNSPLASH_ACCESS_KEY'), field('YOUTUBE_API_KEY'),
      multi('YOUTUBE_CHANNELS'), field('YOUTUBE_OWN_CHANNEL'), multi('YOUTUBE_OWN_ALIASES'),
      field('YOUTUBE_OWN_NAME'), multi('YOUTUBE_FAVORITES'),
    ],
  },
  {
    id: 'home',
    label: 'Akıllı Ev',
    fields: [
      field('HOME_ASSISTANT_URL'), field('HOME_ASSISTANT_TOKEN'), multi('HA_ENTITIES'),
    ],
  },
  {
    id: 'bekci',
    label: 'Bekçi',
    fields: [
      bool('BEKCI_ENABLED'), bool('BEKCI_SMS_ENABLED'), bool('BEKCI_MAIL_ENABLED'),
      multi('IMAP_ACCOUNTS', { secret: true }), field('NTFY_URL'), field('NTFY_TOPIC'),
      field('GSB_API_KEY'), field('VT_API_KEY'), field('URLSCAN_API_KEY'),
    ],
  },
  {
    id: 'ultron',
    label: 'Ultron ve Konum/Veri',
    fields: [
      bool('MEETING_ENABLED'), number('MEETING_MAX_ROUNDS'), number('MEETING_MAX_TURNS'),
      number('MEETING_MAX_TOKENS'), field('ULTRON_ASPECT'), bool('SAVAS_MODU_ENABLED'),
      field('ULTRON_FINAL'), field('ULTRON_KILL_PHRASE'), bool('SAVAS_MODU_LIVE'),
      bool('ULTRON_EYE_ENABLED'), field('ULTRON_HOME_CITY'), field('OPENSKY_CLIENT_ID'),
      field('OPENSKY_CLIENT_SECRET'), field('NASA_FIRMS_MAP_KEY'), bool('URLHAUS_ENABLED'),
      field('URLHAUS_AUTH_KEY'), field('WEATHER_CITY'), number('WEATHER_LAT'), number('WEATHER_LON'),
    ],
  },
];

// Values from old releases remain in the user's .env file untouched, but are
// neither exposed in Settings nor accepted as live desktop-action credentials.
const LEGACY_DESKTOP_KEYS = new Set([
  'SPOTIFY_ACCESS_TOKEN', 'SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET',
  'DISCORD_BOT_TOKEN', 'DISCORD_WEBHOOK_URL',
  'DISCORD_CHANNEL_ID', 'DISCORD_CHANNEL_NAME', 'DISCORD_USER_ID',
  'DISCORD_USER_NAME', 'GOOGLE_API_KEY', 'GOOGLE_CSE_ID',
]);

// Bu anahtarlar beyni (yapay zekâ servisini) değiştirir: kaydedilince hemen uygulanır.
const BEYIN_ANAHTARLARI = new Set([
  'AI_PROVIDER', 'AI_API_KEY', 'AI_BASE_URL', 'ABACUS_API_KEY',
  'CHAT_MODEL', 'VISION_MODEL', 'STT_MODEL', 'TTS_MODEL',
]);

function publicGroups(values: Record<string, string>, extraKeys: string[]) {
  const known = new Set(ENV_GROUPS.flatMap(group => group.fields.map(item => item.key)));
  const groups = ENV_GROUPS.map(group => ({
    ...group,
    fields: group.fields.map(item => ({
      ...item,
      value: process.env[item.key] ?? values[item.key] ?? '',
    })),
  }));
  const unknown = extraKeys.filter(key => !known.has(key) && !LEGACY_DESKTOP_KEYS.has(key)).sort();
  if (unknown.length) {
    groups.push({
      id: 'other',
      label: 'Diğer .env Ayarları',
      fields: unknown.map(key => ({
        ...field(key),
        value: process.env[key] ?? values[key] ?? '',
      })),
    });
  }
  return groups;
}

export function envSettingsRouter(secenek?: { beyinDegisti?: () => void }) {
  const router = Router();
  router.get('/api/env-settings', (req, res) => {
    const file = envDosyaYolu();
    const values = envDegerleriOku(file);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      groups: publicGroups(values, Object.keys(values)),
      restartManaged: !!process.env.JARVIS_RESTART_FILE,
    });
  });

  router.post('/api/env-settings', (req, res) => {
    const body = req.body?.values;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Ayarlar okunamadı.' });
    }
    const file = envDosyaYolu();
    const known = new Set([
      ...ENV_GROUPS.flatMap(group => group.fields.map(item => item.key)),
      ...Object.keys(envDegerleriOku(file)).filter(key => !LEGACY_DESKTOP_KEYS.has(key)),
    ]);
    const updates: Record<string, string> = {};
    for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
      if (!known.has(key) || typeof value !== 'string' || value.length > 100_000) {
        return res.status(400).json({ error: `Geçersiz ayar: ${key}` });
      }
      updates[key] = value;
    }
    try {
      const onceki: Record<string, string | undefined> = { ...process.env };
      envDegerleriYaz(updates, file);
      // Yazma sessizce kaybolmasın: dosyadan geri okuyup doğrula.
      const yazilan = envDegerleriOku(file);
      const eksik = Object.keys(updates).filter(key => (yazilan[key] ?? '') !== updates[key]);
      if (eksik.length) throw new Error(`Ayarlar dosyaya yazılamadı: ${eksik.join(', ')}`);
      // Beyinle ilgili bir ayar değiştiyse beyin.json da aynı hale gelir: iki dosya çelişmez.
      const beyinDegisti = Object.keys(updates).some(key => BEYIN_ANAHTARLARI.has(key) && (updates[key] ?? '') !== (onceki[key] ?? ''));
      if (beyinDegisti) {
        const anahtarSilindi = ['AI_API_KEY', 'ABACUS_API_KEY'].some(key => key in updates && !(updates[key] ?? '').trim());
        if (!beyinEnvdenEsitle() && anahtarSilindi) beyinSifirla(); // anahtar silindi: kayıtlı ayar kalmasın
        else if (!anahtarSilindi) beyinYukle();
        // Vercel'de /tmp örnek başına: anahtarı çereze de yaz (null → çerezi sil).
        if (process.env.VERCEL) beyinCereziYaz(res, reqKullanici(req), envAyari());
        secenek?.beyinDegisti?.();
      }
      const marker = process.env.JARVIS_RESTART_FILE || path.join(path.dirname(file), 'restart.request');
      fs.mkdirSync(path.dirname(marker), { recursive: true });
      fs.writeFileSync(marker, new Date().toISOString(), 'utf8');
      res.json({
        ok: true,
        restartManaged: !!process.env.JARVIS_RESTART_FILE,
        kalici: process.env.VERCEL ? false : true,
        uyari: process.env.VERCEL
          ? 'Anahtarlar /tmp/jarvis-data/.env içine yazıldı. Vercel sunucu örneği değişirse bu dosya kaybolabilir; anahtarı Beyin ekranından yeniden kaydedin.'
          : undefined,
      });
    } catch (error) {
      console.error('[ayarlar] .env yazılamadı:', error);
      const neden = error instanceof Error ? error.message : String(error);
      res.status(500).json({ error: `.env dosyasına yazılamadı: ${neden}` });
    }
  });
  return router;
}
