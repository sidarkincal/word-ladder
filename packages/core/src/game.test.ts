import { test } from "node:test";
import assert from "node:assert/strict";
import { loadDefaultDictionary } from "./node.js";
import {
  createGame, reduce, publicGame, neighbors, validateWord, normalizeWord, mulberry32,
  MIN_START_OPTIONS, type GameSettings, type GameState, type ReduceResult,
} from "./index.js";

const dict = loadDefaultDictionary();
const rng = mulberry32(42);
const P = [{ id: "a", name: "Ece" }, { id: "b", name: "Can" }, { id: "c", name: "Ali" }];
const settings = (over: Partial<GameSettings> = {}): GameSettings => ({ length: 4, turnSeconds: 30, hintsPerPlayer: 2, startMode: "pick", ...over });

function ok(r: ReduceResult): GameState {
  if (!r.ok) assert.fail(`beklenmeyen hata: ${r.error.code} ${r.error.message}`);
  return r.state;
}
function err(r: ReduceResult): string {
  assert.equal(r.ok, false);
  return (r as { ok: false; error: { code: string } }).error.code;
}

test("normalizeWord Türkçe küçültme yapar", () => {
  assert.equal(normalizeWord("  KIRIK "), "kırık");
  assert.equal(normalizeWord("İMAM"), "imam");
  assert.equal(normalizeWord("Kâr"), "kar");
});

test("validateWord hata kodları", () => {
  const used = new Set(["kale"]);
  const code = (w: string, cur: string | null = "kale") => validateWord(dict, w, cur, 4, used)?.code ?? null;
  assert.equal(code(""), "EMPTY_WORD");
  assert.equal(code("kal"), "INVALID_LENGTH");
  assert.equal(code("ka1e"), "INVALID_CHARS");
  assert.equal(code("kale"), "SAME_WORD");
  assert.equal(code("kore"), "MULTI_CHANGE");
  assert.equal(code("kaxe"), "INVALID_CHARS");
  assert.equal(code("kafe"), null);
  assert.equal(validateWord(dict, "kare", "kale", 4, new Set(["kale", "kare"]))?.code, "ALREADY_USED");
  assert.equal(code("kaze"), "NOT_IN_DICTIONARY");
});

test("rastgele başlangıç kelimesi yaygın ve bol komşulu", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const s = ok(createGame(dict, settings({ startMode: "random" }), P, mulberry32(seed)));
    assert.ok(s.currentWord && dict.isCommon(s.currentWord));
    assert.ok(neighbors(dict, s.currentWord!, new Set(s.used)).length >= MIN_START_OPTIONS[4]);
  }
});

test("seçmeli başlangıç: ilk oyuncu kelime seçer, çıkmaz başlangıç reddedilir", () => {
  const s = ok(createGame(dict, settings(), P, rng));
  assert.equal(s.currentWord, null);
  assert.equal(err(reduce(dict, s, { type: "play", playerId: "a", turnId: s.turnId, word: "acve" }, rng)), "DEAD_START");
  const s2 = ok(reduce(dict, s, { type: "play", playerId: "a", turnId: s.turnId, word: "KALE" }, rng));
  assert.equal(s2.currentWord, "kale");
  assert.equal(s2.players[s2.turnIndex]!.id, "b");
  assert.equal(s2.turnId, s.turnId + 1);
});

test("sıra ve turnId denetimi", () => {
  let s = ok(createGame(dict, settings(), P, rng));
  s = ok(reduce(dict, s, { type: "play", playerId: "a", turnId: 1, word: "kale" }, rng));
  assert.equal(err(reduce(dict, s, { type: "play", playerId: "c", turnId: s.turnId, word: "kare" }, rng)), "NOT_YOUR_TURN");
  assert.equal(err(reduce(dict, s, { type: "play", playerId: "b", turnId: 1, word: "kare" }, rng)), "STALE_TURN");
  const before = structuredClone(s);
  ok(reduce(dict, s, { type: "play", playerId: "b", turnId: s.turnId, word: "kare" }, rng));
  assert.deepEqual(s, before, "reduce önceki durumu değiştirmemeli");
});

test("kilit: sıradaki oyuncu elenir, yeni turu bir sonraki oyuncu seçer", () => {
  let s = ok(createGame(dict, settings(), P, rng));
  s = ok(reduce(dict, s, { type: "play", playerId: "a", turnId: s.turnId, word: "abes" }, rng));
  const r = reduce(dict, s, { type: "play", playerId: "b", turnId: s.turnId, word: "ases" }, rng);
  s = ok(r);
  assert.deepEqual(s.players.map((p) => p.alive), [true, true, false]);
  assert.deepEqual(s.eliminations[0], { playerId: "c", reason: "stuck", by: "b", word: "ases", options: [] });
  assert.equal(s.round, 2);
  assert.equal(s.currentWord, null);
  assert.equal(s.players[s.turnIndex]!.id, "a");
  assert.ok(r.ok && r.events.some((e) => e.type === "newRound" && e.pickerId === "a"));
});

