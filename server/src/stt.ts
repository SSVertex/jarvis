// Ses tanıma (STT) RouteLLM'den: tarayıcının Web Speech API'si iPhone'da güvenilir değil, yalnızca yedek.
// Ölçüm (5 Ekim 2026): /audio/transcriptions RouteLLM'de yok (404). Ses girdili sohbet modelleri arasında
// gemini-2.5-flash 2,7 sn'de birebir doğru yazdı; gemini-2.5-pro 9 sn; gpt-audio-1.5 metni bozdu.
import { aktifBaseUrl, aktifMock, aktifProvider, aktifSttModel, BASE_URL, MOCK, PROVIDER, STT_MODEL, beyinDinle, routellm, yetki, type ChatResponse } from './routellm.js';

export { STT_MODEL };
/** Sunucuda ses tanıma var mı (yoksa istemci tarayıcının ses tanımasını kullanır) */
export const sttVar = () => !aktifMock() && !!aktifProvider().stt && !!aktifSttModel();
// Sağlayıcının yeteneği biliniyorsa doğrudan o yol; Abacus'ta /audio/transcriptions yok, ilk denemede öğrenilir
let transcriptionsEndpoint: boolean | null = null;
/** Kabul edilen ses içeriği biçimi (0-4); -1 = henüz denenmedi */
let calisanBicim = -1;
beyinDinle(() => { calisanBicim = -1; });
beyinDinle(() => { transcriptionsEndpoint = aktifProvider().stt === 'transcriptions' ? true : aktifProvider().stt === 'chat-audio' ? false : null; });
// Do not spend a request timeout probing an endpoint the selected provider does
// not implement. Browser Web Speech is raced client-side as the low-latency
// path; these bounded calls are the accuracy/network fallback.
const TRANSCRIPT_TIMEOUT_MS = 3000;
const AUDIO_CHAT_TIMEOUT_MS = 3500;

/** MediaRecorder MIME türü → RouteLLM input_audio biçimi */
export function audioFormat(mime: string): string | null {
  const m = mime.toLowerCase();
  if (m.includes('webm')) return 'webm';
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'm4a';
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('wav')) return 'wav';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  return null;
}

/**
 * "Jarvis"in yanlış duyulmuş biçimleri (cümlenin başında, hitap olarak). Yalnızca gerçek bir Türkçe kelime olmayanlar:
 * "Ceviz" ya da "Charlie" gerçek kelime olabilir, onları sistem talimatı bağlamdan anlar.
 */
const JARVIS_STEMS =
  'chervis|cervis|cerviz|charvis|chavis|çarvis|çarviz|şarvis|carvis|carviz|jervis|jerviz|jarviz|jarvıs|jarus|jarvus|garvis|javis|jarves|jarbis|ciervis|carves|jarvis';
const YANLIS_HITAP = new RegExp(
  `\\b(?:${JARVIS_STEMS})(?:['’]?(?:e|a|i|ı|u|ü|ye|ya|yi|yı|yu|yü|de|da|te|ta|den|dan|ten|tan|in|ın|un|ün|nin|nın|nun|nün))?(?=[\\s,.!?]|$)`,
  'giu',
);
const YANLIS_HITAP_YALIN = new RegExp(`^(?:${JARVIS_STEMS})$`, 'iu');
export const hitapDuzelt = (text: string) =>
  text.replace(YANLIS_HITAP, match => {
    if (YANLIS_HITAP_YALIN.test(match)) return 'Jarvis';
    const m = new RegExp(
      `^(?:${JARVIS_STEMS})(['’]?(?:e|a|i|ı|u|ü|ye|ya|yi|yı|yu|yü|de|da|te|ta|den|dan|ten|tan|in|ın|un|ün|nin|nın|nun|nün))$`,
      'iu',
    ).exec(match);
    if (!m) return 'Jarvis';
    return `Jarvis'${m[1].replace(/^['’]/, '')}`;
  });

/** Ses tanımaya verilen bağlam: konuşmanın son mesajları (kısa) */
export function sttIstemi(baglam: string[]): string {
  const son = baglam.map(x => x.replace(/\s+/g, ' ').trim().slice(0, 220)).filter(Boolean).slice(-4);
  return 'Bu Türkçe konuşmayı kelimesi kelimesine yazıya dök. Sadece duyduğun metni yaz; tırnak, açıklama ya da başlık ekleme. Konuşma yoksa hiçbir şey yazma.\n' +
    'Konuşan kişi "Jarvis" adlı yapay zekâ asistanıyla konuşuyor; cümle çoğu zaman "Jarvis" diye başlar (Ceviz, Charlie, Cervis değil).' +
    (son.length
      ? '\nKonuşmanın son mesajları aşağıda. Bunu YALNIZCA belirsiz duyduğun kelimeyi doğru seçmek için kullan (ör. önceki konu bir kitapsa "ağır gelmesi", "yağmur gelmesi" değil). ' +
        'Duymadığın bir şeyi ekleme, bu mesajları tekrar yazma.\n' + son.map(x => `- ${x}`).join('\n')
      : '');
}

