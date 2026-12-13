// Ayarlar → Beyin: sağlayıcı seçimi, anahtar testi, kaydetme ve demo.
// Web modu: her kullanıcı kendi anahtarını kendi oturumuna kaydeder (SQLite, kullanici.ts).
// Anahtar hiçbir cevapta tam olarak dönmez (yalnızca son 4 hanesi gösterilir).
import { Router, type Request, type Response } from 'express';
import { SAGLAYICILAR, modelKimlikleri, modelSec, saglayici, type Rol, type Saglayici } from './providers.js';
import {
  aktifApiKey, aktifBaseUrl, aktifChatModel, aktifImageModel, aktifKaynak, aktifMock, aktifProvider, aktifSttModel, aktifTtsModel, aktifVisionModel, beyinBaglamiyla,
  API_KEY, BASE_URL, CHAT_MODEL, KAYNAK, MOCK, PROVIDER, STT_MODEL, TTS_MODEL, VISION_MODEL, IMAGE_MODEL,
  beyinDosyasi, beyinEnvYaz, beyinKaydet, beyinSifirla, yetki, type BeyinAyari,
} from './routellm.js';
import { aktifKullanici, ayarKaydet, ayarYukle, reqKullanici } from './kullanici.js';
import { beyinCereziSil, beyinCereziYaz } from './beyinCerezi.js';

const ROLLER: Rol[] = ['chat', 'vision', 'stt', 'tts'];

export const maskele = (k: string) => (k ? `••••${k.slice(-4)}` : '');

/** Kurulum ekranına giden sağlayıcı listesi (kalıplar ve başlık fonksiyonları dışarı çıkmaz) */
const herkeseAcik = (s: Saglayici) => ({
  id: s.id, ad: s.ad, aciklama: s.aciklama, ucretsiz: s.ucretsiz, baseUrl: s.baseUrl, anahtarAdresi: s.anahtarAdresi,
  stt: !!s.stt, tts: !!s.tts, adresGirilir: !!s.adresGirilir, varsayilan: s.varsayilan,
});

export function beyinDurumu() {
  const pr = aktifProvider();
  return {
    saglayicilar: SAGLAYICILAR.map(herkeseAcik),
    aktif: {
      saglayici: pr.id, ad: pr.ad, kaynak: aktifKaynak(), demo: aktifMock(),
      anahtar: maskele(aktifApiKey()), adres: pr.adresGirilir ? aktifBaseUrl() : '',
      modeller: { chat: aktifChatModel(), vision: aktifVisionModel(), stt: aktifSttModel(), tts: aktifTtsModel() },
      yetenek: { stt: !aktifMock() && !!aktifSttModel(), tts: !aktifMock() && !!pr.tts, gorselUretim: !aktifMock() && !!aktifImageModel() },
    },
    // Kurulum ekranı: kullanıcı henüz beyin kaydetmediyse (ve sunucuda varsayılan yoksa) gösterilir
    kurulumGerekli: aktifKaynak() === 'yok',
    // Vercel'de anahtarın örnekler arasında kalması SERVER_SECRET'e bağlı: kullanıcıya açıkça söyle.
    uyari: process.env.VERCEL && !process.env.SERVER_SECRET
      ? 'SERVER_SECRET ayarlanmadı: anahtar yalnızca bu sunucu örneğinde kalır. Vercel ortam değişkenlerine SERVER_SECRET ekleyin.'
      : undefined,
  };
}

