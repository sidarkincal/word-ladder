/** Kural hataları (oyun motoru üretir). */
export type RuleErrorCode =
  | "EMPTY_WORD"
  | "INVALID_LENGTH"
  | "INVALID_CHARS"
  | "SAME_WORD"
  | "MULTI_CHANGE"
  | "ALREADY_USED"
  | "NOT_IN_DICTIONARY"
  | "DEAD_START"
  | "NOT_YOUR_TURN"
  | "STALE_TURN"
  | "NOT_IN_GAME"
  | "GAME_OVER"
  | "NO_WORD_YET"
  | "NO_HINTS"
  | "HINT_LIMIT";

/** Sunucu ve oda hataları. */
export type ServerErrorCode =
  | "BAD_REQUEST"
  | "PROTOCOL_MISMATCH"
  | "RATE_LIMITED"
  | "ROOM_NOT_FOUND"
  | "ROOM_FULL"
  | "ALREADY_IN_ROOM"
  | "NOT_IN_ROOM"
  | "NOT_HOST"
  | "ALREADY_STARTED"
  | "NOT_STARTED"
  | "NOT_FINISHED"
  | "NOT_ENOUGH_PLAYERS"
  | "SESSION_REPLACED"
  | "TOO_MANY_ROOMS"
  | "INTERNAL";

export type ErrorCode = RuleErrorCode | ServerErrorCode;

export interface GameError {
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

const MESSAGES: Record<ErrorCode, (d: Record<string, unknown>) => string> = {
  EMPTY_WORD: () => "Önce bir kelime yaz.",
  INVALID_LENGTH: (d) => `Kelime ${d.expected} harfli olmalı, ${d.actual} harf yazdın.`,
  INVALID_CHARS: () => "Sadece Türkçe harf kullan.",
  SAME_WORD: () => "Aynı kelime. Bir harf değiştirmelisin.",
  MULTI_CHANGE: (d) => `Sadece bir harf değişebilir, ${d.changed} harf değiştirdin.`,
  ALREADY_USED: (d) => `${d.word} bu maçta zaten kullanıldı.`,
  NOT_IN_DICTIONARY: (d) => `${d.word} sözlükte yok.`,
  DEAD_START: (d) => `${d.word} kelimesinden hiç hamle yapılamıyor, başka bir başlangıç seç.`,
  NOT_YOUR_TURN: () => "Sıra sende değil.",
  STALE_TURN: () => "Bu hamle geç kaldı; oyun durumu değişti.",
  NOT_IN_GAME: () => "Bu maçta oynamıyorsun ya da elendin.",
  GAME_OVER: () => "Maç bitti.",
  NO_WORD_YET: () => "Henüz bir kelime yok; önce başlangıç kelimesi seçilmeli.",
  NO_HINTS: () => "İpucu hakkın kalmadı.",
  HINT_LIMIT: () => "Bu sırada en fazla iki ipucu alabilirsin.",
  BAD_REQUEST: () => "İstek geçersiz.",
  PROTOCOL_MISMATCH: () => "Oyunun yeni sürümü var; sayfayı yenile.",
  RATE_LIMITED: () => "Çok hızlı istek gönderiyorsun; biraz yavaşla.",
  ROOM_NOT_FOUND: () => "Bu kodla bir oda bulunamadı.",
  ROOM_FULL: () => "Oda dolu.",
  ALREADY_IN_ROOM: () => "Zaten bir odadasın; önce ondan çık.",
  NOT_IN_ROOM: () => "Bu odada değilsin.",
  NOT_HOST: () => "Bunu sadece odayı kuran yapabilir.",
  ALREADY_STARTED: () => "Maç zaten başladı.",
  NOT_STARTED: () => "Maç henüz başlamadı.",
  NOT_FINISHED: () => "Maç henüz bitmedi.",
  NOT_ENOUGH_PLAYERS: () => "Başlamak için en az iki bağlı oyuncu gerekli.",
  SESSION_REPLACED: () => "Bu oturum başka bir sekmede ya da cihazda açıldı.",
  TOO_MANY_ROOMS: () => "Sunucu şu an çok yoğun; biraz sonra tekrar dene.",
  INTERNAL: () => "Beklenmeyen bir hata oldu.",
};

export function makeError(code: ErrorCode, details: Record<string, unknown> = {}): GameError {
  const message = MESSAGES[code](details);
  return Object.keys(details).length ? { code, message, details } : { code, message };
}
