import { getNews, type GetNewsArgs } from './news.js';
import { ruhHalineOner, tarzaGoreOner } from './bookAdvisor.js';
import { getMarkets, getWeather } from './dashboard.js';
import { wikiLookup } from './wiki.js';
import { addMemory, removeMemory } from './profile.js';
import { checkVideo, findHighlights, latestFromChannel, searchVideos, videoIdFrom } from './youtube.js';
import { control, homeMode, homeState, type DeviceId } from './home.js';
import { addBook, addBookNote, fillInBackground, findBook, setBookStatus } from './library.js';
import { yasamIziTara } from './lab.js';
import { gokyuzuArac } from './gok.js';
import { bekciArac } from './bekci/index.js';

// Not: `strict` alanı bilerek yok (RouteLLM 400 döndürebiliyor).
export const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_news',
      description:
        "Türkiye ve dünya gündeminden güncel haberleri birden fazla kaynaktan getirir. Gündem, haber veya 'bugün ne oldu' sorularında mutlaka kullanılır.",
      parameters: {
        type: 'object',
        properties: {
          categories: {
            type: 'array',
            items: { type: 'string', enum: ['gundem', 'ekonomi', 'teknoloji', 'spor', 'dunya', 'bilim', 'kultur-sanat', 'saglik'] },
            description: 'İstenen kategoriler. Boş bırakılırsa tüm kategoriler.',
          },
          exclude_categories: { type: 'array', items: { type: 'string' }, description: "Hariç tutulacak kategoriler (ör. 'spor yok')." },
          since_hours: { type: 'integer', description: 'Kaç saat öncesine kadar. Varsayılan 18.' },
          limit: { type: 'integer', description: 'En fazla kaç haber. Varsayılan 30.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_markets',
      description:
        "TCMB'nin açıkladığı döviz satış kurları (USD, EUR, GBP): son değer, bir önceki iş gününe göre yüzde değişim ve son 7 iş gününün geçmişi (history). Dolar, euro, sterlin ve kur sorularında kullanılır.",
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_weather',
      description: 'Kullanıcının şehri için anlık hava durumu ve bugünün tahmini (sıcaklık, hissedilen, en yüksek/en düşük, yağış olasılığı, rüzgâr).',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'wiki_lookup',
      description:
        "Türkçe Wikipedia'dan (yoksa İngilizce) bir kişi, yer, kurum ya da kavramın özetini, lisanslı fotoğrafının olup olmadığını ve koordinatını getirir. Gerçek kişi/yer/kurum sorularında ve nüfus, yükseklik, tarih gibi sayısal bilgilerde kullanılır.",
      parameters: {
        type: 'object',
        properties: { baslik: { type: 'string', description: 'Sayfa başlığı, ör. "Albert Einstein", "Ankara", "Boğaziçi Köprüsü"' } },
        required: ['baslik'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ev_kontrol',
      description: "Akıllı ev cihazlarını kontrol eder ya da durumlarını söyler: salon ışığı, çalışma odası ışığı, Türk kahve makinesi, filtre kahve makinesi. 'Salonun ışığını aç', 'çalışma odasını yüzde 30 yap', 'ışıkları kapat', 'filtre kahveyi demle', 'kahve hazır mı' gibi isteklerde kullanılır.",
      parameters: {
        type: 'object',
        properties: {
          cihaz: { type: 'string', enum: ['salon_isik', 'calisma_isik', 'tum_isiklar', 'turk_kahve', 'filtre_kahve', 'hepsi'], description: '"hepsi" yalnızca durum sormak için' },
          islem: { type: 'string', enum: ['ac', 'kapat', 'ayarla', 'pisir', 'demle', 'durum'] },
          parlaklik: { type: 'integer', description: 'Işık için 1-100' },
          ton: { type: 'string', enum: ['sicak', 'notr', 'soguk'], description: 'Işık rengi' },
          kopuk: { type: 'string', enum: ['az', 'orta', 'bol'], description: 'Türk kahvesi köpüğü' },
          seker: { type: 'string', enum: ['sade', 'az', 'orta', 'sekerli'], description: 'Türk kahvesi şekeri' },
          fincan: { type: 'integer', description: 'Filtre kahve için 1-4 fincan' },
        },
        required: ['cihaz', 'islem'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'hafiza_ekle',
      description: 'Kullanıcı hakkında kalıcı bir notu hafızaya ekler ("unutma", "aklında tut" dediğinde ya da kendisi hakkında yeni ve kalıcı bir bilgi verdiğinde). Hassas bilgi ekleme.',
      parameters: {
        type: 'object',
        properties: { not: { type: 'string', description: 'Üçüncü şahıs, tek cümle. Ör. "Cuma günleri çekim yapıyor."' } },
        required: ['not'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'hafiza_sil',
      description: 'Hafızadaki bir notu kimliğiyle siler ("unut", "bunu sil" dendiğinde ya da not artık doğru değilse).',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string', description: 'Hafıza bölümündeki köşeli parantez içindeki kimlik' } },
        required: ['id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'kitaplik_ekle',
      description: "Kitaplığa bir kitap ekler (rafta yeri olmadan; El Kontrolü'nde K ile rafa yerleştirilir) ve Jarvis sayfalarını (özet, ana fikirler, yazar, temalar, benzer kitaplar) arka planda doldurur. 'Kitaplığıma Davranış'ı ekle', 'kitabın adı Davranış', 'Sapolsky'nin Davranış kitabı bende var' gibi isteklerde kullanılır.",
      parameters: {
        type: 'object',
        properties: {
          kitap: { type: 'string', description: 'Kitabın adı' },
          yazar: { type: 'string', description: 'Yazar (söylendiyse)' },
        },
        required: ['kitap'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'kitap_oner',
      description: "Kullanıcının ruh haline göre KENDİ kitaplığındaki okunmamış kitaplardan öneri seçer. El Kontrolü açıksa önerilen kitap raftan kendiliğinden çıkar. 'Bugün yorgunum, bana bir kitap öner', 'canım sıkkın, ne okuyayım', 'hafif bir şey okumak istiyorum' gibi isteklerde kullanılır.",
      parameters: {
        type: 'object',
        properties: {
          ruh_hali: { type: 'string', description: 'Kullanıcının söylediği ruh hali ve istek, kendi sözleriyle (ör. "yorgunum, kafamı dağıtacak hafif bir şey")' },
          adet: { type: 'integer', description: 'Kaç kitap (varsayılan 1, en fazla 3)' },
        },
        required: ['ruh_hali'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'okuma_tarzi',
      description: "Kullanıcının okuma tarzını kitaplığından analiz eder (türler, temalar, yazarlar, en çok not aldığı kitaplar) ve kitaplığında OLMAYAN, Open Library'de doğrulanmış yeni kitaplar önerir. 'Tarzımı analiz et', 'bana 5 güzel kitap öner', 'zevkime göre ne okumalıyım' gibi isteklerde kullanılır. 15-30 sn sürebilir.",
      parameters: { type: 'object', properties: { adet: { type: 'integer', description: 'Kaç yeni kitap (varsayılan 5)' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'yasam_izi_tara',
      description: "Uzay Laboratuvarı açıkken bir gök cisminde (ya da yakınlaşılan bölgedeki bütün cisimlerde) yaşam izi taraması yapar: ekranda animasyonu başlatır ve simülasyondaki koşullardan hesaplanmış sonucu döndürür (kontrol listesi, Dünya Benzerlik Endeksi, bugüne kadar bulunanlar, en umut verici bölge, sıradaki görev). 'Europa'da hayat olabilir mi, tara', 'bu bölgede yaşam izi ara' gibi isteklerde kullanılır. Yaşam olasılığı vermez.",
      parameters: {
        type: 'object',
        properties: {
          hedef: { type: 'string', description: "Cisim adı (Dünya, Mars, Venüs, Europa, Ganymede, Enceladus, Titan, Ay…) ya da yakınlaşılan bölge için 'odak'" },
          hizli: { type: 'boolean', description: 'Kısa tarama (≈7 sn)' },
        },
        required: ['hedef'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'bekci',
      description: "Bekçi: SMS/e-posta dolandırıcılık denetimi. Linkin alan adı, kayıt tarihi (kaç günlük), USOM listesi, marka eşleşmesi ve metin analizinden doğrulanmış sonucu ve SÖYLENECEK HAZIR CÜMLEYİ ('soyle') döndürür; cevabı yalnızca ondan kur, alan adı/gün/liste bilgisi uydurma. 'bu mesaj güvenli mi', 'son mesajı kontrol et' → kontrol (son gelen mesaj). Kullanıcı mesaj metnini yapıştırdıysa onu 'metin' olarak ver. 'panodaki/kopyaladığım mesaj' → kaynak: pano. 'tıklasaydım ne olurdu' → tiklasaydim.",
      parameters: {
        type: 'object',
        properties: {
          istek: { type: 'string', enum: ['kontrol', 'tiklasaydim'] },
          metin: { type: 'string', description: 'Kullanıcının yapıştırdığı mesaj metni (varsa)' },
          kaynak: { type: 'string', enum: ['son', 'pano'], description: "pano: macOS panosundaki metin" },
        },
        required: ['istek'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'gokyuzu',
      description: "Gece Gökyüzü Modu: kullanıcının fotoğrafındaki yıldızlar astrometri çözümü ve yıldız kataloğuyla tanınmıştır (yapay zekâ ile değil). Bu araç doğrulanmış veriyi ve SÖYLENECEK HAZIR CÜMLEYİ ('soyle') döndürür; cevapta isim, sayı ve yılları yalnızca oradan al. 'gökyüzünü tara' → tara · 'bu gece hangi gezegenler görünüyor' → gezegenler · 'en parlak yıldız hangisi' → en_parlak · 'şu yıldızın ışığı ne zaman yola çıktı', 'Vega ne kadar uzak' → yildiz · 'en uzaktaki yıldızı göster' → en_uzak. Ekranda ilgili yıldızı da vurgular.",
      parameters: {
        type: 'object',
        properties: {
          istek: { type: 'string', enum: ['tara', 'gezegenler', 'en_parlak', 'yildiz', 'en_uzak'] },
          ad: { type: 'string', description: "yildiz için: yıldızın adı (Vega, Kutup Yıldızı…). Kullanıcı 'şu/bu yıldız' dediyse boş bırak (seçili yıldız kullanılır)." },
        },
        required: ['istek'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'kitaplik_doldur',
      description: "Kitaplıktaki bir kitabın Jarvis sayfalarını (özet, ana fikirler, yazar hakkında, temalar, neden okumalı, benzer kitaplar) arka planda doldurur ya da yeniden yazar. 'Davranış'ın sayfalarını doldur', 'şu kitabın içini doldur' gibi.",
      parameters: { type: 'object', properties: { kitap: { type: 'string', description: 'Kitabın adı' } }, required: ['kitap'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'kitaplik_not_ekle',
      description: "Kitaplıktaki bir kitaba not ya da alıntı ekler. 'Davranış'a not ekle: …', 'Mülksüzler'e şu alıntıyı ekle: …' gibi isteklerde kullanılır. Notlar kitap El Kontrolü'nde açılınca sayfalarda görünür.",
      parameters: {
        type: 'object',
        properties: {
          kitap: { type: 'string', description: 'Kitabın adı (kitaplık bölümündeki gibi), ör. "Otostopçunun Galaksi Rehberi"' },
          metin: { type: 'string', description: 'Notun ya da alıntının kendisi; kullanıcının söylediği gibi, kısa' },
          tur: { type: 'string', enum: ['not', 'alinti'], description: 'Varsayılan not. Kitaptan bir cümle aktarılıyorsa alinti.' },
          yazar: { type: 'string', description: 'Kitap kitaplıkta yoksa eklenirken kullanılacak yazar (söylendiyse)' },
        },
        required: ['kitap', 'metin'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'kitaplik_durum',
      description: "Kitaplıktaki bir kitabın okuma durumunu ya da kaldığı sayfayı günceller. 'Tahıla Karşı'yı bitirdim', 'Oblomov'da 120. sayfadayım', 'Anna Karenina'yı okumaya başladım' gibi.",
      parameters: {
        type: 'object',
        properties: {
          kitap: { type: 'string', description: 'Kitabın adı' },
          durum: { type: 'string', enum: ['okunacak', 'okunuyor', 'bitti'] },
          sayfa: { type: 'integer', description: 'Kaldığı sayfa' },
          toplam_sayfa: { type: 'integer', description: 'Kitabın toplam sayfası (söylendiyse)' },
        },
        required: ['kitap'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'mac_ozeti_bul',
      description: "Bir takımın en yeni maç özeti videosunu resmi YouTube kanallarında bulur (beIN SPORTS Türkiye, TRT SPOR, LaLiga, Serie A, UEFA, Premier League, büyük kulüplerin kanalları). 'Fener maçının özetini aç', 'Barça maçını aç' gibi isteklerde kullanılır.",
      parameters: {
        type: 'object',
        properties: {
          takim: { type: 'string', description: 'Takım adı, ör. "Fenerbahçe", "Galatasaray", "PSG"' },
          brans: { type: 'string', enum: ['futbol', 'basketbol', 'voleybol'], description: 'Varsayılan futbol. Basketbol/voleybol yalnızca açıkça istenirse.' },
        },
        required: ['takim'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'kanal_son_video',
      description: "Bir YouTube kanalının en son videolarını getirir. 'Son videomu aç', '<kullanıcının adı> son videoyu aç', 'S Sport'un son videosu' gibi isteklerde kullanılır. Kullanıcının kendi kanalı için 'son video' varsayılan olarak son Shorts'tur.",
      parameters: {
        type: 'object',
        properties: {
          kanal: { type: 'string', description: 'Kanal adı. Kullanıcının kendi kanalı için "benim".' },
          tur: { type: 'string', enum: ['shorts', 'video', 'hepsi'], description: 'Yalnızca kullanıcı açıkça "uzun video", "normal video" ya da "shorts" derse ver. Boş bırakılırsa kendi kanalında shorts, diğerlerinde hepsi.' },
        },
        required: ['kanal'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'youtube_ara',
      description: 'YouTube\'da video arar (Jarvis içinde oynatılabilen videolar). "… videosunu aç", "… ile ilgili bir video göster" gibi isteklerde kullanılır.',
      parameters: {
        type: 'object',
        properties: { sorgu: { type: 'string', description: 'Arama sorgusu, ör. "James Webb teleskobu yeni görüntüler"' } },
        required: ['sorgu'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'muzik_ara',
      description: 'Spotify özellikle istenmiyorsa şarkı, albüm, çalma listesi ya da sanatçıyı YouTube müzik sonuçlarında arar. Spotify masaüstü eylemleri bu araçtan değil, kullanıcının açık komutuyla yerel GUI otomasyonundan yürütülür.',
      parameters: {
        type: 'object',
        properties: {
          sorgu: { type: 'string', description: 'Arama sorgusu: sanatçı ve şarkı adı, ör. "Tarkan Kuzu Kuzu"' },
          tur: { type: 'string', enum: ['track', 'album', 'playlist', 'artist'], description: 'Varsayılan track (şarkı). Albüm, çalma listesi ("… listesi", "odaklanma müziği") ya da sanatçı istenirse ona göre.' },
        },
        required: ['sorgu'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'youtube_ac',
      description: 'Kullanıcının verdiği YouTube linkini (ya da video kimliğini) doğrular; Jarvis içinde oynatılabiliyorsa bilgisini döndürür.',
      parameters: {
        type: 'object',
        properties: { link: { type: 'string', description: 'YouTube linki' } },
        required: ['link'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'uygulama_ac',
      description: 'Windows masaüstünde belirtilen uygulamayı açar (ör. notepad, hesap makinesi, ayarlar, chrome, edge, spotify, whatsapp, discord, vscode, dosya gezgini veya .exe yolu).',
      parameters: {
        type: 'object',
        properties: {
          uygulama: { type: 'string', description: 'Açılacak uygulamanın adı veya tam .exe yolu' },
        },
        required: ['uygulama'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'masaustu_pencere',
      description: 'Windows pencerelerini ve monitörlerini listeler; pencereye odaklanır, kapatır, küçültür, büyütür, taşır, boyutlandırır veya monitöre/yana yaslar.',
      parameters: {
        type: 'object',
        properties: {
          islem: { type: 'string', enum: ['listele', 'monitorler', 'odakla', 'kapat', 'kucult', 'buyut', 'geri_yukle', 'tasi', 'boyutlandir', 'yasla'] },
          hedef: { type: 'string', description: 'Pencere başlığı, süreç adı veya HWND (boşsa aktif pencere)' },
          x: { type: 'number' },
          y: { type: 'number' },
          genislik: { type: 'number' },
          yukseklik: { type: 'number' },
          monitor: { type: 'number', description: 'Hedef monitör indeksi (0, 1...)' },
          yasla: { type: 'string', enum: ['left', 'right', 'center'] },
        },
        required: ['islem'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'masaustu_girdi',
      description: 'Fare hareketi/tıklama/sürükleme/kaydırma, Türkçe-uyumlu klavye yazma/kısayol ve medya oynatıcıda belirli saniyeye gitme işlemlerini yapar.',
      parameters: {
        type: 'object',
        properties: {
          islem: { type: 'string', enum: ['tikla', 'cift_tikla', 'sag_tikla', 'fare_tasi', 'surukle', 'kaydir', 'yaz', 'kisayol', 'medya_git'] },
          x: { type: 'number' },
          y: { type: 'number' },
          x2: { type: 'number' },
          y2: { type: 'number' },
          kaydirma: { type: 'number', description: 'Pozitif yukarı, negatif aşağı' },
          metin: { type: 'string', description: 'Yazılacak metin (Türkçe karakterler korunur)' },
          tuslar: { type: 'array', items: { type: 'string' }, description: 'Örn. ["ctrl","c"] veya ["alt","tab"]' },
          saniye: { type: 'number', description: 'medya_git için hedef saniye' },
          pencere: { type: 'string', description: 'Hedef pencere adı (isteğe bağlı)' },
        },
        required: ['islem'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ekran_incele',
      description: 'Windows UI Automation ile ekrandaki pencere, buton, menü, giriş kutusu ve ilerleme çubuklarını analiz eder; öğeye tıklar ve sonucu doğrular veya ekran görüntüsü alır.',
      parameters: {
        type: 'object',
        properties: {
          islem: { type: 'string', enum: ['arayuz', 'oge_tikla', 'goruntu'] },
          pencere: { type: 'string', description: 'Hedef pencere (boşsa aktif pencere)' },
          oge: { type: 'string', description: 'oge_tikla için buton/menü/öğe adı veya AutomationId' },
          tur: { type: 'string', description: 'İsteğe bağlı UIA kontrol türü (Button, MenuItem, Edit, Slider...)' },
          monitor: { type: 'number' },
          limit: { type: 'number' },
        },
        required: ['islem'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'dosya_yonet',
      description: 'Dosya ve klasörleri listeler, arar, oluşturur, taşır, kopyalar, yeniden adlandırır, metin dosyalarını okur/düzenler, metadata inceler veya onaylı siler.',
      parameters: {
        type: 'object',
        properties: {
          islem: { type: 'string', enum: ['listele', 'ara', 'olustur', 'tasi', 'kopyala', 'yeniden_adlandir', 'oku', 'duzenle', 'bilgi', 'sil'] },
          yol: { type: 'string', description: 'Dosya/klasör yolu veya "masaüstü", "belgeler", "indirilenler"' },
          hedef: { type: 'string', description: 'tasi/kopyala için hedef yol' },
          sorgu: { type: 'string', description: 'ara için arama metni' },
          yeniAd: { type: 'string', description: 'yeniden_adlandir için yeni ad' },
          tur: { type: 'string', enum: ['file', 'dir'] },
          icerik: { type: 'string' },
          mod: { type: 'string', enum: ['overwrite', 'append'] },
          desen: { type: 'string' },
          altKlasorler: { type: 'boolean' },
        },
        required: ['islem'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'sistem_yonet',
      description: 'CPU, GPU, RAM, disk, ağ istatistiklerini ve çalışan işlemleri izler; Ayarlar/Denetim Masası açar; işlem sonlandırma ve PowerShell/CMD komutları için kullanıcı onayı ister.',
      parameters: {
        type: 'object',
        properties: {
          islem: { type: 'string', enum: ['durum', 'islemler', 'islem_sonlandir', 'ayarlar', 'komut_calistir', 'gecmis'] },
          hedef: { type: 'string', description: 'islem_sonlandir için işlem adı veya PID' },
          sayfa: { type: 'string', description: 'ayarlar için sayfa (ekran, ses, ağ, bluetooth, denetim masası...)' },
          komut: { type: 'string', description: 'komut_calistir için PowerShell/CMD komutu' },
          kabuk: { type: 'string', enum: ['powershell', 'cmd'] },
          sirala: { type: 'string', enum: ['memory', 'cpu', 'name'] },
          limit: { type: 'number' },
        },
        required: ['islem'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'masaustu_iletisim',
      description: 'Windows masaüstü otomasyonuyla WhatsApp veya Discord üzerinden kişiye mesaj gönderir ya da sesli/görüntülü arama başlatır.',
      parameters: {
        type: 'object',
        properties: {
          platform: { type: 'string', enum: ['whatsapp', 'discord'] },
          islem: { type: 'string', enum: ['mesaj', 'sesli_ara', 'goruntulu_ara'] },
          hedef: { type: 'string', description: 'Alıcı kişi, grup veya kanal adı' },
          mesaj: { type: 'string', description: 'islem=mesaj için gönderilecek metin' },
        },
        required: ['platform', 'islem', 'hedef'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'islem_onayla',
      description: 'Kullanıcı açıkça onayladığında veya vazgeçtiğinde bekleyen kritik masaüstü/sistem işlemini onaylar veya iptal eder.',
      parameters: {
        type: 'object',
        properties: {
          onayId: { type: 'string', description: 'Bekleyen işlem kimliği (boşsa son bekleyen)' },
          iptal: { type: 'boolean', description: 'true ise işlemi iptal eder' },
        },
      },
    },
  },
] as const;

export type ToolProgress = (line: string) => void;

export async function runTool(name: string, rawArgs: string, progress: ToolProgress): Promise<string> {
  let args: any = {};
  try {
    args = rawArgs ? JSON.parse(rawArgs) : {};
  } catch {
    args = {};
  }
  if (name === 'get_news') {
    progress('haber kaynakları taranıyor');
    const res = await getNews(args as GetNewsArgs);
    progress(`${res.sources_scanned} kaynak tarandı · ${res.items.length} haber bulundu`);
    // Modele giden çıktıyı sade tut: fotoğraf URL'si göndermiyoruz.
    return JSON.stringify({
      ...res,
      items: res.items.map(({ image_url, url, ...rest }) => ({ ...rest, has_photo: !!image_url })),
    });
  }
  if (name === 'get_markets') {
    progress('piyasa verileri alınıyor');
    const m = await getMarkets();
    return JSON.stringify(m ?? { error: 'Piyasa verisi şu an alınamıyor. Rakam söyleme.' });
  }
  if (name === 'get_weather') {
    progress('hava durumu alınıyor');
    const w = await getWeather();
    return JSON.stringify(w ?? { error: 'Hava durumu şu an alınamıyor. Rakam söyleme.' });
  }
  if (name === 'wiki_lookup') {
    const baslik = String(args.baslik ?? args.title ?? '');
    progress(`wikipedia: ${baslik}`);
    const w = await wikiLookup(baslik).catch(() => null);
    if (!w) return JSON.stringify({ error: `Wikipedia'da bulunamadı: ${baslik}. Bu konuda rakam söyleme.` });
    // Modele fotoğraf adresi gitmez (model URL yazmaz); fotoğrafı sunucu "wiki" alanındaki başlıktan ekler.
    const { foto, ...rest } = w;
    return JSON.stringify({ ...rest, foto: foto ? { var: true, lisans: foto.lisans, yazar: foto.yazar } : null });
  }
  if (name === 'mac_ozeti_bul') {
    const takim = String(args.takim ?? '');
    progress(`maç özeti aranıyor: ${takim}`);
    const brans = ['futbol', 'basketbol', 'voleybol'].includes(args.brans) ? args.brans : 'futbol';
    const r = await findHighlights(takim, brans).catch(e => ({ videolar: [] as unknown[], taranan: [] as string[], hata: String(e.message) }));
    progress(r.videolar.length ? `${r.videolar.length} video bulundu` : 'özet bulunamadı');
    return JSON.stringify(r.videolar.length ? r : {
      ...r,
      sonuc: `Taranan kanallarda bu takımın ${brans} videosu yok. Uydurma; bulamadığını söyle. "diger_brans" varsa (ör. basketbol) bunu söyleyip açmayı yalnızca TEKLİF ET, kendiliğinden açma.`,
    });
  }
  if (name === 'youtube_ara') {
    const sorgu = String(args.sorgu ?? '');
    progress(`youtube: ${sorgu}`);
    const r = await searchVideos(sorgu).catch(e => ({ hata: String(e.message) }));
    if (r === null) return JSON.stringify({ hata: 'YouTube araması kurulmadı (YOUTUBE_API_KEY yok). Kullanıcıya bunu söyle; bir YouTube linki verirse onu açabileceğini ekle.' });
    if ('hata' in r) return JSON.stringify(r);
    progress(`${r.length} video bulundu`);
    return JSON.stringify(r.length ? { videolar: r } : { sonuc: 'Sonuç yok.' });
  }
  if (name === 'muzik_ara') {
    const sorgu = String(args.sorgu ?? '');
    const tur = (['track', 'album', 'playlist', 'artist'].includes(args.tur) ? args.tur : 'track') as 'track' | 'album' | 'playlist' | 'artist';
    // This model tool is the non-Spotify music path. Spotify-specific requests
    // are intercepted before the model and go to the desktop GUI.
    const q = tur === 'playlist' ? `${sorgu} playlist` : tur === 'album' ? `${sorgu} full album` : sorgu;
    progress(`müzik (YouTube): ${q}`);
    const r = await searchVideos(q, { muzik: true }).catch(e => ({ hata: String(e.message) }));
    if (r === null) return JSON.stringify({ hata: 'YouTube müzik araması kurulmadı (YOUTUBE_API_KEY yok). Kullanıcıya bunu söyle.' });
    if ('hata' in r) return JSON.stringify(r);
    progress(`${r.length} sonuç`);
    return JSON.stringify(r.length ? { kaynak: 'youtube', sonuclar: r.map(v => ({ ...v, tur })) } : { sonuc: 'Sonuç yok.' });
  }
  if (name === 'kanal_son_video') {
    const kanal = String(args.kanal ?? '');
    const tur = ['shorts', 'video', 'hepsi'].includes(args.tur) ? args.tur : undefined;
    progress(`kanal: ${kanal}${tur ? ` · ${tur}` : ''}`);
    const r = await latestFromChannel(kanal, tur).catch(e => ({ hata: String(e.message) }));
    if (!('hata' in r)) progress(`${r.videolar.length} video bulundu`);
    return JSON.stringify(r);
  }
  if (name === 'youtube_ac') {
    const id = videoIdFrom(String(args.link ?? ''));
    if (!id) return JSON.stringify({ hata: 'Bu bir YouTube linkine benzemiyor.' });
    progress('video kontrol ediliyor');
    const r = await checkVideo(id).catch(() => ({ hata: 'Video kontrol edilemedi.' }));
    return JSON.stringify(r);
  }
  if (name === 'ev_kontrol') {
    const cihaz = String(args.cihaz ?? '');
    const ids: DeviceId[] = cihaz === 'tum_isiklar' ? ['salon_isik', 'calisma_isik'] : cihaz === 'hepsi' ? [] : [cihaz as DeviceId];
    if (cihaz === 'hepsi' || args.islem === 'durum') {
      const all = homeState().devices;
      return JSON.stringify({ mod: homeMode(), cihazlar: cihaz === 'hepsi' ? all : all.filter(d => ids.includes(d.id)) });
    }
    const out = ids.map(id => {
      const r = control(id, args);
      return 'hata' in r ? { cihaz: id, hata: r.hata } : { cihaz: r.cihaz.ad, sonuc: r.ozet };
    });
    progress(out.map(o => ('hata' in o ? `${o.cihaz}: ${o.hata}` : `${o.cihaz}: ${o.sonuc}`)).join(' · '));
    return JSON.stringify({ mod: homeMode(), sonuclar: out });
  }
  if (name === 'kitaplik_ekle') {
    const r: any = addBook(String(args.kitap ?? ''), args.yazar ? String(args.yazar) : null);
    progress('hata' in r ? `kitaplık: ${r.hata}` : r.yeni ? `kitaplığa eklendi: ${r.kitap.ad}` : `zaten kitaplıkta: ${r.kitap.ad}`);
    if ('hata' in r) return JSON.stringify(r);
    const dolduruluyor = !r.kitap.jarvis;
    if (dolduruluyor) fillInBackground(r.kitap.id);
    return JSON.stringify({ ok: true, kitap: r.kitap.ad, yazar: r.kitap.yazar, yeni: r.yeni, raftaYeri: !!r.kitap.kutu, sayfalarDolduruluyor: dolduruluyor });
  }
  if (name === 'kitap_oner') {
    const ruh = String(args.ruh_hali ?? '').trim() || 'belirtilmedi';
    progress('kitaplıktan öneri seçiliyor');
    const r = await ruhHalineOner(ruh, Math.min(3, Math.max(1, Number(args.adet) || 1)));
    progress(r.oneriler.length ? `önerildi: ${r.oneriler.map(o => o.ad).join(', ')}` : 'öneri yok');
    return JSON.stringify({ ...r, bilgi: r.oneriler.some(o => o.rafta) ? 'El Kontrolü açıksa ilk kitap raftan çıkıyor.' : undefined });
  }
  if (name === 'okuma_tarzi') {
    progress('okuma tarzı analiz ediliyor');
    const r = await tarzaGoreOner(Math.min(8, Math.max(3, Number(args.adet) || 5)));
    progress(`${r.oneriler.length} kitap Open Library'de doğrulandı${r.elenen ? ` · ${r.elenen} öneri doğrulanamadığı için atıldı` : ''}`);
    return JSON.stringify({ profil: r.profil, tarz_ozeti: r.ozet, oneriler: r.oneriler.map(({ kapak, olKey, ...o }) => o), bilgi: 'Öneriler Kitaplığım → Öneriler sekmesinde kapaklarıyla duruyor; oradan okunacaklara eklenebilir.' });
  }
  if (name === 'yasam_izi_tara') {
    const out = yasamIziTara(args);
    progress(out.includes('"hata"') ? 'yaşam izi taraması: laboratuvar kapalı ya da cisim yok' : `yaşam izi taraması: ${args.hedef}`);
    return out;
  }
  if (name === 'bekci') {
    progress(args.istek === 'tiklasaydim' ? 'bekçi: sandbox bulguları' : 'bekçi: mesaj analiz ediliyor');
    const out = await bekciArac(args);
    progress(out.includes('"hata"') ? `bekçi: ${JSON.parse(out).hata}` : `bekçi: ${JSON.parse(out).seviye ?? 'cevap hazır'}`);
    return out;
  }
  if (name === 'gokyuzu') {
    const out = gokyuzuArac(args);
    progress(out.includes('"hata"') ? `gökyüzü: ${JSON.parse(out).hata}` : `gökyüzü: ${args.istek}${args.ad ? ` · ${args.ad}` : ''}`);
    return out;
  }
  if (name === 'kitaplik_doldur') {
    const f: any = findBook(String(args.kitap ?? ''));
    if ('hata' in f) return JSON.stringify(f);
    fillInBackground(f.kitap.id);
    progress(`${f.kitap.ad}: sayfalar dolduruluyor`);
    return JSON.stringify({ ok: true, kitap: f.kitap.ad, sayfalarDolduruluyor: true });
  }
  if (name === 'kitaplik_not_ekle') {
    const r: any = addBookNote(String(args.kitap ?? ''), String(args.metin ?? ''), args.tur === 'alinti' ? 'alinti' : 'not', args.yazar ? String(args.yazar) : undefined);
    progress(r.hata ? `kitaplık: ${r.hata}` : `${r.kitap}: ${r.tur === 'alinti' ? 'alıntı' : 'not'} eklendi`);
    console.log(`[kitaplık] ${r.hata ? `not eklenemedi: ${r.hata}` : `${r.kitap} · ${r.tur} eklendi`}`);
    return JSON.stringify(r);
  }
  if (name === 'kitaplik_durum') {
    const r: any = setBookStatus(String(args.kitap ?? ''), args);
    progress(r.hata ? `kitaplık: ${r.hata}` : `${r.kitap}: ${r.durum}${r.sayfa ? `, s. ${r.sayfa}` : ''}`);
    return JSON.stringify(r);
  }
  if (name === 'hafiza_ekle') {
    const item = addMemory(String(args.not ?? ''));
    progress(item ? `hafızaya eklendi: ${item.text}` : 'not zaten hafızada');
    console.log(`[hafıza] ${item ? `eklendi [${item.id}] ${item.text}` : 'eklenmedi (boş ya da tekrar)'}`);
    return JSON.stringify(item ? { ok: true, id: item.id } : { ok: false, sebep: 'boş ya da zaten var' });
  }
  if (name === 'hafiza_sil') {
    const item = removeMemory(String(args.id ?? ''));
    progress(item ? `hafızadan silindi: ${item.text}` : 'not bulunamadı');
    console.log(`[hafıza] ${item ? `silindi [${item.id}] ${item.text}` : `silinemedi: ${args.id}`}`);
    return JSON.stringify(item ? { ok: true } : { ok: false, sebep: 'bu kimlikte not yok' });
  }
  if (['uygulama_ac', 'masaustu_pencere', 'masaustu_girdi', 'ekran_incele', 'dosya_yonet', 'sistem_yonet', 'masaustu_iletisim', 'islem_onayla'].includes(name)) {
    const url = process.env.JARVIS_ACTIONS_URL;
    const control = process.env.JARVIS_ACTIONS_TOKEN;
    if (!url || !control) {
      return JSON.stringify({ ok: false, error: 'Masaüstü kontrol köprüsü aktif değil (yalnızca Windows masaüstü uygulamasında çalışır).' });
    }
    progress(`masaüstü: ${name}${args.islem ? ` · ${args.islem}` : ''}`);
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Jarvis-Control': control },
        body: JSON.stringify({ structured: { tool: name, args } }),
        signal: AbortSignal.timeout(45_000),
      });
      const data: any = await response.json().catch(() => ({ ok: false, message: 'Geçersiz yanıt' }));
      if (data?.message) progress(String(data.message).slice(0, 80));
      return JSON.stringify(data);
    } catch (error: any) {
      return JSON.stringify({ ok: false, error: `Masaüstü köprüsü hatası: ${error?.message || error}` });
    }
  }
  return JSON.stringify({ error: `Bilinmeyen araç: ${name}` });
}
