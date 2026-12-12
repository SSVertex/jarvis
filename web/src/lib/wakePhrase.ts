/** Türkçe harfleri sadeleştirir ve noktalama işaretlerini boşluğa çevirir. */
export function fold(s: string): string {
  return s
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşüâîû]/g, c => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' })[c] ?? c)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// STT bazen Jarvis'i yaklaşık Türkçe yazımlarla verir.
const NAME = /\b(jarvis|carvis|cervis|jervis|carviz|jarviz|cerviz|cerwis)\b/;
// "uyan Jarvis", "Jarvis uyan", "uyansana", "uyandır Jarvis" ve yakın STT çıktıları.
const WAKE = /\b(uyan(sana|in)?|uyandir(sana)?|uyar)\b/;

/**
 * Strict modda ("yalnızca ses") hem uyanma fiili hem Jarvis adı gerekir.
 * Alkıştan sonraki kısa pencerede çift alkış niyeti doğruladığından fiil tek başına yeterlidir.
 */
export function isWakePhrase(text: string, strict: boolean): boolean {
  const t = fold(text);
  if (!WAKE.test(t)) return false;
  return !strict || NAME.test(t);
}
