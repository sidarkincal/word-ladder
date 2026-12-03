import { Controller, Get } from "@nestjs/common";
import { PROTOCOL_VERSION } from "@word-ladder/core";
import { RoomsService } from "./game/rooms.service.js";
import { SessionsService } from "./game/sessions.service.js";

@Controller()
export class HealthController {
  private readonly startedAt = Date.now();

  constructor(private readonly rooms: RoomsService, private readonly sessions: SessionsService) {}

  @Get("health")
  health() {
    return {
      ok: true,
      protocol: PROTOCOL_VERSION,
      uptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
      sessions: this.sessions.count(),
      ...this.rooms.stats(),
    };
  }
}