test("kilit (rastgele mod): yeni başlangıç kelimesi gelir ve eskiler tekrar kullanılamaz", () => {
  let s = ok(createGame(dict, settings({ startMode: "pick" }), P, rng));
  s.settings.startMode = "random";
  s = ok(reduce(dict, s, { type: "play", playerId: "a", turnId: s.turnId, word: "abes" }, rng));
  s = ok(reduce(dict, s, { type: "play", playerId: "b", turnId: s.turnId, word: "ases" }, rng));
  assert.ok(s.currentWord && !["abes", "ases"].includes(s.currentWord));
  assert.equal(s.players[s.turnIndex]!.id, "a");
});

test("süre dolması: sıradaki elenir; eski turnId ile gelen süre yok sayılır", () => {
  let s = ok(createGame(dict, settings({ startMode: "random" }), P, mulberry32(7)));
  const t = s.turnId;
  s = ok(reduce(dict, s, { type: "timeout", turnId: t }, rng));
  assert.equal(s.players[0]!.alive, false);
  assert.equal(s.players[s.turnIndex]!.id, "b");
  assert.equal(err(reduce(dict, s, { type: "timeout", turnId: t }, rng)), "STALE_TURN");
});

test("sırası olmayan oyuncu pes ederse sıra ve turnId değişmez", () => {
  let s = ok(createGame(dict, settings({ startMode: "random" }), P, mulberry32(3)));
  const t = s.turnId;
  s = ok(reduce(dict, s, { type: "quit", playerId: "c" }, rng));
  assert.equal(s.players[s.turnIndex]!.id, "a");
  assert.equal(s.turnId, t);
  assert.equal(err(reduce(dict, s, { type: "quit", playerId: "c" }, rng)), "NOT_IN_GAME");
});

test("maç sonu: kazanan, yalnızca son elenenin kaçırdığı kelimeler; maç sürerken gizli", () => {
  let s = ok(createGame(dict, settings({ startMode: "random" }), P, mulberry32(9)));
  s = ok(reduce(dict, s, { type: "quit", playerId: "b" }, rng));
  const mid = publicGame(dict, s);
  assert.equal(mid.missed, null);
  assert.ok(!("options" in mid.eliminations[0]!));
  const word = s.currentWord!;
  const expected = neighbors(dict, word, new Set(s.used));
  s = ok(reduce(dict, s, { type: "timeout", turnId: s.turnId }, rng));
  assert.equal(s.status, "finished");
  assert.equal(s.winnerId, "c");
  const pub = publicGame(dict, s);
  assert.equal(pub.missed?.playerId, "a");
  assert.equal(pub.missed?.word, word);
  assert.equal(pub.missed?.total, expected.length);
  assert.ok(pub.missed!.options.length <= 12);
  assert.ok(pub.missed!.options.every((o) => expected.includes(o)));
  assert.equal(err(reduce(dict, s, { type: "quit", playerId: "c" }, rng)), "GAME_OVER");
});

test("ipucu: iki kademe, hak düşer, sıra değişince sıfırlanır, herkese açık durumda görünmez", () => {
  let s = ok(createGame(dict, settings({ startMode: "random", hintsPerPlayer: 3 }), P, mulberry32(11)));
  const r1 = reduce(dict, s, { type: "hint", playerId: "a", turnId: s.turnId }, rng);
  s = ok(r1);
  const h1 = r1.ok ? r1.events.find((e) => e.type === "hint") : undefined;
  assert.ok(h1 && h1.type === "hint" && h1.level === 1 && h1.word === undefined);
  const r2 = reduce(dict, s, { type: "hint", playerId: "a", turnId: s.turnId }, rng);
  s = ok(r2);
  const h2 = r2.ok ? r2.events.find((e) => e.type === "hint") : undefined;
  assert.ok(h2 && h2.type === "hint" && h2.level === 2 && h2.word);
  assert.ok(neighbors(dict, s.currentWord!, new Set(s.used)).includes(h2.word!));
  assert.equal(s.players[0]!.hintsLeft, 1);
  assert.equal(err(reduce(dict, s, { type: "hint", playerId: "a", turnId: s.turnId }, rng)), "HINT_LIMIT");
  assert.equal(err(reduce(dict, s, { type: "hint", playerId: "b", turnId: s.turnId }, rng)), "NOT_YOUR_TURN");
  assert.ok(!JSON.stringify(publicGame(dict, s)).includes('"hint"'));
  s = ok(reduce(dict, s, { type: "play", playerId: "a", turnId: s.turnId, word: h2.word! }, rng));
  assert.equal(s.hint.level, 0);
});

test("ayar doğrulaması", () => {
  assert.equal(err(createGame(dict, settings({ length: 7 as 4 }), P, rng)), "BAD_REQUEST");
  assert.equal(err(createGame(dict, settings({ turnSeconds: 20 as 15 }), P, rng)), "BAD_REQUEST");
  assert.equal(err(createGame(dict, settings(), P.slice(0, 1), rng)), "NOT_ENOUGH_PLAYERS");
});
