import { Inject, Injectable } from "@nestjs/common";
import { randomBytes, randomUUID } from "node:crypto";
import { CONFIG, type ServerConfig } from "../config.js";

export interface Session {
  token: string;
  playerId: string;
  /** Şu an bağlı soket (yoksa null). Aynı oturumla yeni soket gelirse eskisi kapatılır. */
  socketId: string | null;
  roomCode: string | null;
  expiry: NodeJS.Timeout | null;
}

/**
 * Misafir oturumları: hesap yok, oyuncu ilk bağlantıda bir anahtar alır ve
 * yeniden bağlanırken bu anahtarla aynı oyuncu olarak döner.
 */
@Injectable()
export class SessionsService {
  private readonly byToken = new Map<string, Session>();
  private readonly byPlayer = new Map<string, Session>();

  constructor(@Inject(CONFIG) private readonly config: ServerConfig) {}

  resume(token: unknown): Session | null {
    if (typeof token !== "string" || token.length > 100) return null;
    const s = this.byToken.get(token) ?? null;
    if (s?.expiry) { clearTimeout(s.expiry); s.expiry = null; }
    return s;
  }

  create(): Session {
    const s: Session = { token: randomBytes(24).toString("base64url"), playerId: randomUUID(), socketId: null, roomCode: null, expiry: null };
    this.byToken.set(s.token, s);
    this.byPlayer.set(s.playerId, s);
    return s;
  }

  get(playerId: string): Session | undefined {
    return this.byPlayer.get(playerId);
  }

  /** Bağlantı koptu ve oyuncu bir odada değilse oturum bir süre sonra silinir. */
  scheduleExpiry(s: Session): void {
    if (s.expiry) clearTimeout(s.expiry);
    s.expiry = setTimeout(() => {
      if (s.socketId || s.roomCode) return;
      this.byToken.delete(s.token);
      this.byPlayer.delete(s.playerId);
    }, this.config.sessionIdleMs * this.config.timeScale);
    s.expiry.unref();
  }

  count(): number {
    return this.byToken.size;
  }

  dispose(): void {
    for (const s of this.byToken.values()) if (s.expiry) clearTimeout(s.expiry);
  }
}
