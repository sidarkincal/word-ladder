import { Inject, Injectable, Logger, type OnModuleDestroy } from "@nestjs/common";
import { randomInt } from "node:crypto";
import {
  createGame, makeError, publicGame, reduce, validateSettings, MAX_PLAYERS, MIN_PLAYERS,
  type Ack, type Dictionary, type GameAction, type GameSettings, type GameState, type HintResult,
  type Rng, type RoomSnapshot, type UpdateSettingsRequest, type ErrorCode,
} from "@word-ladder/core";
import { CONFIG, DICTIONARY, RNG, type ServerConfig } from "../config.js";
import { Mutex } from "./mutex.js";
import { SessionsService } from "./sessions.service.js";

interface Member {
  playerId: string;
  name: string;
  connected: boolean;
}

interface Room {
  code: string;
  hostId: string;
  maxPlayers: number;
  settings: GameSettings;
  /** Katılma sırasına göre. */
  members: Member[];
  game: GameState | null;
  version: number;
  turnDeadline: number | null;
  turnTimer: NodeJS.Timeout | null;
  graceTimers: Map<string, NodeJS.Timeout>;
  idleTimer: NodeJS.Timeout | null;
  /** Tekrar gönderilen hamleler için son yanıtlar: `${playerId}:${clientMoveId}` → yanıt. */
  recentMoves: Map<string, Ack<RoomSnapshot>>;
  lock: Mutex;
  /** Rövanşta ilk sıranın kayması için. */
  starter: number;
  closed: boolean;
}

export interface RoomListener {
  /** Odadaki her değişiklikte (gateway tüm üyelere yayınlar). */
  changed(code: string, snapshot: RoomSnapshot): void;
  /** Oyuncu odadan çıkarıldığında ya da oda kapandığında. */
  removed(playerId: string, code: string, reason: string): void;
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 5;
const RECENT_MOVES_LIMIT = 500;

const ok = <T>(data: T): Ack<T> => ({ ok: true, data });
const fail = <T>(code: ErrorCode, details?: Record<string, unknown>): Ack<T> => ({ ok: false, error: makeError(code, details) });

/**
 * Bellek içi oda yönetimi. Bir odadaki her işlem o odanın kilidinden geçer; oyun kuralları
 * @word-ladder/core içindeki saf `reduce` fonksiyonunda, sunucu yalnızca durumu saklar,
 * süreleri tutar ve değişiklikleri yayınlar.
 */
@Injectable()
export class RoomsService implements OnModuleDestroy {
  private readonly logger = new Logger("Rooms");
  private readonly rooms = new Map<string, Room>();
  private listener: RoomListener = { changed: () => {}, removed: () => {} };

  constructor(
    @Inject(CONFIG) private readonly config: ServerConfig,
    @Inject(DICTIONARY) private readonly dict: Dictionary,
    @Inject(RNG) private readonly rng: Rng,
    private readonly sessions: SessionsService,
  ) {}

  setListener(listener: RoomListener): void {
    this.listener = listener;
  }

  /* --------------------------- yardımcılar --------------------------- */

  private log(message: string): void {
    if (this.config.log) this.logger.log(message);
  }

  private ms(base: number): number {
    return Math.max(1, Math.round(base * this.config.timeScale));
  }

  private status(room: Room): RoomSnapshot["status"] {
    if (!room.game) return "lobby";
    return room.game.status === "finished" ? "finished" : "playing";
  }

  snapshot(room: Room): RoomSnapshot {
    return {
      code: room.code,
      status: this.status(room),
      hostId: room.hostId,
      maxPlayers: room.maxPlayers,
      settings: { ...room.settings },
      members: room.members.map((m) => ({ ...m, isHost: m.playerId === room.hostId })),
      game: room.game ? publicGame(this.dict, room.game) : null,
      turnDeadline: room.turnDeadline,
      serverTime: Date.now(),
      version: room.version,
    };
  }

  /** Durum değişti: sürümü artır, yayınla, boşta kalma sayacını güncelle. */
  private changed(room: Room): RoomSnapshot {
    room.version += 1;
    const snap = this.snapshot(room);
    this.listener.changed(room.code, snap);
    this.updateIdle(room);
    return snap;
  }

  private updateIdle(room: Room): void {
    const anyone = room.members.some((m) => m.connected);
    if (anyone) {
      if (room.idleTimer) { clearTimeout(room.idleTimer); room.idleTimer = null; }
      return;
    }
    if (room.idleTimer) return;
    room.idleTimer = setTimeout(() => {
      void room.lock.run(() => {
        if (!room.closed && !room.members.some((m) => m.connected)) this.closeRoom(room, "idle");
      });
    }, this.ms(this.config.roomIdleMs));
    room.idleTimer.unref();
  }