/** Sağlayıcı hata kodu → kullanıcıya söylenecek cümle */
export function hataCumlesi(status: number | null, govde = '', model = ''): string {
  if (status === null) return 'Servise ulaşılamadı. İnternet bağlantısını ve (özel sağlayıcıda) adresi kontrol edin.';
  // Gemini geçersiz anahtarda 400 + "API key not valid" döndürüyor
  if (status === 401 || status === 403 || /api.?key|invalid.{0,20}(key|token)|unauthori[sz]ed|authentication/i.test(govde)) return 'Anahtar geçersiz ya da bu servise yetkisi yok. Anahtarı yeniden kopyalayın.';
  if (status === 429) return 'Kota doldu ya da çok sık istek gönderildi (ücretsiz katman sınırı). Biraz bekleyip tekrar deneyin.';
  if (status === 402) return 'Hesapta kredi yok. Sağlayıcının faturalandırma sayfasından kredi ekleyin ya da ücretsiz bir sağlayıcı seçin.';
  if (status === 404) return `Model bulunamadı${model ? `: ${model}` : ''}. Model listesinden başka birini seçin.`;
  return `Servis hata verdi (HTTP ${status})${govde ? `: ${govde.replace(/\s+/g, ' ').slice(0, 160)}` : ''}`;
}

export interface TestSonucu {
  ok: boolean;
  hata?: string;
  ms?: number;
  /** Sağlayıcının model listesi (alınabildiyse) */
  modeller: string[];
  /** Rol başına önerilen model */
  secilen: Partial<Record<Rol, string>>;
  cevap?: string;
}

/** Bağlantı testi: model listesi + tek cümlelik gerçek bir sohbet isteği (anahtarın gerçekten çalıştığını gösterir). */
export async function beyinTest(cfg: BeyinAyari, f: typeof fetch = fetch): Promise<TestSonucu> {
  const s = saglayici(cfg.saglayici);
  if (!s) return { ok: false, hata: 'Bilinmeyen sağlayıcı', modeller: [], secilen: {} };
  const adres = (cfg.adres?.trim() || s.baseUrl).replace(/\/+$/, '');
  if (!adres) return { ok: false, hata: 'Servis adresini girin (ör. https://api.deepseek.com/v1)', modeller: [], secilen: {} };
  if (!cfg.anahtar?.trim()) return { ok: false, hata: 'Anahtarı yapıştırın', modeller: [], secilen: {} };
  const h = { ...yetki(cfg.anahtar.trim(), s), 'Content-Type': 'application/json' };

  let liste: string[] = [];
  const lr = await f(`${adres}/models`, { headers: h, signal: AbortSignal.timeout(12_000) }).catch(() => null);
  if (lr?.ok) liste = modelKimlikleri(await lr.json().catch(() => ({})));
  else if (lr) {
    const govde = await lr.text().catch(() => '');
    if (/Anahtar geçersiz/.test(hataCumlesi(lr.status, govde))) return { ok: false, hata: hataCumlesi(lr.status, govde), modeller: [], secilen: {} };
  }

  const secilen: Partial<Record<Rol, string>> = {};
  for (const r of ROLLER) {
    const m = cfg.modeller?.[r] || (liste.length ? modelSec(s, r, liste) : s.varsayilan[r]);
    if (m) secilen[r] = m;
  }
  if (!s.stt) delete secilen.stt;
  if (s.tts !== 'speech') delete secilen.tts;
  if (!secilen.chat) return { ok: false, hata: 'Sohbet modelini seçin', modeller: liste, secilen };

  const t0 = Date.now();
  const cr = await f(`${adres}/chat/completions`, {
    method: 'POST', headers: h, signal: AbortSignal.timeout(25_000),
    body: JSON.stringify({ model: secilen.chat, messages: [{ role: 'user', content: 'Yalnızca "Hazırım efendim." yaz.' }] }),
  }).catch(() => null);
  if (!cr?.ok) return { ok: false, hata: hataCumlesi(cr?.status ?? null, cr ? await cr.text().catch(() => '') : '', secilen.chat), modeller: liste, secilen };
  const j = await cr.json().catch(() => null);
  const cevap = String(j?.choices?.[0]?.message?.content ?? '').trim().slice(0, 80);
  return { ok: true, ms: Date.now() - t0, modeller: liste.slice(0, 400), secilen, cevap };
}

