import type { Dictionary } from "./dictionary.js";
import { makeError, type GameError } from "./errors.js";
import { normalizeWord } from "./normalize.js";
import { pick, type Rng } from "./rng.js";
import { changedIndex, neighbors, validateWord } from "./rules.js";

export type WordLength = 3 | 4 | 5 | 6;
export type TurnSeconds = 0 | 15 | 30 | 60;
export type StartMode = "random" | "pick";

export interface GameSettings {
  length: WordLength;
  /** 0 = süresiz. */
  turnSeconds: TurnSeconds;
  hintsPerPlayer: number;
  startMode: StartMode;
}

/** Rastgele başlangıç kelimesinin en az kaç komşusu olmalı (tarayıcı sürümüyle aynı). */
export const MIN_START_OPTIONS: Record<WordLength, number> = { 3: 8, 4: 6, 5: 5, 6: 4 };
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
/** Maç sonunda "yazabilirdin" listesinde gösterilecek en fazla kelime. */
export const MISSED_LIMIT = 12;

export type EliminationReason = "stuck" | "timeout" | "quit" | "disconnect";

export interface PlayerState {
  id: string;
  name: string;
  alive: boolean;
  hintsLeft: number;
  hintsUsed: number;
}

export type ChainEntry =
  | { kind: "word"; word: string; by: string | null; changed: number }
  | { kind: "elimination"; playerId: string; reason: EliminationReason; by: string | null; word: string | null };

export interface Elimination {
  playerId: string;
  reason: EliminationReason;
  /** Kilitleyen oyuncu (yalnızca stuck). */
  by: string | null;
  /** Elenme anındaki kelime. */
  word: string | null;
  /** O kelimeden yazılabilecek kelimeler (gizli; yalnızca maç sonunda son elenen için açılır). */
  options: string[];
}

export interface GameState {
  settings: GameSettings;
  players: PlayerState[];
  status: "playing" | "finished";
  turnIndex: number;
  /** Her sıra değişiminde artar; istemci hamleyle birlikte gönderir (eşzamanlılık denetimi). */
  turnId: number;
  round: number;
  currentWord: string | null;
  used: string[];
  chain: ChainEntry[];
  eliminations: Elimination[];
  winnerId: string | null;
  /** O anki sıranın ipucu durumu (gizli). */
  hint: { level: 0 | 1 | 2; position: number; word: string | null };
}

export type GameAction =
  | { type: "play"; playerId: string; turnId: number; word: string }
  | { type: "hint"; playerId: string; turnId: number }
  | { type: "quit"; playerId: string }
  | { type: "disconnect"; playerId: string }
  | { type: "timeout"; turnId: number };

export type GameEvent =
  | { type: "played"; playerId: string; word: string; changed: number }
  | { type: "eliminated"; playerId: string; reason: EliminationReason; by: string | null; word: string | null }
  | { type: "newRound"; round: number; startWord: string | null; pickerId: string | null }
  | { type: "turn"; playerId: string; turnId: number }
  | { type: "finished"; winnerId: string | null }
  /** Yalnızca isteyen oyuncuya gönderilir. */
  | { type: "hint"; playerId: string; level: 1 | 2; position: number; optionCount: number; word?: string };

export type ReduceResult = { ok: true; state: GameState; events: GameEvent[] } | { ok: false; error: GameError };

/* ------------------------------------------------------------------ */

function clone(state: GameState): GameState {
  return structuredClone(state);
}

function currentPlayer(state: GameState): PlayerState {
  return state.players[state.turnIndex]!;
}

function nextAliveIndex(state: GameState, from: number): number {
  const n = state.players.length;
  for (let step = 1; step <= n; step++) {
    const i = (from + step) % n;
    if (state.players[i]!.alive) return i;
  }
  return from;
}

function aliveCount(state: GameState): number {
  return state.players.filter((p) => p.alive).length;
}

/** Rastgele başlangıç: önce yaygın ve bol komşulu kelimeler, yoksa en az bir hamlesi olan herhangi biri. */
export function chooseStartWord(dict: Dictionary, length: WordLength, used: ReadonlySet<string>, rng: Rng): string | null {
  const good = dict.common(length).filter((w) => !used.has(w) && neighbors(dict, w, used).length >= MIN_START_OPTIONS[length]);
  if (good.length) return pick(good, rng);
  const any = dict.words(length).filter((w) => !used.has(w) && neighbors(dict, w, new Set([...used, w])).length > 0);
  return any.length ? pick(any, rng) : null;
}