  private closeRoom(room: Room, reason: string): void {
    room.closed = true;
    if (room.turnTimer) clearTimeout(room.turnTimer);
    if (room.idleTimer) clearTimeout(room.idleTimer);
    for (const t of room.graceTimers.values()) clearTimeout(t);
    for (const m of room.members) this.detach(m.playerId, room.code, reason);
    room.members = [];
    this.rooms.delete(room.code);
    this.log(`oda ${room.code} kapandı (${reason})`);
  }

  /** Oturumun oda bağını kopar ve dinleyiciye haber ver. */
  private detach(playerId: string, code: string, reason: string): void {
    const s = this.sessions.get(playerId);
    if (s && s.roomCode === code) {
      s.roomCode = null;
      if (!s.socketId) this.sessions.scheduleExpiry(s);
    }
    this.listener.removed(playerId, code, reason);
  }

  private newCode(): string {
    for (;;) {
      let code = "";
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      if (!this.rooms.has(code)) return code;
    }
  }

  /** Odayı bul ve işlemi odanın kilidi içinde çalıştır. */
  private async withRoom<T>(code: string | null | undefined, fn: (room: Room) => Ack<T> | Promise<Ack<T>>): Promise<Ack<T>> {
    const room = code ? this.rooms.get(code) : undefined;
    if (!room) return fail("ROOM_NOT_FOUND");
    return room.lock.run(() => (room.closed ? fail<T>("ROOM_NOT_FOUND") : fn(room)));
  }

  private roomOf(playerId: string): string | null {
    const code = this.sessions.get(playerId)?.roomCode ?? null;
    if (code && !this.rooms.has(code)) {
      const s = this.sessions.get(playerId)!;
      s.roomCode = null;
      return null;
    }
    return code;
  }

  private member(room: Room, playerId: string): Member | undefined {
    return room.members.find((m) => m.playerId === playerId);
  }

  /** Oyun durumunu uygula: süreyi yeniden kur, bittiyse kaydet, yayınla. */
  private applyGame(room: Room, state: GameState): RoomSnapshot {
    const wasPlaying = room.game?.status === "playing";
    room.game = state;
    this.scheduleTurn(room);
    if (wasPlaying && state.status === "finished") {
      const winner = state.players.find((p) => p.id === state.winnerId);
      this.log(`oda ${room.code} bitti, kazanan: ${winner?.name ?? "yok"}`);
    }
    return this.changed(room);
  }

  private scheduleTurn(room: Room): void {
    if (room.turnTimer) { clearTimeout(room.turnTimer); room.turnTimer = null; }
    const g = room.game;
    if (!g || g.status !== "playing" || g.settings.turnSeconds === 0) { room.turnDeadline = null; return; }
    const delay = this.ms(g.settings.turnSeconds * 1000);
    const turnId = g.turnId;
    room.turnDeadline = Date.now() + delay;
    room.turnTimer = setTimeout(() => {
      void room.lock.run(() => this.timeUp(room, turnId));
    }, delay);
    room.turnTimer.unref();
  }

  /** Süre doldu: sıra hâlâ aynıysa sıradaki oyuncu elenir. */
  private timeUp(room: Room, turnId: number): void {
    if (room.closed || !room.game || room.game.status !== "playing" || room.game.turnId !== turnId) return;
    const r = reduce(this.dict, room.game, { type: "timeout", turnId }, this.rng);
    if (r.ok) this.applyGame(room, r.state);
  }

  private act(room: Room, action: GameAction): Ack<RoomSnapshot> {
    if (!room.game) return fail("NOT_STARTED");
    const r = reduce(this.dict, room.game, action, this.rng);
    if (!r.ok) return { ok: false, error: r.error };
    return ok(this.applyGame(room, r.state));
  }

  private startGame(room: Room): Ack<RoomSnapshot> {
    const players = room.members.filter((m) => m.connected).map((m) => ({ id: m.playerId, name: m.name }));
    if (players.length < MIN_PLAYERS) return fail("NOT_ENOUGH_PLAYERS");
    const r = createGame(this.dict, room.settings, players, this.rng, room.starter);
    if (!r.ok) return { ok: false, error: r.error };
    room.recentMoves.clear();
    this.log(`oda ${room.code} başladı (${players.length} oyuncu, ${room.settings.length} harf)`);
    room.game = null;
    return ok(this.applyGame(room, r.state));
  }

