import type { GameError } from "./errors.js";
import type { GameSettings, PublicGame } from "./game.js";

/**
 * İstemci ile sunucu arasındaki socket.io sözleşmesi.
 * İstemci bağlanırken `auth: { protocol, token?, name? }` gönderir.
 * Sürüm uyuşmazsa sunucu `PROTOCOL_MISMATCH` hatasıyla bağlantıyı kapatır.
 */
export const PROTOCOL_VERSION = 1;

export interface HandshakeAuth {
  protocol: number;
  /** Önceki oturumun anahtarı; aynı oyuncu olarak geri dönmek için. */
  token?: string;
}

/** Her istemci isteği socket.io "ack" ile yanıtlanır. */
export type Ack<T> = { ok: true; data: T } | { ok: false; error: GameError };

export interface RoomMember {
  playerId: string;
  name: string;
  connected: boolean;
  isHost: boolean;
}

export interface RoomSnapshot {
  code: string;
  status: "lobby" | "playing" | "finished";
  hostId: string;
  maxPlayers: number;
  settings: GameSettings;
  members: RoomMember[];
  game: PublicGame | null;
  /** Sıradaki oyuncunun süresinin biteceği an (sunucu saati, ms). Süresizse ya da maç yoksa null. */
  turnDeadline: number | null;
  /** Bu anlık görüntünün üretildiği sunucu saati; istemci saat farkını bununla düzeltir. */
  serverTime: number;
  /** Her değişiklikte artar; istemci eski görüntüleri bununla eleyebilir. */
  version: number;
}

/* ----------------------- istemci → sunucu ----------------------- */

export interface CreateRoomRequest { name: string; maxPlayers: number; settings: GameSettings }
export interface JoinRoomRequest { code: string; name: string }
export interface UpdateSettingsRequest { maxPlayers?: number; settings?: Partial<GameSettings> }
export interface PlayRequest { turnId: number; word: string; clientMoveId: string }
export interface HintRequest { turnId: number }

export interface HintResult { level: 1 | 2; position: number; optionCount: number; word?: string; hintsLeft: number }

export interface ClientToServerEvents {
  "room:create": (req: CreateRoomRequest, ack: (res: Ack<RoomSnapshot>) => void) => void;
  "room:join": (req: JoinRoomRequest, ack: (res: Ack<RoomSnapshot>) => void) => void;
  "room:leave": (req: Record<string, never>, ack: (res: Ack<null>) => void) => void;
  "room:settings": (req: UpdateSettingsRequest, ack: (res: Ack<RoomSnapshot>) => void) => void;
  "game:start": (req: Record<string, never>, ack: (res: Ack<RoomSnapshot>) => void) => void;
  "game:rematch": (req: Record<string, never>, ack: (res: Ack<RoomSnapshot>) => void) => void;
  "move:play": (req: PlayRequest, ack: (res: Ack<RoomSnapshot>) => void) => void;
  "move:hint": (req: HintRequest, ack: (res: Ack<HintResult>) => void) => void;
  "move:quit": (req: Record<string, never>, ack: (res: Ack<RoomSnapshot>) => void) => void;
}

/* ----------------------- sunucu → istemci ----------------------- */

export interface SessionInfo { token: string; playerId: string; roomCode: string | null }

export interface ServerToClientEvents {
  /** Bağlantı kurulunca: oturum anahtarı ve (varsa) dönülen oda. */
  session: (info: SessionInfo) => void;
  /** Odadaki her değişiklikte tüm üyelere. */
  "room:state": (snapshot: RoomSnapshot) => void;
  /** Oyuncu odadan çıkarıldığında ya da oda kapandığında. */
  "room:closed": (info: { code: string; reason: string }) => void;
  /** Bağlantı düzeyinde hata (ör. sürüm uyuşmazlığı) — ardından bağlantı kapanabilir. */
  error: (error: GameError) => void;
}
