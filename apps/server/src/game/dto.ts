import { plainToInstance, Transform, Type } from "class-transformer";
import {
  IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested, validateSync,
} from "class-validator";
import { makeError, type Ack, type StartMode, type TurnSeconds, type WordLength } from "@word-ladder/core";

/** Görünmez/denetim karakterlerini at, boşlukları sadeleştir. */
const cleanName = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.replace(/[\p{C}]/gu, "").replace(/\s+/g, " ").trim() : value;

export class SettingsDto {
  @IsIn([3, 4, 5, 6]) length!: WordLength;
  @IsIn([0, 15, 30, 60]) turnSeconds!: TurnSeconds;
  @IsInt() @Min(0) @Max(5) hintsPerPlayer!: number;
  @IsIn(["random", "pick"]) startMode!: StartMode;
}

export class PartialSettingsDto {
  @IsOptional() @IsIn([3, 4, 5, 6]) length?: WordLength;
  @IsOptional() @IsIn([0, 15, 30, 60]) turnSeconds?: TurnSeconds;
  @IsOptional() @IsInt() @Min(0) @Max(5) hintsPerPlayer?: number;
  @IsOptional() @IsIn(["random", "pick"]) startMode?: StartMode;
}

export class CreateRoomDto {
  @Transform(cleanName) @IsString() @Length(1, 14) name!: string;
  @IsInt() @Min(2) @Max(6) maxPlayers!: number;
  @ValidateNested() @Type(() => SettingsDto) settings!: SettingsDto;
}

export class JoinRoomDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim().toUpperCase() : value))
  @IsString() @Matches(/^[A-Z0-9]{5}$/) code!: string;
  @Transform(cleanName) @IsString() @Length(1, 14) name!: string;
}

export class UpdateSettingsDto {
  @IsOptional() @IsInt() @Min(2) @Max(6) maxPlayers?: number;
  @IsOptional() @ValidateNested() @Type(() => PartialSettingsDto) settings?: PartialSettingsDto;
}

export class PlayDto {
  @IsInt() @Min(1) turnId!: number;
  @IsString() @Length(1, 12) word!: string;
  @IsString() @Matches(/^[A-Za-z0-9_-]{8,64}$/) clientMoveId!: string;
}

export class HintDto {
  @IsInt() @Min(1) turnId!: number;
}

export class EmptyDto {}

/** Gelen veriyi DTO'ya çevirip doğrular; fazladan alan da reddedilir. */
export function parseDto<T extends object>(cls: new () => T, body: unknown): Ack<T> {
  if (body !== undefined && (body === null || typeof body !== "object" || Array.isArray(body))) {
    return { ok: false, error: makeError("BAD_REQUEST", { reason: "body must be an object" }) };
  }
  if ((cls as unknown) === EmptyDto) {
    // Kuralı olmayan sınıfı class-validator "bilinmeyen değer" sayar; boş gövdeyi burada denetle.
    const keys = body ? Object.keys(body as object) : [];
    return keys.length ? { ok: false, error: makeError("BAD_REQUEST", { fields: keys }) } : { ok: true, data: new cls() };
  }
  const instance = plainToInstance(cls, body ?? {});
  const errors = validateSync(instance, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length) {
    const fields = errors.flatMap((e) => (e.children?.length ? e.children.map((c) => `${e.property}.${c.property}`) : [e.property]));
    return { ok: false, error: makeError("BAD_REQUEST", { fields }) };
  }
  return { ok: true, data: instance };
}
