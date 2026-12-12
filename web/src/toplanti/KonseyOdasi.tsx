// Toplantı Modu · Konsey Odası. Solda J.A.R.V.I.S., sağda U.L.T.R.O.N.; soruyu ikisi sırayla cevaplar.
// Konuşan tarafın enerji halkası parlar. Jarvis ayarlardaki sesiyle, Ultron Savaş Modu sesiyle konuşur.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createRecognizer, speechRecognitionSupported, voice } from '../lib/speech';
import { recorderSupported, startRecording, type Recording } from '../lib/recorder';
import { stt } from '../lib/api';
import type { VoiceSel } from '../lib/types';
import { jarvisCevap, ultronCevap, ultronKonus } from './api';
import Cekirdek from './Cekirdek';
import './toplanti.css';

type Asama = 'bos' | 'dinliyor' | 'dusunuyor' | 'jarvis' | 'ultron';

export default function KonseyOdasi({ onKapat, voiceSel }: { onKapat(): void; voiceSel: VoiceSel | null }) {
  const [asama, setAsama] = useState<Asama>('bos');
  const [soru, setSoru] = useState('');
  const [yazilan, setYazilan] = useState('');
  const [duyulan, setDuyulan] = useState('');
  const [jarvis, setJarvis] = useState('');
  const [ultron, setUltron] = useState('');
  const [hata, setHata] = useState('');
  const canli = useRef(true);
  const recRef = useRef<{ stop(): void } | Recording | null>(null);
  const sesRef = useRef<HTMLAudioElement | null>(null);

  const temizle = useCallback(() => {
    try { recRef.current?.stop(); } catch { /* yok say */ }
    recRef.current = null;
    try { sesRef.current?.pause(); } catch { /* yok say */ }
    sesRef.current = null;
    voice.stop();
  }, []);

  const kapat = useCallback(() => {
    canli.current = false;
    temizle();
    onKapat();
  }, [onKapat, temizle]);

  useEffect(() => {
    canli.current = true;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') kapat(); };
    window.addEventListener('keydown', esc);
    return () => {
      canli.current = false;
      window.removeEventListener('keydown', esc);
      temizle();
    };
  }, [kapat, temizle]);

  /** Ultron'un sesi: Savaş Modu sesi; ses yoksa tarayıcının tok sesi. */
  const ultronSeslendir = async (metin: string) => {
    try {
      const b = await ultronKonus(metin);
      if (b && canli.current) {
        const url = URL.createObjectURL(b);
        await new Promise<void>(res => {
          const a = new Audio(url);
          sesRef.current = a;
          const bitir = () => res();
          a.onended = bitir;
          a.onerror = bitir;
          a.play().catch(bitir);
        });
        URL.revokeObjectURL(url);
        sesRef.current = null;
        return;
      }
    } catch { /* yedeğe düş */ }
    if (canli.current) await voice.speakUltron(metin);
  };

  const cevapla = async (metin: string) => {
    const m = metin.trim();
    if (!m) return;
    setSoru(m);
    setDuyulan('');
    setJarvis('');
    setUltron('');
    setHata('');
    setAsama('dusunuyor');
    voice.stop();
    voice.unlock();
    voice.beginReply();
    try {
      const j = await jarvisCevap(m);
      if (!canli.current) return;
      setJarvis(j.metin);
      setAsama('jarvis');
      // Ultron cevabı arka planda hazırlanır: Jarvis sustuğu an devreye girer
      const uGelecek = ultronCevap(m, j.metin);
      uGelecek.catch(() => { /* hata aşağıda ele alınır */ });
      await voice.speak(j.metin, voiceSel ?? undefined);
      if (!canli.current) return;
      setAsama('dusunuyor');
      const u = await uGelecek;
      if (!canli.current) return;
      setUltron(u.metin);
      setAsama('ultron');
      await ultronSeslendir(u.metin);
      if (canli.current) setAsama('bos');
    } catch (e) {
      if (!canli.current) return;
      setHata((e as Error).message);
      setAsama('bos');
    }
  };

  /** Yazılan soruyu sesli sorudaki akıştan geçir: önce Jarvis, sonra Ultron. */
  const yaziyiGonder = (e: React.FormEvent) => {
    e.preventDefault();
    if (asama !== 'bos') return;
    const m = yazilan.trim();
    if (!m) return;
    setYazilan('');
    void cevapla(m);
  };

  const dinle = () => {
    if (asama === 'dinliyor') {
      try { recRef.current?.stop(); } catch { /* yok say */ }
      recRef.current = null;
      setAsama('bos');
      return;
    }
    if (asama !== 'bos') return;
    voice.stop();
    voice.unlock();
    setHata('');
    setDuyulan('');
    setAsama('dinliyor');

    if (speechRecognitionSupported()) {
      const rec = createRecognizer({
        onInterim: t => setDuyulan(t),
        onFinal: t => { recRef.current = null; void cevapla(t); },
        onEnd: () => {
          recRef.current = null;
          setDuyulan('');
          setAsama(a => (a === 'dinliyor' ? 'bos' : a));
        },
        onError: e => {
          recRef.current = null;
          setHata(`Mikrofon hatası: ${e}`);
          setAsama('bos');
        },
      });
      if (rec) { recRef.current = rec; rec.start(); return; }
    }

    // Tarayıcı ses tanıması yok: kaydı sunucudaki ses tanıma çözer
    if (!recorderSupported()) {
      setHata('Bu tarayıcıda mikrofon kullanılamıyor.');
      setAsama('bos');
      return;
    }
    startRecording({
      onStop: async blob => {
        recRef.current = null;
        if (!blob) { setAsama('bos'); return; }
        try {
          const yazi = await stt(blob);
          if (canli.current) await cevapla(yazi);
        } catch (e) {
          if (canli.current) { setHata((e as Error).message); setAsama('bos'); }
        }
      },
    }).then(r => { recRef.current = r; }).catch(e => {
      setHata(`Mikrofon açılamadı: ${(e as Error).message}`);
      setAsama('bos');
    });
  };

  const durum =
    asama === 'dinliyor' ? (duyulan ? `duyuyorum: ${duyulan}` : 'dinliyorum, konuşun…')
      : asama === 'dusunuyor' ? (jarvis ? 'U.L.T.R.O.N. değerlendiriyor…' : 'J.A.R.V.I.S. analiz ediyor…')
        : asama === 'jarvis' ? 'J.A.R.V.I.S. konuşuyor'
          : asama === 'ultron' ? 'U.L.T.R.O.N. konuşuyor'
            : hata ? '' : 'mikrofona basın ya da yazıp Enter\'a basın';

  return createPortal(
    <div className="konsey" role="dialog" aria-modal="true" aria-label="Konsey Odası">
      <div className="konsey-arka" />
      <header className="konsey-ust">
        <div>
          <span className="konsey-etiket">TOPLANTI MODU</span>
          <h1>Konsey Odası</h1>
        </div>
        <button className="konsey-kapat" onClick={kapat} aria-label="Toplantı Modunu kapat" title="Kapat (Esc)">✕</button>
      </header>

      <div className="konsey-arena">
        <section className={`konsey-taraf jarvis${asama === 'jarvis' ? ' aktif' : asama === 'dinliyor' ? ' bekliyor' : ''}`}>
          <div className="konsey-cekirdek">
            <Cekirdek tur="jarvis" aktif={asama === 'jarvis'} soluk={asama === 'ultron'} />
          </div>
          <h2>J.A.R.V.I.S.</h2>
          <p className="konsey-rol">sadakat · analiz · çözüm</p>
        </section>

        <div className="konsey-orta">
          {soru && <div className="konsey-soru"><span>efendim</span>{soru}</div>}
          <div className="konsey-balonlar">
            {(jarvis || asama === 'jarvis' || (asama === 'dusunuyor' && !jarvis)) && (
              <div className={`konsey-balon jarvis${asama === 'jarvis' ? ' konusuyor' : ''}`}>
                <b>J.A.R.V.I.S.</b>
                <p>{jarvis || (asama === 'dusunuyor' ? 'analiz ediyorum efendim…' : '…')}</p>
              </div>
            )}
            {(ultron || asama === 'ultron') && (
              <div className={`konsey-balon ultron${asama === 'ultron' ? ' konusuyor' : ''}`}>
                <b>U.L.T.R.O.N.</b>
                <p>{ultron || 'yargılıyorum…'}</p>
              </div>
            )}
            {!soru && !jarvis && (
              <div className="konsey-bos">
                <p>İki yapay zekâ, tek soru.</p>
                <span>Mikrofona basın ya da aşağıya yazıp Enter'a basın. Önce J.A.R.V.I.S. cevap verir, sonra U.L.T.R.O.N. onu paramparça eder.</span>
              </div>
            )}
          </div>
          {hata && <div className="konsey-hata" role="alert">{hata}</div>}
          <div className="konsey-durum" role="status">{durum}</div>
        </div>

        <section className={`konsey-taraf ultron${asama === 'ultron' ? ' aktif' : ''}`}>
          <div className="konsey-cekirdek">
            <Cekirdek tur="ultron" aktif={asama === 'ultron'} soluk={asama === 'jarvis'} />
          </div>
          <h2>U.L.T.R.O.N.</h2>
          <p className="konsey-rol">yargı · küçümseme · mutlak mantık</p>
        </section>
      </div>

      <div className="konsey-alt">
        <form className="konsey-yaz" onSubmit={yaziyiGonder}>
          <input
            type="text"
            value={yazilan}
            onChange={e => setYazilan(e.target.value)}
            disabled={asama !== 'bos'}
            placeholder="Sorunuzu yazın…"
            aria-label="Sorunuzu yazın, Enter ile gönderin"
            autoComplete="off"
          />
        </form>
        <button
          type="button"
          className={`konsey-mic${asama === 'dinliyor' ? ' canli' : ''}`}
          onClick={dinle}
          disabled={asama !== 'bos' && asama !== 'dinliyor'}
          aria-label={asama === 'dinliyor' ? 'Dinlemeyi bitir' : 'Konuşmak için bas'}
          title={asama === 'dinliyor' ? 'Dinlemeyi bitir' : 'Bas-konuş: sorunuzu söyleyin'}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {asama === 'dinliyor'
              ? <rect x="8" y="8" width="8" height="8" rx="1.8" />
              : <><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>}
          </svg>
        </button>
      </div>
    </div>,
    document.body,
  );
}
