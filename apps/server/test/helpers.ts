import { io, type Socket } from "socket.io-client";
import { mulberry32, PROTOCOL_VERSION, type Ack, type GameError, type GameSettings, type RoomSnapshot, type SessionInfo } from "@word-ladder/core";
import { createApp, type RunningApp } from "../src/app.factory.js";
import type { ServerConfig } from "../src/config.js";

export async function startServer(overrides: Partial<ServerConfig> = {}, seed = 1): Promise<RunningApp> {
  return createApp({ port: 0, host: "127.0.0.1", log: false, timeScale: 0.02, ...overrides }, mulberry32(seed));
}

export const settings = (over: Partial<GameSettings> = {}): GameSettings =>
  ({ length: 4, turnSeconds: 0, hintsPerPlayer: 2, startMode: "pick", ...over });

let moveCounter = 0;
export const moveId = () => `m-${Date.now().toString(36)}-${(moveCounter++).toString(36)}-xx`;

/** Test istemcisi: gelen oda durumlarını biriktirir, koşula uyan durumu bekleyebilir. */
export class Client {
  states: RoomSnapshot[] = [];
  errors: GameError[] = [];
  closed: { code: string; reason: string }[] = [];
  session!: SessionInfo;
  private waiters: { pred: (s: RoomSnapshot) => boolean; resolve: (s: RoomSnapshot) => void }[] = [];

  private constructor(public readonly socket: Socket) {
    socket.on("room:state", (s: RoomSnapshot) => {
      this.states.push(s);
      this.waiters = this.waiters.filter((w) => (w.pred(s) ? (w.resolve(s), false) : true));
    });
    socket.on("error", (e: GameError) => this.errors.push(e));
    socket.on("room:closed", (c: { code: string; reason: string }) => this.closed.push(c));
  }

  static connect(url: string, auth: Record<string, unknown> = { protocol: PROTOCOL_VERSION }): Promise<Client> {
    const socket = io(url, { auth, transports: ["websocket"], reconnection: false, forceNew: true });
    const client = new Client(socket);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("session gelmedi")), 3000);
      socket.once("session", (info: SessionInfo) => { clearTimeout(timer); client.session = info; resolve(client); });
      socket.once("connect_error", (e) => { clearTimeout(timer); reject(e); });
    });
  }

  get id(): string { return this.session.playerId; }
  get last(): RoomSnapshot | undefined { return this.states[this.states.length - 1]; }

  send<T = RoomSnapshot>(event: string, body: unknown = {}): Promise<Ack<T>> {
    return this.socket.timeout(3000).emitWithAck(event, body) as Promise<Ack<T>>;
  }

  async must<T = RoomSnapshot>(event: string, body: unknown = {}): Promise<T> {
    const r = await this.send<T>(event, body);
    if (!r.ok) throw new Error(`${event} başarısız: ${r.error.code} ${r.error.message}`);
    return r.data;
  }

  /** Son durum koşula uyuyorsa hemen, yoksa ilk uyan yeni durumla çözülür. */
  waitState(pred: (s: RoomSnapshot) => boolean, timeoutMs = 3000): Promise<RoomSnapshot> {
    const last = this.last;
    if (last && pred(last)) return Promise.resolve(last);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("beklenen durum gelmedi")), timeoutMs);
      this.waiters.push({ pred, resolve: (s) => { clearTimeout(t); resolve(s); } });
    });
  }

  close(): void { this.socket.close(); }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Oda kur, diğerlerini kat, (isteğe bağlı) başlat. */
export async function setupRoom(url: string, names: string[], s: GameSettings = settings(), start = true) {
  const clients: Client[] = [];
  for (const _ of names) clients.push(await Client.connect(url));
  const room = await clients[0]!.must("room:create", { name: names[0], maxPlayers: Math.max(2, names.length), settings: s });
  for (let i = 1; i < names.length; i++) await clients[i]!.must("room:join", { code: room.code, name: names[i] });
  let snap = room;
  if (start) snap = await clients[0]!.must("game:start");
  return { clients, code: room.code, snap };
}