export async function transcribe(audio: Buffer, mime: string, baglam: string[] = [], signal?: AbortSignal): Promise<{ text: string; model: string; ms: number }> {
  if (!sttVar()) throw new Error('sunucuda ses tanıma yok');
  const t0 = Date.now();
  const format = audioFormat(mime);
  if (!format) throw new Error(`desteklenmeyen ses biçimi: ${mime}`);

  if (transcriptionsEndpoint !== false) {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(audio)], { type: mime }), `kayit.${format}`);
    form.append('model', aktifSttModel());
    form.append('language', 'tr');
    form.append('prompt', ['Jarvis', ...baglam.slice(-2)].join('. ').slice(0, 600));
    const timeout = AbortSignal.timeout(TRANSCRIPT_TIMEOUT_MS);
    const r = await fetch(`${aktifBaseUrl()}/audio/transcriptions`, {
      method: 'POST',
      headers: yetki(),
      body: form,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    }).catch(() => null);
    if (r?.ok) {
      transcriptionsEndpoint = true;
      const j: any = await r.json();
      return { text: hitapDuzelt(String(j.text ?? '').trim()), model: aktifSttModel(), ms: Date.now() - t0 };
    }
    if (aktifProvider().stt === 'transcriptions') throw new Error(`ses tanıma HTTP ${r?.status ?? 'bağlantı/zaman aşımı'}`);
    transcriptionsEndpoint = false;
  }

  // Sağlayıcı kapıları ses parçasını farklı biçimde bekliyor: bazıları OpenAI'nin
  // `input_audio` parçasını kabul eder, bazıları içerik dizisinde metnin önce gelmesini,
  // bazıları `audio_url` (data URL) biçimini ister. Yanlış biçimde kapı 400 döner:
  // "'messages.0' : for 'role:user' the following must be satisfied…".
  // Çalışan biçim hatırlanır; sonraki istekler doğrudan onunla başlar.
  const sekizli = audio.toString('base64');
  const dataUrl = `data:audio/${format};base64,${sekizli}`;
  const talimat = sttIstemi(baglam);
  const bicimler: any[][] = [
    [{ type: 'text', text: talimat }, { type: 'input_audio', input_audio: { data: sekizli, format } }],
    [{ type: 'input_audio', input_audio: { data: sekizli, format } }, { type: 'text', text: talimat }],
    [{ type: 'text', text: talimat }, { type: 'audio_url', audio_url: { url: dataUrl } }],
    [{ type: 'audio_url', audio_url: { url: dataUrl } }, { type: 'text', text: talimat }],
    [{ type: 'text', text: talimat }, { type: 'image_url', image_url: { url: dataUrl } }],
  ];
  const sirali = calisanBicim >= 0
    ? [calisanBicim, ...bicimler.map((_, i) => i).filter(i => i !== calisanBicim)]
    : bicimler.map((_, i) => i);
  let resp: ChatResponse | null = null;
  let sonHata = '';
  const basladi = Date.now();
  for (const i of sirali) {
    const kalan = AUDIO_CHAT_TIMEOUT_MS - (Date.now() - basladi);
    if (kalan < 400) break;
    const timeout = AbortSignal.timeout(Math.max(900, kalan));
    try {
      resp = await routellm<ChatResponse>('/chat/completions', {
        model: aktifSttModel(),
        messages: [{ role: 'user', content: bicimler[i] }],
      }, 'POST', signal ? AbortSignal.any([signal, timeout]) : timeout);
      calisanBicim = i;
      break;
    } catch (e) {
      const hata = e as { status?: number; message?: string };
      // Biçim reddi (400/415/422) ise bir sonraki biçim denenir; ağ/kota hatası ise durulur
      if (hata.status && ![400, 413, 415, 422].includes(hata.status)) throw e;
      sonHata = String(hata.message ?? e);
      console.warn(`[stt] biçim ${i} reddedildi: ${sonHata.slice(0, 90)}`);
    }
  }
  if (!resp) throw new Error(`ses tanıma biçimi kabul edilmedi: ${sonHata.slice(0, 120) || 'yanıt yok'}`);
  const raw = String(resp.choices?.[0]?.message?.content ?? '').trim();
  // Model bazen {"text": "..."} biçiminde dönüyor
  let text = (/^\{\s*"(?:text|transcript(?:ion)?)"\s*:\s*"([\s\S]*)"\s*\}$/.exec(raw)?.[1] ?? raw).replace(/^["“]|["”]$/g, '').trim();
  // Sessiz kayıtta model bazen kendi talimatını geri döndürüyor ("Türkçeyi kelimesi kelimesine yazıya dök"):
  // bu, kullanıcının sözü değil. Boş say (istemci "Sizi duyamadım" der).
  const f = text.toLocaleLowerCase('tr');
  if (/kelimesi kelimesine|yazıya dök|duyduğun metni|konuşma yok|ses yok|son mesajları|^\W*$/.test(f)) text = '';
  // Sessiz kayıtta bağlamdaki bir mesajı geri döndürdüyse o da kullanıcının sözü değil
  if (text && baglam.some(b => b.trim().toLocaleLowerCase('tr') === f)) text = '';
  return { text: hitapDuzelt(text), model: resp.model ?? aktifSttModel(), ms: Date.now() - t0 };
}
