import { Module, type DynamicModule } from "@nestjs/common";
import { loadDefaultDictionary } from "@word-ladder/core/node";
import { CONFIG, DICTIONARY, RNG, type ServerConfig } from "./config.js";
import { GameGateway } from "./game/game.gateway.js";
import { RoomsService } from "./game/rooms.service.js";
import { SessionsService } from "./game/sessions.service.js";
import { HealthController } from "./health.controller.js";
import { WebController } from "./web.controller.js";

@Module({})
export class AppModule {
  static forRoot(config: ServerConfig, rng: () => number = Math.random): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, WebController],
      providers: [
        { provide: CONFIG, useValue: config },
        { provide: DICTIONARY, useFactory: () => loadDefaultDictionary() },
        { provide: RNG, useValue: rng },
        SessionsService,
        RoomsService,
        GameGateway,
      ],
    };
  }
}
