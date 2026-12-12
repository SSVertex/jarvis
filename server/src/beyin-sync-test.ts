// `npm run test:beyin-sync`: iki ayar sekmesi aynı sonucu yazsın.
// Beyin sekmesinden kayıt → .env de güncellenir; Anahtarlar sekmesinden kayıt → beyin.json da güncellenir.
// Ağ isteği yok; gerçek .env ve beyin.json dosyalarına dokunulmaz (geçici klasör kullanılır).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beyin-sync-'));
const envFile = path.join(dir, '.env');
const brainFile = path.join(dir, 'beyin.json');
process.env.JARVIS_ENV_FILE = envFile;
process.env.BEYIN_DOSYA = brainFile;
for (const k of ['AI_PROVIDER', 'AI_API_KEY', 'AI_BASE_URL', 'ABACUS_API_KEY', 'CHAT_MODEL', 'VISION_MODEL', 'STT_MODEL', 'MOCK'])
  delete process.env[k];

fs.writeFileSync(envFile, '# başlangıç\n');

const R = await import('./routellm.js');
const F = await import('./envFile.js');

let ok = 0, fail = 0;
const t = (ad: string, kosul: unknown, ayrinti?: unknown) => {
  if (kosul) { ok++; console.log(`✓ ${ad}`); } else { fail++; console.log(`✗ ${ad}`, ayrinti ?? ''); }
};
const env = () => F.envDegerleriOku(envFile);
const beyin = () => JSON.parse(fs.readFileSync(brainFile, 'utf8'));

// ---------------------------------------------------------------- 1) Beyin sekmesi
R.beyinKaydet({ saglayici: 'gemini', anahtar: 'anahtar-1', modeller: { chat: 'gemini-3.5-flash-lite' } });
R.beyinEnvYaz();
const e1 = env(), b1 = beyin();
t('Beyin sekmesi: .env sağlayıcıyı aldı', e1.AI_PROVIDER === 'gemini', e1.AI_PROVIDER);
t('Beyin sekmesi: .env anahtarı aldı', e1.AI_API_KEY === 'anahtar-1', e1.AI_API_KEY);
t('Beyin sekmesi: .env modeli aldı', e1.CHAT_MODEL === 'gemini-3.5-flash-lite', e1.CHAT_MODEL);
t('Beyin sekmesi: beyin.json aynı anahtarda', b1.anahtar === 'anahtar-1' && b1.saglayici === 'gemini', b1);

// ---------------------------------------------------------------- 2) Anahtarlar sekmesi
F.envDegerleriYaz({ AI_PROVIDER: 'gemini', AI_API_KEY: 'anahtar-2' }, envFile);
const eslesti = R.beyinEnvdenEsitle();
const e2 = env(), b2 = beyin();
t('Anahtarlar sekmesi: eşitleme yapıldı', eslesti === true);
t('Anahtarlar sekmesi: beyin.json yeni anahtarı aldı', b2.anahtar === 'anahtar-2', b2.anahtar);
t('Anahtarlar sekmesi: çalışan beyin hemen yeni anahtarda', R.API_KEY === 'anahtar-2' && R.KAYNAK === 'dosya', { API_KEY: R.API_KEY, KAYNAK: R.KAYNAK });

// ---------------------------------------------------------------- 3) İki dosya hiç çelişmez
t('İki dosya aynı sağlayıcıda', b2.saglayici === e2.AI_PROVIDER, { dosya: b2.saglayici, env: e2.AI_PROVIDER });
t('İki dosya aynı anahtarda', b2.anahtar === e2.AI_API_KEY, { dosya: b2.anahtar, env: e2.AI_API_KEY });
t('İki dosya aynı modelde', b2.modeller?.chat === e2.CHAT_MODEL, { dosya: b2.modeller?.chat, env: e2.CHAT_MODEL });

// ---------------------------------------------------------------- 4) Anahtar yokken dosya silinmez
F.envDegerleriYaz({ AI_API_KEY: '' }, envFile);
t('Anahtar yoksa eşitleme dosyaya dokunmaz', R.beyinEnvdenEsitle() === false && beyin().anahtar === 'anahtar-2', beyin().anahtar);

// ---------------------------------------------------------------- 5) Elle .env düzenlemesi de kazanır
const eski = { ...beyin(), guncellendi: '2020-01-01T00:00:00.000Z' };
fs.writeFileSync(brainFile, JSON.stringify(eski));
F.envDegerleriYaz({ AI_PROVIDER: 'gemini', AI_API_KEY: 'elle-anahtar' }, envFile);
const ileri = new Date(Date.now() + 5000);
fs.utimesSync(envFile, ileri, ileri);
process.env.AI_API_KEY = 'elle-anahtar';
R.beyinYukle();
t('Elle düzenlenen .env eski kayıtlı anahtarı ezer', R.API_KEY === 'elle-anahtar' && R.KAYNAK === 'env', { API_KEY: R.API_KEY, KAYNAK: R.KAYNAK });

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${ok} test geçti${fail ? `, ${fail} BAŞARISIZ` : ''}.`);
process.exit(fail ? 1 : 0);
