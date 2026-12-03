/** Türkçe alfabe (29 harf). Kelime komşuları bu harflerle üretilir. */
export const ALPHABET = "abcçdefgğhıijklmnoöprsştuüvyz";

/** q, w ve x Türk alfabesinde yok; sözlükte de geçmiyor. */
const LETTERS = /^[abcçdefgğhıijklmnoöprsştuüvyz]+$/;

/**
 * Kullanıcı girdisini sözlükteki biçime getirir: boşlukları atar, Türkçe kurallarla küçültür
 * (I → ı, İ → i) ve şapkalı harfleri sadeleştirir (â → a, î → i, û → u).
 */
export function normalizeWord(input: string): string {
  return input
    .trim()
    .toLocaleLowerCase("tr")
    .replace(/â/g, "a")
    .replace(/î/g, "i")
    .replace(/û/g, "u");
}

/** Yalnızca Türkçe küçük harflerden mi oluşuyor? (normalizeWord sonrası kullanılır) */
export function isTurkishWord(word: string): boolean {
  return LETTERS.test(word);
}

/** Ekranda gösterim için Türkçe büyük harf (i → İ, ı → I). */
export function displayWord(word: string): string {
  return word.toLocaleUpperCase("tr");
}

/** Harf sayısı (Türkçe harflerin hepsi tek UTF-16 birimi, ama yine de kod noktası sayılır). */
export function letterCount(word: string): number {
  return [...word].length;
}
