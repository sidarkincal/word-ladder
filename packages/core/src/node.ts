import { readFileSync } from "node:fs";
import { createDictionary, type Dictionary, type RawDictionary } from "./dictionary.js";

let cached: Dictionary | null = null;

/** Paketle gelen data/dict.json'u yükler (Node ortamı için). */
export function loadDefaultDictionary(): Dictionary {
  if (cached) return cached;
  const url = new URL("../data/dict.json", import.meta.url);
  const raw = JSON.parse(readFileSync(url, "utf8")) as RawDictionary;
  cached = createDictionary(raw);
  return cached;
}