/** İstekteki ayar: anahtar boşsa ve sağlayıcı aynıysa kayıtlı anahtar kullanılır (yeniden yapıştırmak gerekmez) */
function istektenAyar(b: any): BeyinAyari | null {
  const s = saglayici(b?.saglayici);
  if (!s) return null;
  const anahtar = String(b.anahtar ?? '').trim() || (s.id === aktifProvider().id ? aktifApiKey() : '');
  const modeller: Partial<Record<Rol, string>> = {};
  for (const r of ROLLER) if (typeof b.modeller?.[r] === 'string' && b.modeller[r].trim()) modeller[r] = b.modeller[r].trim().slice(0, 120);
  const adres = s.adresGirilir ? String(b.adres ?? '').trim().slice(0, 300) : undefined;
  if (adres && !/^https?:\/\//.test(adres)) return null;
  return { saglayici: s.id, anahtar, adres, modeller };
}

export function beyinRouter(o: { degisti: () => void }) {
  const r = Router();

  r.get('/api/beyin', (_req, res) => res.json(beyinDurumu()));

  r.post('/api/beyin/test', async (req, res) => {
    const cfg = istektenAyar(req.body);
    if (!cfg) return res.status(400).json({ ok: false, hata: 'Geçersiz sağlayıcı ya da adres' });
    res.json(await beyinTest(cfg));
  });

  r.post('/api/beyin', async (req, res) => {
    const cfg = istektenAyar(req.body);
    if (!cfg || !cfg.anahtar) return res.status(400).json({ error: 'Sağlayıcı ve anahtar gerekli' });
    if (!cfg.modeller?.chat && !saglayici(cfg.saglayici)?.varsayilan.chat) return res.status(400).json({ error: 'Sohbet modelini seçin' });
    // Kaydetmeden önce anahtarı gerçek bir istekle sına: geçersiz anahtar sessizce demoya düşmesin.
    const test = await beyinTest(cfg).catch(e => ({ ok: false, hata: String(e?.message || e), modeller: [], secilen: {} } as TestSonucu));
    if (!test.ok) {
      return res.status(400).json({ error: test.hata || 'Bağlantı kurulamadı' });
    }
    if (test.secilen.chat) cfg.modeller = { ...cfg.modeller, ...test.secilen, chat: cfg.modeller?.chat || test.secilen.chat };
    const id = reqKullanici(req);
    const a = ayarYukle(id);
    a.beyin = cfg;
    ayarKaydet(id, a);
    // Disk (ve Vercel'de çerez) gerçekten yazıldı mı? Sessiz hata yutulmaz.
    const dogrula = ayarYukle(id).beyin;
    if (!dogrula?.anahtar || dogrula.saglayici !== cfg.saglayici) {
      return res.status(500).json({ error: 'Anahtar kaydedilemedi: ayar dosyası okunamadı. Yeniden deneyin.' });
    }
    beyinCereziYaz(res, id, cfg);
    console.log(`[beyin] ${aktifProvider().ad} · ${cfg.modeller?.chat || 'varsayılan'} · kullanıcı ${id.slice(0, 8)}`);
    o.degisti();
    // Kayıt anındaki bağlam hâlâ eski beyni gösteriyor; durum yeni ayardan okunur
    const yeni = ayarYukle(id);
    res.json(beyinBaglamiyla(yeni.beyin, yeni.beyin ? 'dosya' : 'env', () => beyinDurumu()));
  });

  r.post('/api/beyin/demo', (req, res) => {
    const id = reqKullanici(req);
    const a = ayarYukle(id);
    a.beyin = null;
    ayarKaydet(id, a);
    beyinCereziSil(res);
    o.degisti();
    res.json(beyinDurumu());
  });

  // Kullanıcının kaydettiği beyini siler; sunucu varsayılanı (.env) geri gelir
  r.delete('/api/beyin', (req, res) => {
    const id = reqKullanici(req);
    const a = ayarYukle(id);
    a.beyin = null;
    ayarKaydet(id, a);
    beyinCereziSil(res);
    o.degisti();
    res.json(beyinDurumu());
  });

  return r;
}
