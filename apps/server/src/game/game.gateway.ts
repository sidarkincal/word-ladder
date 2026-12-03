import { Inject, Logger } from "@nestjs/common";
import {
  ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway, WebSocketServer,
  type OnGatewayConnection, type OnGatewayDisconnect, type OnGatewayInit,
} from "@nestjs/websockets";
import type { Server, Socket } from "socket.io";
import {
  makeError, PROTOCOL_VERSION,
  type Ack, type ClientToServerEvents, type HintResult, type RoomSnapshot, type ServerToClientEvents,
} from "@word-ladder/core";
import { CONFIG, type ServerConfig } from "../config.js";
import { CreateRoomDto, EmptyDto, HintDto, JoinRoomDto, parseDto, PlayDto, UpdateSettingsDto } from "./dto.js";
import { RoomsService } from "./rooms.service.js";
import { SessionsService } from "./sessions.service.js";

type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, { playerId?: string }>;
type GameServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, { playerId?: string }>;

/**
 * socket.io uç noktası. Her istek "ack" ile `{ ok, data | error }` döner.
 * Oda durumu değiştiğinde odadaki herkese `room:state` yayınlanır.
 */
@WebSocketGateway()
export class GameGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server: GameServer;
  private readonly logger = new Logger("Gateway");
  private readonly buckets = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly rooms: RoomsService,
    private readonly sessions: SessionsService,
    @Inject(CONFIG) private readonly config: ServerConfig,
  ) {}

  afterInit(): void {
    this.rooms.setListener({
      changed: (code, snapshot) => { this.server.to(code).emit("room:state", snapshot); },
      removed: (playerId, code, reason) => {
        const socket = this.socketOf(playerId);
        if (!socket) return;
        void socket.leave(code);
        if (reason !== "left") socket.emit("room:closed", { code, reason });
      },
    });
  }

  private socketOf(playerId: string): GameSocket | undefined {
    const id = this.sessions.get(playerId)?.socketId;
    return id ? (this.server.sockets.sockets.get(id) as GameSocket | undefined) : undefined;
  }

  async handleConnection(client: GameSocket): Promise<void> {
    const auth = (client.handshake.auth ?? {}) as { protocol?: unknown; token?: unknown };
    if (auth.protocol !== PROTOCOL_VERSION) {
      client.emit("error", makeError("PROTOCOL_MISMATCH", { server: PROTOCOL_VERSION }));
      client.disconnect(true);
      return;
    }
    const session = this.sessions.resume(auth.token) ?? this.sessions.create();
    if (session.socketId && session.socketId !== client.id) {
      const old = this.server.sockets.sockets.get(session.socketId) as GameSocket | undefined;
      old?.emit("error", makeError("SESSION_REPLACED"));
      old?.disconnect(true);
    }
    session.socketId = client.id;
    client.data.playerId = session.playerId;
    client.emit("session", { token: session.token, playerId: session.playerId, roomCode: session.roomCode });
    if (session.roomCode) {
      await client.join(session.roomCode);
      const snap = await this.rooms.connected(session.playerId);
      if (snap) client.emit("room:state", snap);
      else await client.leave(session.roomCode);
    }
  }

  async handleDisconnect(client: GameSocket): Promise<void> {
    this.buckets.delete(client.id);
    const playerId = client.data.playerId;
    if (!playerId) return;
    const session = this.sessions.get(playerId);
    if (!session || session.socketId !== client.id) return; // yerine yeni soket geçmiş
    session.socketId = null;
    if (session.roomCode) await this.rooms.disconnected(playerId);
    else this.sessions.scheduleExpiry(session);
  }

  /** Soket başına sabit pencereli hız sınırı. */
  private allow(client: GameSocket): boolean {
    const now = Date.now();
    const b = this.buckets.get(client.id);
    if (!b || now - b.start >= this.config.rateLimitWindowMs) {
      this.buckets.set(client.id, { start: now, count: 1 });
      return true;
    }
    b.count += 1;
    return b.count <= this.config.rateLimitMax;
  }

  private async handle<D extends object, T>(
    client: GameSocket, dto: new () => D, body: unknown, fn: (playerId: string, data: D) => Promise<Ack<T>>,
  ): Promise<Ack<T>> {
    if (!this.allow(client)) return { ok: false, error: makeError("RATE_LIMITED") };
    const playerId = client.data.playerId;
    if (!playerId) return { ok: false, error: makeError("BAD_REQUEST") };
    const parsed = parseDto(dto, body);
    if (!parsed.ok) return parsed;
    try {
      return await fn(playerId, parsed.data);
    } catch (e) {
      this.logger.error(e instanceof Error ? e.stack ?? e.message : String(e));
      return { ok: false, error: makeError("INTERNAL") };
    }
  }

  @SubscribeMessage("room:create")
  create(@ConnectedSocket() c: GameSocket, @MessageBody() body: unknown): Promise<Ack<RoomSnapshot>> {
    return this.handle(c, CreateRoomDto, body, async (pid, d) => {
      const r = await this.rooms.create(pid, d.name, d.maxPlayers, { ...d.settings });
      if (r.ok) await c.join(r.data.code);
      return r;
    });
  }

  @SubscribeMessage("room:join")
  join(@ConnectedSocket() c: GameSocket, @MessageBody() body: unknown): Promise<Ack<RoomSnapshot>> {
    return this.handle(c, JoinRoomDto, body, async (pid, d) => {
      // Önce yayın kanalına katıl ki katılma anından sonraki hiçbir değişiklik kaçmasın.
      await c.join(d.code);
      const r = await this.rooms.join(pid, d.code, d.name);
      if (!r.ok && this.sessions.get(pid)?.roomCode !== d.code) await c.leave(d.code);
      return r;
    });
  }

  @SubscribeMessage("room:leave")
  leave(@ConnectedSocket() c: GameSocket, @MessageBody() body: unknown): Promise<Ack<null>> {
    return this.handle(c, EmptyDto, body, (pid) => this.rooms.leave(pid));
  }

  @SubscribeMessage("room:settings")
  settings(@ConnectedSocket() c: GameSocket, @MessageBody() body: unknown): Promise<Ack<RoomSnapshot>> {
    return this.handle(c, UpdateSettingsDto, body, (pid, d) => {
      // Sınıf alanları gönderilmeyen ayarları `undefined` olarak taşır; mevcut ayarları ezmesinler.
      const defined = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
      return this.rooms.updateSettings(pid, { maxPlayers: d.maxPlayers, settings: d.settings ? defined(d.settings) : undefined });
    });
  }

  @SubscribeMessage("game:start")
  start(@ConnectedSocket() c: GameSocket, @MessageBody() body: unknown): Promise<Ack<RoomSnapshot>> {
    return this.handle(c, EmptyDto, body, (pid) => this.rooms.start(pid));
  }

  @SubscribeMessage("game:rematch")
  rematch(@ConnectedSocket() c: GameSocket, @MessageBody() body: unknown): Promise<Ack<RoomSnapshot>> {
    return this.handle(c, EmptyDto, body, (pid) => this.rooms.rematch(pid));
  }

  @SubscribeMessage("move:play")
  play(@ConnectedSocket() c: GameSocket, @MessageBody() body: unknown): Promise<Ack<RoomSnapshot>> {
    return this.handle(c, PlayDto, body, (pid, d) => this.rooms.play(pid, d.turnId, d.word, d.clientMoveId));
  }

  @SubscribeMessage("move:hint")
  hint(@ConnectedSocket() c: GameSocket, @MessageBody() body: unknown): Promise<Ack<HintResult>> {
    return this.handle(c, HintDto, body, (pid, d) => this.rooms.hint(pid, d.turnId));
  }

  @SubscribeMessage("move:quit")
  quit(@ConnectedSocket() c: GameSocket, @MessageBody() body: unknown): Promise<Ack<RoomSnapshot>> {
    return this.handle(c, EmptyDto, body, (pid) => this.rooms.quit(pid));
  }
}
