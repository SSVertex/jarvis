# J.A.R.V.I.S. Web Asistanı

J.A.R.V.I.S. Web Asistanı projesi. Bu proje, Halil Özat'ın https://github.com/halilozat/jarvis adresindeki projesinin web ortamına uyarlanmış, geliştirilmiş ve genişletilmiş halidir. Açık kaynak kodları inceleyebilir ve kendi API anahtarlarınızla doğrudan tarayıcı üzerinden kullanabilirsiniz.

Tarayıcıda çalışan çok kullanıcılı bir yapay zekâ asistanı: her ziyaretçi kendi API anahtarını, ses ve konuşma tercihlerini ve sohbet geçmişini kendi oturumunda izole kullanır. Masaüstü kurulumu / `.exe` gerekmez; tek sunucu süreci arayüzü ve API'yi aynı porttan sunar.

## Özellikler

- 🎙️ Sesli iletişim: mikrofonla sor, cevapları sesle dinle
- 🧠 Beyin seçimi: Google Gemini, Groq, OpenAI, Anthropic Claude, OpenRouter, Abacus.AI RouteLLM veya OpenAI uyumlu özel servis
- 🎭 Toplantı Modu (Konsey Odası): JARVIS ve ULTRON canlı çekirdek animasyonlarıyla sırayla cevap verir
- 📰 Canlı pano: hava durumu, piyasalar, gündem ve haber şeridi
- 👤 Çok kullanıcı: ayarlar ve anahtarlar SQLite içinde kullanıcı başına ayrı satırda saklanır; imzalı `jarvis_uid` çerez oturumu ile eşleşir. Başka kullanıcının anahtarı veya geçmişi karışmaz, 2. girişte ayarlar otomatik yüklenir.
- 👋 İlk girişte açık kaynak bilgilendirme penceresi; onay bir kez verilir, bir daha çıkmaz.

## Kurulum (web)

Gerekenler: Node.js 20+ (SQLite için `node:sqlite` gerekir).

```bash
git clone https://github.com/halilozat/jarvis.git   # ya da bu klasörü kopyalayın
cd jarvis-web-github
npm run setup        # server + web bağımlılıklarını kurar, server/.env.example'dan server/.env oluşturur
```

`server/.env` içinde en az şunları doldurun:

```env
HOST=0.0.0.0
PORT=8787
SERVER_SECRET=uzun-ve-rastgele-bir-deger-yazin
```

> `SERVER_SECRET` yoksa oturum çerezi imzalanamaz ve herkes tek yerel kullanıcı sayılır. Herkese açık yayında mutlaka ayarlayın.

Kendi anahtarınızı sunucu `.env`'ine yazmak zorunda değilsiniz: siteye ilk girişte **İlk Kurulum / Ayarlar → Beyin** ekranından sağlayıcınızı seçip API anahtarınızı girin. Anahtar yalnızca kendi oturumunuza kaydedilir.

## Çalıştırma

```bash
npm start            # önce web derlemesi, sonra sunucu (varsayılan http://localhost:8787)
```

Geliştirme modu (Vite + sunucu):

```bash
npm run dev:web
```

## Yapı

- `web/` — React + TypeScript arayüzü (Vite, PWA)
- `server/src/` — Express sunucusu: sohbet, TTS/STT, pano, Konsey, kitaplık, bekçi vb.
  - `kullanici.ts` — kullanıcı oturumu ve SQLite ayar deposu (`server/data/jarvis.db`, gitignore'da)
  - `routellm.ts` — sağlayıcı beyni ve istek başına kullanıcı bağlamı
  - `index.ts` — HTTP sunucusu ve tüm `/api/*` uçları
- `scripts/start.mjs` — web başlatıcısı (yalnızca Node sunucusu; masaüstü penceresi açmaz)

## Güvenlik notları

- Anahtarlar cevapta tam dönmez; yalnızca son 4 hanesi gösterilir.
- `.env`, veritabanı ve oturum kayıtları `.gitignore` ile dışarıda tutulur; bu depoya kişisel dosya eklemeyin.
- Herkese açık yayında `SERVER_SECRET` değeri uzun ve rastgele olmalı, ters vekil (reverse proxy) HTTPS arkasında çalışmalıdır.

## Lisans

MIT — bkz. `LICENSE`. Orijinal proje: https://github.com/halilozat/jarvis