  /** Oyuncuyu odadan çıkar (lobide ya da maç bittiyse; maç sürüyorsa önce elenir). */
  private removeMember(room: Room, playerId: string, reason: string): void {
    const g = room.game;
    if (g && g.status === "playing" && g.players.some((p) => p.id === playerId && p.alive)) {
      const r = reduce(this.dict, g, { type: reason === "left" ? "quit" : "disconnect", playerId }, this.rng);
      if (r.ok) { room.game = r.state; this.scheduleTurn(room); }
    }
    room.members = room.members.filter((m) => m.playerId !== playerId);
    const t = room.graceTimers.get(playerId);
    if (t) { clearTimeout(t); room.graceTimers.delete(playerId); }
    this.detach(playerId, room.code, reason);
    if (room.members.length === 0) { this.closeRoom(room, "empty"); return; }
    if (room.hostId === playerId) room.hostId = (room.members.find((m) => m.connected) ?? room.members[0]!).playerId;
    this.changed(room);
  }

  /* ---------------------------- işlemler ---------------------------- */

  async create(playerId: string, name: string, maxPlayers: number, settings: GameSettings): Promise<Ack<RoomSnapshot>> {
    if (this.roomOf(playerId)) return fail("ALREADY_IN_ROOM");
    if (this.rooms.size >= this.config.maxRooms) return fail("TOO_MANY_ROOMS");
    if (maxPlayers < MIN_PLAYERS || maxPlayers > MAX_PLAYERS) return fail("BAD_REQUEST", { field: "maxPlayers" });
    const bad = validateSettings(this.dict, settings);
    if (bad) return { ok: false, error: bad };
    const room: Room = {
      code: this.newCode(), hostId: playerId, maxPlayers, settings: { ...settings },
      members: [{ playerId, name, connected: true }], game: null, version: 0, turnDeadline: null,
      turnTimer: null, graceTimers: new Map(), idleTimer: null, recentMoves: new Map(), lock: new Mutex(), starter: 0, closed: false,
    };
    this.rooms.set(room.code, room);
    this.sessions.get(playerId)!.roomCode = room.code;
    this.log(`oda ${room.code} kuruldu`);
    return room.lock.run(() => ok(this.changed(room)));
  }

  async join(playerId: string, rawCode: string, name: string): Promise<Ack<RoomSnapshot>> {
    const code = rawCode.toUpperCase();
    const current = this.roomOf(playerId);
    if (current && current !== code) return fail("ALREADY_IN_ROOM");
    return this.withRoom(code, (room) => {
      const existing = this.member(room, playerId);
      if (existing) {
        existing.connected = true;
        return ok(this.changed(room));
      }
      if (this.status(room) !== "lobby") return fail("ALREADY_STARTED");
      if (room.members.length >= room.maxPlayers) return fail("ROOM_FULL");
      room.members.push({ playerId, name, connected: true });
      this.sessions.get(playerId)!.roomCode = room.code;
      return ok(this.changed(room));
    });
  }

  async leave(playerId: string): Promise<Ack<null>> {
    const code = this.roomOf(playerId);
    if (!code) return fail("NOT_IN_ROOM");
    return this.withRoom(code, (room) => {
      if (!this.member(room, playerId)) return fail("NOT_IN_ROOM");
      this.removeMember(room, playerId, "left");
      return ok(null);
    });
  }

  async updateSettings(playerId: string, req: UpdateSettingsRequest): Promise<Ack<RoomSnapshot>> {
    return this.withRoom(this.roomOf(playerId), (room) => {
      if (room.hostId !== playerId) return fail("NOT_HOST");
      if (this.status(room) !== "lobby") return fail("ALREADY_STARTED");
      const settings = { ...room.settings, ...(req.settings ?? {}) } as GameSettings;
      const bad = validateSettings(this.dict, settings);
      if (bad) return { ok: false, error: bad };
      const maxPlayers = req.maxPlayers ?? room.maxPlayers;
      if (maxPlayers < Math.max(MIN_PLAYERS, room.members.length) || maxPlayers > MAX_PLAYERS) return fail("BAD_REQUEST", { field: "maxPlayers" });
      room.settings = settings;
      room.maxPlayers = maxPlayers;
      return ok(this.changed(room));
    });
  }

  async start(playerId: string): Promise<Ack<RoomSnapshot>> {
    return this.withRoom(this.roomOf(playerId), (room) => {
      if (room.hostId !== playerId) return fail("NOT_HOST");
      if (this.status(room) !== "lobby") return fail("ALREADY_STARTED");
      return this.startGame(room);
    });
  }

  async rematch(playerId: string): Promise<Ack<RoomSnapshot>> {
    return this.withRoom(this.roomOf(playerId), (room) => {
      if (room.hostId !== playerId) return fail("NOT_HOST");
      if (this.status(room) !== "finished") return fail("NOT_FINISHED");
      room.starter += 1;
      return this.startGame(room);
    });
  }

