export interface ServerConfig {
  port: number;
  host: string;
  /** socket.io ve HTTP için izin verilen kaynaklar. */
  corsOrigins: string[];
  /** Bağlantısı kopan oyuncunun geri dönmesi için beklenen süre. Lobide sonra odadan çıkarılır, maçta elenir. */
  disconnectGraceMs: number;
  /** Bağlı kimse kalmayan oda bu süre sonra silinir. */
  roomIdleMs: number;
  /** Kayıtsız (odasız) oturumların ömrü. */
  sessionIdleMs: number;
  /** Aynı anda en fazla oda sayısı (bellek koruması). */
  maxRooms: number;
  /** Soket başına: `rateLimitWindowMs` içinde en fazla `rateLimitMax` istek. */
  rateLimitMax: number;
  rateLimitWindowMs: number;
  /** Yalnızca testler için: tüm süreleri (hamle süresi dahil) bu katsayıyla çarpar. */
  timeScale: number;
  log: boolean;
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} geçerli bir sayı olmalı: ${raw}`);
  return value;
}

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const origins = (process.env.CORS_ORIGINS ?? "https://sidarkincal.github.io,http://localhost:8080,http://127.0.0.1:8080")
    .split(",").map((s) => s.trim()).filter(Boolean);
  return {
    port: num("PORT", 3000),
    host: process.env.HOST ?? "0.0.0.0",
    corsOrigins: origins,
    disconnectGraceMs: num("DISCONNECT_GRACE_MS", 30_000),
    roomIdleMs: num("ROOM_IDLE_MS", 10 * 60_000),
    sessionIdleMs: num("SESSION_IDLE_MS", 30 * 60_000),
    maxRooms: num("MAX_ROOMS", 1000),
    rateLimitMax: num("RATE_LIMIT_MAX", 20),
    rateLimitWindowMs: num("RATE_LIMIT_WINDOW_MS", 5_000),
    timeScale: num("TIME_SCALE", 1),
    log: process.env.LOG !== "0",
    ...overrides,
  };
}

export const CONFIG = Symbol("CONFIG");
export const DICTIONARY = Symbol("DICTIONARY");
export const RNG = Symbol("RNG");
