// Tek istekte gönderilen token bütçesi.
//
// Bazı modeller tek istekte sınırlı token kabul eder: Groq'taki openai/gpt-oss-120b
// "Limit 8000, Requested 12962" diyerek HTTP 413 döndü. Sistem prompt'u (29 KB), araç
// şemaları (34 KB) ve geçmiş birlikte bu sınırı aşıyordu. Burada istek, güvenli bir
// sınırın (5000 token) altına sıkıştırılır: araç açıklamaları kısalır, araç çıktıları
// ve eski mesajlar kırpılır, en son çare sistem prompt'u kısaltılır.

/** İstek başına güvenli token sınırı (model 8000 kabul ediyor; çıktıya da yer kalsın) */
export const TOKEN_BUTCE = 5000;

/**
 * Türkçe metin ve JSON için kaba tahmin: 1 token ≈ 3,2 karakter.
 * Gerçek sayıdan biraz yüksek çıkar; böylece sınırı aşmayız.
 */
export const KARAKTER_ORANI = 3.2;

export const tokenTahmini = (metin: string) => Math.ceil((metin?.length ?? 0) / KARAKTER_ORANI);

/** Tek istekte ~8000 token kabul eden (daha küçük bütçeli) modeller */
const DAR_MODEL = /gpt-oss|llama-?3\.[12]-8b|llama-?3-8b|llama-?2|gemma|phi-[234]|tiny|mini-8b|qwen[^/]*?(0\.5b|1\.5b|3b|7b|8b)/i;

export const darModel = (model: string) => DAR_MODEL.test(model);

export interface Istek {
  messages: any[];
  tools?: any[];
  [k: string]: unknown;
}

export const istekBoyutu = (b: Istek) =>
  tokenTahmini(JSON.stringify(b.messages ?? [])) + tokenTahmini(JSON.stringify(b.tools ?? []));

const kirp = (s: unknown, n: number) => {
  const metin = typeof s === 'string' ? s : String(s ?? '');
  return metin.length > n ? `${metin.slice(0, n).trimEnd()}…` : metin;
};

/** JSON şemasındaki açıklamaları kısaltır; alan 0 ise açıklamalar tamamen atılır */
function semaHafiflet(p: any, alan: number): any {
  if (Array.isArray(p)) return p.map(x => semaHafiflet(x, alan));
  if (!p || typeof p !== 'object') return p;
  const cikti: Record<string, any> = {};
  for (const [k, v] of Object.entries(p)) {
    if (k === 'description') {
      if (alan > 0) cikti[k] = kirp(v, alan);
    } else {
      cikti[k] = semaHafiflet(v, alan);
    }
  }
  return cikti;
}

/** Araç tanımlarını kısaltır (ad, parametre yapısı ve enum'lar korunur) */
export function araclariHafiflet(tools: any[], aciklama = 90, alan = 32): any[] {
  return tools.map(t => {
    const fn = t?.function ?? {};
    return {
      ...t,
      function: {
        ...fn,
        description: kirp(fn.description, aciklama),
        parameters: fn.parameters ? semaHafiflet(fn.parameters, alan) : fn.parameters,
      },
    };
  });
}

/**
 * İsteği bütçeye sığdırır. Sıra: araç şeması → araç çıktısı → eski mesajlar →
 * uzun mesajlar → sistem prompt'u. Sistem ve son kullanıcı mesajı her zaman kalır.
 */
export function istegiSikistir(b: Istek, butce = TOKEN_BUTCE): Istek {
  const cikti: Istek = { ...b, messages: (b.messages ?? []).map(m => ({ ...m })) };
  if (Array.isArray(cikti.tools)) cikti.tools = araclariHafiflet(cikti.tools);
  if (istekBoyutu(cikti) <= butce) return cikti;

  const sistem = () => cikti.messages.find(m => m.role === 'system');
  const digerleri = () => cikti.messages.filter(m => m !== sistem());

  const adimlar: ((o: Istek) => void)[] = [
    o => { for (const m of o.messages) if (m.role === 'tool') m.content = kirp(m.content, 1500); },
    o => { for (const m of o.messages) if (m.role === 'tool') m.content = kirp(m.content, 700); },
    o => { if (Array.isArray(o.tools)) o.tools = araclariHafiflet(o.tools, 60, 20); },
    o => { const s = sistem(); o.messages = [...(s ? [s] : []), ...digerleri().slice(-6)]; },
    o => { for (const m of o.messages) if (m.role !== 'system') m.content = kirp(m.content, 500); },
    o => { const s = sistem(); o.messages = [...(s ? [s] : []), ...digerleri().slice(-4)]; },
    o => { if (Array.isArray(o.tools)) o.tools = araclariHafiflet(o.tools, 40, 0); },
    o => { for (const m of o.messages) if (m.role !== 'system') m.content = kirp(m.content, 260); },
    o => { const s = sistem(); o.messages = [...(s ? [s] : []), ...digerleri().slice(-2)]; },
  ];
  for (const adim of adimlar) {
    adim(cikti);
    if (istekBoyutu(cikti) <= butce) return cikti;
  }

  // Son çare: sistem prompt'unu kalan bütçeye sığdır (JSON şeması başta durur)
  const s = sistem();
  if (s && typeof s.content === 'string') {
    const kalan = butce - istekBoyutu({ messages: cikti.messages.filter(m => m !== s), tools: cikti.tools });
    const hak = Math.max(800, Math.floor(kalan * KARAKTER_ORANI));
    s.content = kirp(s.content, hak);
  }
  return cikti;
}

/** Hata 413/400 ise isteğin sıkıştırılması gerekir mi? */
export const butceHatasi = (status: number, govde: string) =>
  status === 413 ||
  (status === 400 && /token|limit|too (large|long)|maximum context|exceed/i.test(govde));