  async play(playerId: string, turnId: number, word: string, clientMoveId: string): Promise<Ack<RoomSnapshot>> {
    return this.withRoom(this.roomOf(playerId), (room) => {
      const key = `${playerId}:${clientMoveId}`;
      const seen = room.recentMoves.get(key);
      if (seen) return seen;
      let result: Ack<RoomSnapshot>;
      if (room.game?.status === "playing" && room.turnDeadline !== null && Date.now() >= room.turnDeadline) {
        // Süre dolmuş ama zamanlayıcı henüz çalışmamış: önce süreyi işle, hamleyi reddet.
        this.timeUp(room, room.game.turnId);
        result = fail("STALE_TURN", { reason: "timeout" });
      } else {
        result = this.act(room, { type: "play", playerId, turnId, word });
      }
      room.recentMoves.set(key, result);
      if (room.recentMoves.size > RECENT_MOVES_LIMIT) room.recentMoves.delete(room.recentMoves.keys().next().value!);
      return result;
    });
  }

  async hint(playerId: string, turnId: number): Promise<Ack<HintResult>> {
    return this.withRoom(this.roomOf(playerId), (room) => {
      if (!room.game) return fail("NOT_STARTED");
      const r = reduce(this.dict, room.game, { type: "hint", playerId, turnId }, this.rng);
      if (!r.ok) return { ok: false, error: r.error };
      const e = r.events.find((x) => x.type === "hint");
      room.game = r.state;
      this.changed(room); // hintsLeft herkese açık; ipucunun kendisi yalnızca bu yanıtta
      if (!e || e.type !== "hint") return fail("INTERNAL");
      const me = r.state.players.find((p) => p.id === playerId)!;
      return ok({ level: e.level, position: e.position, optionCount: e.optionCount, ...(e.word ? { word: e.word } : {}), hintsLeft: me.hintsLeft });
    });
  }

  async quit(playerId: string): Promise<Ack<RoomSnapshot>> {
    return this.withRoom(this.roomOf(playerId), (room) => {
      if (this.status(room) !== "playing") return fail("NOT_STARTED");
      return this.act(room, { type: "quit", playerId });
    });
  }

  /** Oyuncu (yeniden) bağlandı. Odadaysa güncel durumu döndürür. */
  async connected(playerId: string): Promise<RoomSnapshot | null> {
    const r = await this.withRoom<RoomSnapshot>(this.roomOf(playerId), (room) => {
      const m = this.member(room, playerId);
      if (!m) return fail("NOT_IN_ROOM");
      const t = room.graceTimers.get(playerId);
      if (t) { clearTimeout(t); room.graceTimers.delete(playerId); }
      m.connected = true;
      return ok(this.changed(room));
    });
    return r.ok ? r.data : null;
  }

  /** Bağlantı koptu: bekleme süresi içinde dönmezse lobiden çıkarılır, maçtaysa elenir. */
  async disconnected(playerId: string): Promise<void> {
    await this.withRoom(this.roomOf(playerId), (room) => {
      const m = this.member(room, playerId);
      if (!m) return fail("NOT_IN_ROOM");
      m.connected = false;
      const old = room.graceTimers.get(playerId);
      if (old) clearTimeout(old);
      const timer = setTimeout(() => {
        void room.lock.run(() => {
          room.graceTimers.delete(playerId);
          const still = this.member(room, playerId);
          if (room.closed || !still || still.connected) return;
          const g = room.game;
          if (g && g.status === "playing") {
            if (g.players.some((p) => p.id === playerId && p.alive)) {
              const r = reduce(this.dict, g, { type: "disconnect", playerId }, this.rng);
              if (r.ok) this.applyGame(room, r.state);
            }
          } else {
            this.removeMember(room, playerId, "disconnected");
          }
        });
      }, this.ms(this.config.disconnectGraceMs));
      timer.unref();
      room.graceTimers.set(playerId, timer);
      return ok(this.changed(room));
    });
  }

  stats(): { rooms: number; playing: number } {
    let playing = 0;
    for (const r of this.rooms.values()) if (this.status(r) === "playing") playing++;
    return { rooms: this.rooms.size, playing };
  }

  onModuleDestroy(): void {
    for (const room of this.rooms.values()) {
      if (room.turnTimer) clearTimeout(room.turnTimer);
      if (room.idleTimer) clearTimeout(room.idleTimer);
      for (const t of room.graceTimers.values()) clearTimeout(t);
    }
    this.rooms.clear();
    this.sessions.dispose();
  }
}