export function validateSettings(dict: Dictionary, s: GameSettings): GameError | null {
  if (!dict.lengths.includes(s.length)) return makeError("BAD_REQUEST", { field: "length" });
  if (![0, 15, 30, 60].includes(s.turnSeconds)) return makeError("BAD_REQUEST", { field: "turnSeconds" });
  if (!Number.isInteger(s.hintsPerPlayer) || s.hintsPerPlayer < 0 || s.hintsPerPlayer > 5) return makeError("BAD_REQUEST", { field: "hintsPerPlayer" });
  if (s.startMode !== "random" && s.startMode !== "pick") return makeError("BAD_REQUEST", { field: "startMode" });
  return null;
}

export function createGame(
  dict: Dictionary,
  settings: GameSettings,
  players: { id: string; name: string }[],
  rng: Rng,
  firstIndex = 0,
): ReduceResult {
  const bad = validateSettings(dict, settings);
  if (bad) return { ok: false, error: bad };
  if (players.length < MIN_PLAYERS) return { ok: false, error: makeError("NOT_ENOUGH_PLAYERS") };
  if (players.length > MAX_PLAYERS) return { ok: false, error: makeError("ROOM_FULL") };
  const state: GameState = {
    settings: { ...settings },
    players: players.map((p) => ({ id: p.id, name: p.name, alive: true, hintsLeft: settings.hintsPerPlayer, hintsUsed: 0 })),
    status: "playing",
    turnIndex: ((firstIndex % players.length) + players.length) % players.length,
    turnId: 1,
    round: 1,
    currentWord: null,
    used: [],
    chain: [],
    eliminations: [],
    winnerId: null,
    hint: { level: 0, position: -1, word: null },
  };
  const events: GameEvent[] = [];
  let startWord: string | null = null;
  if (settings.startMode === "random") {
    startWord = chooseStartWord(dict, settings.length, new Set(), rng);
    if (startWord) {
      state.currentWord = startWord;
      state.used.push(startWord);
      state.chain.push({ kind: "word", word: startWord, by: null, changed: -1 });
    }
  }
  events.push({ type: "newRound", round: 1, startWord, pickerId: startWord ? null : currentPlayer(state).id });
  events.push({ type: "turn", playerId: currentPlayer(state).id, turnId: state.turnId });
  return { ok: true, state, events };
}

function finish(state: GameState, events: GameEvent[]): void {
  state.status = "finished";
  const alive = state.players.filter((p) => p.alive);
  state.winnerId = alive.length === 1 ? alive[0]!.id : null;
  state.hint = { level: 0, position: -1, word: null };
  events.push({ type: "finished", winnerId: state.winnerId });
}

function advanceTurn(state: GameState, toIndex: number, events: GameEvent[]): void {
  state.turnIndex = toIndex;
  state.turnId += 1;
  state.hint = { level: 0, position: -1, word: null };
  events.push({ type: "turn", playerId: currentPlayer(state).id, turnId: state.turnId });
}

function eliminate(
  dict: Dictionary,
  state: GameState,
  playerId: string,
  reason: EliminationReason,
  by: string | null,
  rng: Rng,
  events: GameEvent[],
): void {
  const index = state.players.findIndex((p) => p.id === playerId);
  const player = state.players[index]!;
  const word = state.currentWord;
  const options = reason !== "stuck" && word ? neighbors(dict, word, new Set(state.used)) : [];
  player.alive = false;
  state.eliminations.push({ playerId, reason, by, word, options });
  state.chain.push({ kind: "elimination", playerId, reason, by, word });
  events.push({ type: "eliminated", playerId, reason, by, word });

  if (aliveCount(state) <= 1) return finish(state, events);

  const wasTurn = state.turnIndex === index;
  if (reason === "stuck") {
    // Kilitlenen oyuncu sıradaydı: yeni tur, sıra bir sonraki oyuncuda.
    const next = nextAliveIndex(state, index);
    state.round += 1;
    state.currentWord = null;
    let startWord: string | null = null;
    if (state.settings.startMode === "random") {
      startWord = chooseStartWord(dict, state.settings.length, new Set(state.used), rng);
      if (!startWord) return finish(state, events);
      state.currentWord = startWord;
      state.used.push(startWord);
      state.chain.push({ kind: "word", word: startWord, by: null, changed: -1 });
    }
    events.push({ type: "newRound", round: state.round, startWord, pickerId: startWord ? null : state.players[next]!.id });
    advanceTurn(state, next, events);
  } else if (wasTurn) {
    advanceTurn(state, nextAliveIndex(state, index), events);
  }
}

