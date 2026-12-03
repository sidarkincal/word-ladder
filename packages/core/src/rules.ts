import type { Dictionary } from "./dictionary.js";
import { makeError, type GameError } from "./errors.js";
import { ALPHABET, displayWord, isTurkishWord, letterCount } from "./normalize.js";

/** Bir kelimeden tek harf değiştirerek yapılabilecek, kullanılmamış sözlük kelimeleri. */
export function neighbors(dict: Dictionary, word: string, used: ReadonlySet<string> = new Set()): string[] {
  const out: string[] = [];
  const chars = [...word];
  for (let i = 0; i < chars.length; i++) {
    for (const letter of ALPHABET) {
      if (letter === chars[i]) continue;
      const next = chars.slice(0, i).join("") + letter + chars.slice(i + 1).join("");
      if (dict.has(next) && !used.has(next)) out.push(next);
    }
  }
  return out;
}

/** İki eşit uzunluklu kelimede değişen ilk harfin yeri; aynıysa -1. */
export function changedIndex(a: string, b: string): number {
  const x = [...a], y = [...b];
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return i;
  return -1;
}

function differenceCount(a: string, b: string): number {
  const x = [...a], y = [...b];
  let d = 0;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) d++;
  return d;
}

/**
 * Bir hamlenin kurallara uygunluğu. `word` normalizeWord'den geçmiş olmalı.
 * `current` null ise oynanan kelime yeni turun başlangıç kelimesidir.
 */
export function validateWord(
  dict: Dictionary,
  word: string,
  current: string | null,
  length: number,
  used: ReadonlySet<string>,
): GameError | null {
  if (!word) return makeError("EMPTY_WORD");
  const n = letterCount(word);
  if (n !== length) return makeError("INVALID_LENGTH", { expected: length, actual: n });
  if (!isTurkishWord(word)) return makeError("INVALID_CHARS");
  if (current) {
    const d = differenceCount(word, current);
    if (d === 0) return makeError("SAME_WORD");
    if (d > 1) return makeError("MULTI_CHANGE", { changed: d });
  }
  if (used.has(word)) return makeError("ALREADY_USED", { word: displayWord(word) });
  if (!dict.has(word)) return makeError("NOT_IN_DICTIONARY", { word: displayWord(word) });
  if (!current) {
    const after = new Set(used);
    after.add(word);
    if (neighbors(dict, word, after).length === 0) return makeError("DEAD_START", { word: displayWord(word) });
  }
  return null;
}
