import { motion } from 'framer-motion';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { reportVideoBlocked } from '../lib/api';

export interface MuzikInfo { id: string; tur: 'track' | 'album' | 'playlist' | 'artist'; title: string; artist: string }
export interface MuzikKontrol { durdur(): void; devam(): void }

const ETIKET: Record<MuzikInfo['tur'], string> = { track: 'ŞARKI', album: 'ALBÜM', playlist: 'ÇALMA LİSTESİ', artist: 'SANATÇI' };

/** Jarvis içinde YouTube müziği; Spotify istekleri görünür masaüstü otomasyonuna gider. */
export const MuzikPanel = forwardRef<MuzikKontrol, { muzik: MuzikInfo; onClose(): void }>(function MuzikPanel({ muzik, onClose }, ref) {
  const yt = useRef<HTMLIFrameElement>(null);
  const ytKomut = (func: string) => yt.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*');
  useImperativeHandle(ref, () => ({
    durdur: () => ytKomut('pauseVideo'),
    devam: () => ytKomut('playVideo'),
  }), []);

  // Oynatıcı olaylarını dinle (bitti → kapan; sahibi gömmeyi kapattıysa bildir ve kapan)
  useEffect(() => {
    const dinle = () => yt.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
    const mesaj = (e: MessageEvent) => {
      if (e.source !== yt.current?.contentWindow) return;
      try {
        const d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
        const durum = d?.event === 'onStateChange' ? d.info : d?.info?.playerState;
        if (durum === 0) setTimeout(onClose, 1200);
        if (d?.event === 'onError' && [100, 101, 150, 153].includes(Number(d.info))) { reportVideoBlocked(muzik.id, Number(d.info)); onClose(); }
      } catch { /* yok say */ }
    };
    window.addEventListener('message', mesaj);
    const t = setInterval(dinle, 800);
    return () => { window.removeEventListener('message', mesaj); clearInterval(t); };
  }, [muzik.id, onClose]);

  const ytSrc = `https://www.youtube-nocookie.com/embed/${muzik.id}?autoplay=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`;
  return (
    <motion.div className="video-panel muzik-panel" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} transition={{ duration: 0.35 }}>
      <div className="vp-frame muzik">
        <i className="corner tl" /><i className="corner tr" /><i className="corner bl" /><i className="corner br" />
        <header className="vp-head">
          <span className="vp-tag">♪ MÜZİK · {ETIKET[muzik.tur]}</span>
          <span className="vp-title">{muzik.title}</span>
          <span className="vp-ch">{muzik.artist}</span>
          <button className="vp-close" onClick={onClose} aria-label="Müziği kapat">✕</button>
        </header>
        <div className="muzik-oynatici yt">
          <iframe ref={yt} src={ytSrc} title={muzik.title} allow="autoplay; encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" />
        </div>
      </div>
    </motion.div>
  );
});