export function reduce(dict: Dictionary, prev: GameState, action: GameAction, rng: Rng): ReduceResult {
  if (prev.status === "finished") return { ok: false, error: makeError("GAME_OVER") };
  const state = clone(prev);
  const events: GameEvent[] = [];

  switch (action.type) {
    case "play": {
      const player = state.players.find((p) => p.id === action.playerId);
      if (!player || !player.alive) return { ok: false, error: makeError("NOT_IN_GAME") };
      if (action.turnId !== state.turnId) return { ok: false, error: makeError("STALE_TURN") };
      if (currentPlayer(state).id !== player.id) return { ok: false, error: makeError("NOT_YOUR_TURN") };
      const word = normalizeWord(action.word);
      const used = new Set(state.used);
      const err = validateWord(dict, word, state.currentWord, state.settings.length, used);
      if (err) return { ok: false, error: err };

      const changed = state.currentWord ? changedIndex(word, state.currentWord) : -1;
      state.currentWord = word;
      state.used.push(word);
      state.chain.push({ kind: "word", word, by: player.id, changed });
      events.push({ type: "played", playerId: player.id, word, changed });
      advanceTurn(state, nextAliveIndex(state, state.turnIndex), events);

      if (neighbors(dict, word, new Set(state.used)).length === 0) {
        eliminate(dict, state, currentPlayer(state).id, "stuck", player.id, rng, events);
      }
      return { ok: true, state, events };
    }

    case "hint": {
      const player = state.players.find((p) => p.id === action.playerId);
      if (!player || !player.alive) return { ok: false, error: makeError("NOT_IN_GAME") };
      if (action.turnId !== state.turnId) return { ok: false, error: makeError("STALE_TURN") };
      if (currentPlayer(state).id !== player.id) return { ok: false, error: makeError("NOT_YOUR_TURN") };
      if (!state.currentWord) return { ok: false, error: makeError("NO_WORD_YET") };
      if (player.hintsLeft <= 0) return { ok: false, error: makeError("NO_HINTS") };
      if (state.hint.level >= 2) return { ok: false, error: makeError("HINT_LIMIT") };
      const current = state.currentWord;
      const options = neighbors(dict, current, new Set(state.used));
      player.hintsLeft -= 1;
      player.hintsUsed += 1;
      if (state.hint.level === 0) {
        const byPos = [...current].map((_, i) => options.filter((o) => [...o][i] !== [...current][i]));
        let best = 0;
        byPos.forEach((list, i) => { if (list.length > byPos[best]!.length) best = i; });
        state.hint = { level: 1, position: best, word: pick(byPos[best]!, rng) };
        events.push({ type: "hint", playerId: player.id, level: 1, position: best, optionCount: byPos[best]!.length });
      } else {
        state.hint = { ...state.hint, level: 2 };
        events.push({ type: "hint", playerId: player.id, level: 2, position: state.hint.position, optionCount: 1, word: state.hint.word! });
      }
      return { ok: true, state, events };
    }

    case "quit":
    case "disconnect": {
      const player = state.players.find((p) => p.id === action.playerId);
      if (!player || !player.alive) return { ok: false, error: makeError("NOT_IN_GAME") };
      eliminate(dict, state, player.id, action.type, null, rng, events);
      return { ok: true, state, events };
    }

    case "timeout": {
      if (action.turnId !== state.turnId) return { ok: false, error: makeError("STALE_TURN") };
      eliminate(dict, state, currentPlayer(state).id, "timeout", null, rng, events);
      return { ok: true, state, events };
    }
  }
}

/* ------------------------- görünür durum ------------------------- */

export interface MissedWords {
  playerId: string;
  reason: EliminationReason;
  word: string;
  total: number;
  /** Yaygın kelimeler önce, en fazla MISSED_LIMIT tane. */
  options: string[];
}

export interface PublicGame {
  status: GameState["status"];
  settings: GameSettings;
  round: number;
  turnId: number;
  turnPlayerId: string | null;
  currentWord: string | null;
  players: PlayerState[];
  chain: ChainEntry[];
  eliminations: Omit<Elimination, "options">[];
  winnerId: string | null;
  /** Yalnızca maç bittiğinde ve yalnızca son elenen oyuncu için. */
  missed: MissedWords | null;
}

/** Tüm oyunculara gönderilebilecek durum: ipucu kelimesi ve elenenlerin seçenekleri gizlenir. */
export function publicGame(dict: Dictionary, state: GameState): PublicGame {
  let missed: MissedWords | null = null;
  const last = state.eliminations[state.eliminations.length - 1];
  if (state.status === "finished" && last && last.word) {
    const sorted = [...last.options].sort(
      (a, b) => Number(dict.isCommon(b)) - Number(dict.isCommon(a)) || a.localeCompare(b, "tr"),
    );
    missed = { playerId: last.playerId, reason: last.reason, word: last.word, total: last.options.length, options: sorted.slice(0, MISSED_LIMIT) };
  }
  return {
    status: state.status,
    settings: { ...state.settings },
    round: state.round,
    turnId: state.turnId,
    turnPlayerId: state.status === "playing" ? currentPlayer(state).id : null,
    currentWord: state.currentWord,
    players: state.players.map((p) => ({ ...p })),
    chain: state.chain.map((c) => ({ ...c })),
    eliminations: state.eliminations.map(({ options: _hidden, ...rest }) => rest),
    winnerId: state.winnerId,
    missed,
  };
}
