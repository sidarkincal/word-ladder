import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IoAdapter } from "@nestjs/platform-socket.io";
import type { ServerOptions } from "socket.io";
import { AppModule } from "./app.module.js";
import { loadConfig, type ServerConfig } from "./config.js";

/** socket.io ayarlarını yapılandırmadan alan adaptör (CORS, mesaj boyutu sınırı). */
class ConfiguredIoAdapter extends IoAdapter {
  constructor(app: INestApplication, private readonly config: ServerConfig) {
    super(app);
  }

  override createIOServer(port: number, options?: ServerOptions) {
    return super.createIOServer(port, {
      ...options,
      cors: { origin: this.config.corsOrigins },
      maxHttpBufferSize: 16 * 1024,
    } as ServerOptions);
  }
}

export interface RunningApp {
  app: INestApplication;
  config: ServerConfig;
  url: string;
}

export async function createApp(overrides: Partial<ServerConfig> = {}, rng?: () => number): Promise<RunningApp> {
  const config = loadConfig(overrides);
  const app = await NestFactory.create(AppModule.forRoot(config, rng), { logger: config.log ? ["log", "warn", "error"] : ["error"] });
  app.enableCors({ origin: config.corsOrigins });
  app.useWebSocketAdapter(new ConfiguredIoAdapter(app, config));
  app.enableShutdownHooks();
  await app.listen(config.port, config.host);
  const address = app.getHttpServer().address() as { port: number };
  const host = config.host === "0.0.0.0" ? "127.0.0.1" : config.host;
  return { app, config, url: `http://${host}:${address.port}` };
}
