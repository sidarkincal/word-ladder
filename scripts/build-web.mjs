// Tarayıcı oyununu derler: web/template.html içindeki __DICT__ yerine sözlüğü gömer ve kökteki index.html'i yazar.
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const template = readFileSync(new URL("web/template.html", root), "utf8");
const dict = readFileSync(new URL("packages/core/data/dict.json", root), "utf8").trim();
if (!template.includes("__DICT__")) throw new Error("web/template.html içinde __DICT__ yok");
writeFileSync(new URL("index.html", root), template.replace("__DICT__", dict));
console.log("index.html yazıldı");
