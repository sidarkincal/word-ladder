import { Logger } from "@nestjs/common";
import { createApp } from "./app.factory.js";

const { url, config } = await createApp();
new Logger("Main").log(`Kelime Merdiveni sunucusu hazır: ${url} (izinli kaynaklar: ${config.corsOrigins.join(", ")})`);
