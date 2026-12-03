/** data/dict.json biçimi: her uzunluk için boşlukla ayrılmış tüm kelimeler ve yaygın kelimeler. */
export type RawDictionary = Record<string, { all: string; common: string }>;

export interface Dictionary {
  /** Desteklenen kelime uzunlukları (artan sırada). */
  readonly lengths: readonly number[];
  has(word: string): boolean;
  isCommon(word: string): boolean;
  words(length: number): readonly string[];
  common(length: number): readonly string[];
}

export function createDictionary(raw: RawDictionary): Dictionary {
  const all = new Map<number, string[]>();
  const common = new Map<number, string[]>();
  const allSet = new Set<string>();
  const commonSet = new Set<string>();
  for (const [key, value] of Object.entries(raw)) {
    const length = Number(key);
    if (!Number.isInteger(length)) continue;
    const words = value.all.split(" ").filter(Boolean);
    const frequent = value.common.split(" ").filter(Boolean);
    all.set(length, words);
    common.set(length, frequent);
    for (const w of words) allSet.add(w);
    for (const w of frequent) commonSet.add(w);
  }
  const lengths = [...all.keys()].sort((a, b) => a - b);
  return {
    lengths,
    has: (word) => allSet.has(word),
    isCommon: (word) => commonSet.has(word),
    words: (length) => all.get(length) ?? [],
    common: (length) => common.get(length) ?? [],
  };
}
