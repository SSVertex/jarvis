import { useEffect, useState } from 'react';

const GITHUB = 'https://github.com/halilozat/jarvis';

function onayVar(): boolean {
  try {
    return localStorage.getItem('jarvis.onay') === '1';
  } catch {
    return false;
  }
}

/** İlk girişte açık kaynak bilgilendirme modalı. Onay hem localStorage'a hem sunucuya yazılır. */
export function HosGeldiniz({ onClose }: { onClose: () => void }) {
  const [gorunur, setGorunur] = useState(false);

  useEffect(() => {
    if (onayVar()) return;
    setGorunur(true);
    // Sunucu kaydı da yoksa göster; varsa localStorage'a işle
    fetch('/api/onay', { headers: { 'Content-Type': 'application/json' } })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (j && j.onay) {
          try { localStorage.setItem('jarvis.onay', '1'); } catch { /* yok say */ }
          setGorunur(false);
        }
      })
      .catch(() => {});
  }, []);

  if (!gorunur) return null;

  const devam = () => {
    try { localStorage.setItem('jarvis.onay', '1'); } catch { /* yok say */ }
    fetch('/api/onay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ onay: true }),
    }).catch(() => {});
    setGorunur(false);
    onClose();
  };

  return (
    <div className="hg-backdrop" role="dialog" aria-modal="true" aria-labelledby="hg-title">
      <div className="hg-box">
        <div className="tg-title" id="hg-title">J.A.R.V.I.S. WEB ASİSTANI</div>
        <p className="hg-text">
          J.A.R.V.I.S. Web Asistanı projesi. Bu proje, Halil Özat'ın{' '}
          <a href={GITHUB} target="_blank" rel="noreferrer">https://github.com/halilozat/jarvis</a>{' '}
          adresindeki projesinin web ortamına uyarlanmış, geliştirilmiş ve genişletilmiş halidir.
          Açık kaynak kodları inceleyebilir ve kendi API anahtarlarınızla doğrudan tarayıcı üzerinden kullanabilirsiniz.
        </p>
        <p className="hg-note">
          Kendi API anahtarınızı girdiğinizde anahtar yalnızca bu sunucudaki kendi oturumunuza kaydedilir.
          Başka kullanıcılar anahtarınızı göremez. Onay durumunuz bu cihazda saklanır; bir daha bu uyarıyı görmezsiniz.
        </p>
        <div className="hg-actions">
          <a className="hg-gh" href={GITHUB} target="_blank" rel="noreferrer">Açık Kaynak Kodları (GitHub) ↗</a>
          <button className="hg-primary" onClick={devam} autoFocus>Okudum, Anladım ve Devam Et</button>
        </div>
      </div>
    </div>
  );
}

export const GITHUB_ADRESI = GITHUB;
