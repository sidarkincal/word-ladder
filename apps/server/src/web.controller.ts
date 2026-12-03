import { Controller, Get, Header, NotFoundException } from "@nestjs/common";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Yerel geliştirme için: deponun kökündeki index.html'i (tarayıcı oyunu) `/` adresinde sunar.
 * Böylece http://localhost:3000 açıldığında oyun aynı sunucuya bağlanır. Docker imajında da /app/index.html olarak bulunur; dosya yoksa 404.
 * Farklı bir dosya için WEB_INDEX ortam değişkeni verilebilir.
 */
const INDEX = process.env.WEB_INDEX ?? fileURLToPath(new URL("../../../../index.html", import.meta.url));

@Controller()
export class WebController {
  private cache: { mtime: number; html: string } | null = null;

  @Get()
  @Header("Content-Type", "text/html; charset=utf-8")
  @Header("Cache-Control", "no-cache")
  index(): string {
    if (!existsSync(INDEX)) throw new NotFoundException("index.html bulunamadı");
    const mtime = statSync(INDEX).mtimeMs;
    if (!this.cache || this.cache.mtime !== mtime) this.cache = { mtime, html: readFileSync(INDEX, "utf8") };
    return this.cache.html;
  }
}
