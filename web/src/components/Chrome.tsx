import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { languageInfo, t, type Language } from '../lib/language';

export const GITHUB_ADRESI = 'https://github.com/halilozat/jarvis';

function Clock({ language }: { language: Language }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  const info = languageInfo(language);
  return (
    <div className="clock">
      <div className="time">{now.toLocaleTimeString(info.locale, { hour: '2-digit', minute: '2-digit', timeZone: info.timezone })}</div>
      <div className="date">{now.toLocaleDateString(info.locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: info.timezone })}</div>
    </div>
  );
}

export function TopBar({ model, connected, mock, language, onDemo }: { model: string | null; connected: boolean; mock: boolean; language: Language; onDemo?: () => void }) {
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark">JARVIS</span>
        <span className={'link ' + (connected ? 'on' : 'off')}>{connected ? t(language, 'online') : t(language, 'connecting')}</span>
        {mock && <button className="demo" onClick={onDemo} title={`${t(language, 'addBrain')}: ${t(language, 'settings')} → ${t(language, 'brainSettings')}`}>DEMO · {t(language, 'addBrain')}</button>}
      </div>
      <div className="right">
        <AnimatePresence mode="wait">
          {model && (
            <motion.div key={model} className="model-badge" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}>
              <span className="k">{t(language, 'brain').toLowerCase()}</span> {model}
            </motion.div>
          )}
        </AnimatePresence>
        <a className="gh-link" href="https://github.com/halilozat/jarvis" target="_blank" rel="noreferrer" title="Açık Kaynak Kodları (GitHub)">GitHub ↗</a>
        <Clock language={language} />
      </div>
    </header>
  );
}

export function Telemetry({ lines }: { lines: string[] }) {
  return (
    <div className="telemetry">
      <AnimatePresence initial={false}>
        {lines.slice(-4).map((l, i) => (
          <motion.div key={l + i} className="tl-line" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
            <span className="tl-dot" />{l}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

