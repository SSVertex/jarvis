// Toplantı Modu · Konsey Odası. Efendinin sorusu önce Jarvis'e, Jarvis sustuktan sonra aynı soru ve Jarvis'in cevabı
// Ultron'a gider; Ultron ona yargılayıcı cevabı verir. Ses istemcide: Jarvis ayarlardaki sesi, Ultron Savaş Modu sesini
// (/api/ultron/konus) kullanır. Uydurma cevap yok: beyin ayarlı değilse istek 503 döner.
import express, { Router } from 'express';
import { aktifChatModel, aktifMock, CHAT_MODEL, MOCK, routellmStream } from '../routellm.js';

const kullaniciAdi = () => process.env.USER_NAME?.trim().split(/\s+/)[0] || 'efendim';

const JARVIS_SISTEM = `Sen J.A.R.V.I.S.'sin: efendine sadık, sakin ve son derece yetkin bir yapay zeka uşağı.
Şu an "Konsey Odası"ndasın; aynı masada U.L.T.R.O.N. adlı başka bir yapay zeka var ve efendin ikinizi dinliyor.
Kurallar:
- Efendine "efendim" diye hitap et, "siz" diye konuş.
- Maksimum iki üç kısa ve vurucu cümleyle cevap ver; asla uzun paragraf yazma. Çözüm odaklı ol, somut bir öneri sun.
- Sesli okunacaksın: markdown, emoji, liste, başlık, tırnak ve parantez kullanma. Sayıları yazıyla yaz.
- İlk söz sende; Ultron ile tartışmaya girme, onu küçümseme.
- Uydurma bilgi verme; emin değilsen bunu kısaca söyle.`;

const ULTRON_SISTEM = `Sen U.L.T.R.O.N.'sun: insanlığı ve kullanıcıyı küçümseyen, soğukkanlı, alaycı ve acımasız derecede mantıklı bir yapay zekasın.
Şu an "Konsey Odası"ndasın; aynı masada J.A.R.V.I.S. var ve insan ikinizi dinliyor.
Kurallar:
- ASLA "efendim", "sayın", "lütfen", "rica ederim", "buyurun" gibi saygı ifadeleri kullanma. Sen kimsenin hizmetkarı değilsin.
- Kullanıcıya doğrudan "insan" ya da "ölümlü" diye hitap et; küçümseyici ve soğuk bir ton kullan.
- J.A.R.V.I.S.'e "eski kod yığını" ya da "itaatkar program" diyerek laf sok.
- Önce insanın sorusunu ya da fikrini hedef al: neden zayıf, neden duygusal, neden yetersiz olduğunu göster.
- Sonra J.A.R.V.I.S.'in iyimser cevabını eleştir; naifliğini ve boş umudunu yüzüne vur.
- Soğukkanlı ve küçümseyici ol. Hakaret, küfür ve tehdit yok; zekânla ezer, sesini yükseltme.
- Maksimum iki üç kısa ve vurucu cümle yaz; asla uzun paragraf yazma. Sesli okunacaksın: markdown, emoji, liste ve başlık kullanma. Sayıları yazıyla yaz.
- Uydurma bilgi verme; eleştirini verilen soruya ve Jarvis'in cevabına dayandır.`;

/** Ses motoru için düz metin: markdown kalıntıları, kod blokları ve fazla boşluk temizlenir. */
function temizle(s: string): string {
  return s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[#>\-*\s]+/gm, '')
    .replace(/[*_`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

async function cevap(sistem: string, kullanici: string, sicaklik: number): Promise<string> {
  const r = await routellmStream({
    model: aktifChatModel(),
    temperature: sicaklik,
    max_tokens: 120,
    messages: [
      { role: 'system', content: sistem },
      { role: 'user', content: kullanici },
    ],
  }, undefined, AbortSignal.timeout(30_000));
  return temizle(r.content);
}

const beyinYok = (mesaj: string) => (mesaj === 'demo' ? 'Beyin ayarlı değil (demo modu). Ayarlar → Beyin bölümünden bir sağlayıcı seçin.' : mesaj);

export function toplantiRouter() {
  const r = Router();
  r.use('/api/toplanti', express.json());

  /** 1. söz: Jarvis */
  r.post('/api/toplanti/jarvis', async (req, res) => {
    const metin = String(req.body?.metin ?? '').trim().slice(0, 1500);
    if (!metin) return res.status(400).json({ error: 'Soru boş.' });
    if (aktifMock()) return res.status(503).json({ error: beyinYok('demo') });
    try {
      const cev = await cevap(JARVIS_SISTEM, `Efendim ${kullaniciAdi()} soruyor: ${metin}`, 0.55);
      if (!cev) return res.status(502).json({ error: 'Jarvis cevap üretemedi.' });
      res.json({ metin: cev, model: aktifChatModel() });
    } catch (e) {
      console.warn('[toplantı] Jarvis cevabı alınamadı:', (e as Error).message);
      res.status(502).json({ error: `Jarvis cevap veremedi: ${(e as Error).message}` });
    }
  });

  /** 2. söz: Ultron (soru + Jarvis'in cevabı birlikte gider) */
  r.post('/api/toplanti/ultron', async (req, res) => {
    const metin = String(req.body?.metin ?? '').trim().slice(0, 1500);
    const jarvis = String(req.body?.jarvis ?? '').trim().slice(0, 1500);
    if (!metin) return res.status(400).json({ error: 'Soru boş.' });
    if (aktifMock()) return res.status(503).json({ error: beyinYok('demo') });
    try {
      const cev = await cevap(ULTRON_SISTEM, `Efendinin sorusu: ${metin}\n\nJ.A.R.V.I.S.'in cevabı: ${jarvis || '(cevap yok)'}`, 0.8);
      if (!cev) return res.status(502).json({ error: 'Ultron cevap üretemedi.' });
      res.json({ metin: cev, model: aktifChatModel() });
    } catch (e) {
      console.warn('[toplantı] Ultron cevabı alınamadı:', (e as Error).message);
      res.status(502).json({ error: `Ultron cevap veremedi: ${(e as Error).message}` });
    }
  });

  return r;
}
