/**
 * Botların gerçek socket.io bağlantılarıyla birbirine karşı oynadığı demo.
 *
 *   npm run demo                         → sunucuyu bu süreçte başlatır, 3 bot oynar
 *   npm run demo -- http://localhost:3000 → çalışan bir sunucuya bağlanır
 *   BOTS=4 LENGTH=5 npm run demo          → bot sayısı ve harf sayısı
 */
import { io, type Socket } from "socket.io-client";
import { displayWord, neighbors, PROTOCOL_VERSION, type Ack, type RoomSnapshot, type SessionInfo } from "@word-ladder/core";
import { loadDefaultDictionary } from "@word-ladder/core/node";
import { createApp } from "../src/app.factory.js";

const dict = loadDefaultDictionary();
const NAMES = ["Ece", "Can", "Ali", "Deniz", "Mert", "Zeynep"];
const botCount = Math.min(6, Math.max(2, Number(process.env.BOTS ?? 3)));
const length = Number(process.env.LENGTH ?? 4) as 3 | 4 | 5 | 6;

const externalUrl = process.argv[2];
const running = externalUrl ? null : await createApp({ port: 0, host: "127.0.0.1", log: false });
const url = externalUrl ?? running!.url;
console.log(`Sunucu: ${url}\n`);

interface Bot { name: string; socket: Socket; playerId: string; last?: RoomSnapshot }

function connect(name: string): Promise<Bot> {
  const socket = io(url, { auth: { protocol: PROTOCOL_VERSION }, transports: ["websocket"] });
  return new Promise((resolve) => socket.once("session", (s: SessionInfo) => resolve({ name, socket, playerId: s.playerId })));
}

const bots = await Promise.all(NAMES.slice(0, botCount).map(connect));
const nameOf = (id: string | null) => bots.find((b) => b.playerId === id)?.name ?? "?";
const ack = <T>(bot: Bot, event: string, body: unknown) => bot.socket.timeout(5000).emitWithAck(event, body) as Promise<Ack<T>>;

const create = await ack<RoomSnapshot>(bots[0]!, "room:create", {
  name: bots[0]!.name, maxPlayers: botCount,
  settings: { length, turnSeconds: 15, hintsPerPlayer: 1, startMode: "random" },
});
if (!create.ok) throw new Error(create.error.message);
const code = create.data.code;
console.log(`Oda ${code} kuruldu (${botCount} bot, ${length} harf)`);
for (const bot of bots.slice(1)) {
  const r = await ack(bot, "room:join", { code, name: bot.name });
  console.log(`${bot.name} katıldı: ${r.ok ? "evet" : r.error.message}`);
}

let printed = 0;
let moveSeq = 0;
let finished = false;
const done = new Promise<RoomSnapshot>((resolve) => {
  for (const bot of bots) {
    bot.socket.on("room:state", (s: RoomSnapshot) => {
      bot.last = s;
      if (bot === bots[0]) {
        // Merdiveni bir kez yazdır.
        for (const entry of s.game?.chain.slice(printed) ?? []) {
          if (entry.kind === "word") {
            const word = [...displayWord(entry.word)].map((ch, i) => (i === entry.changed ? `[${ch}]` : ch)).join("");
            console.log(`  ${entry.by ? nameOf(entry.by).padEnd(7) : "Başlangıç".padEnd(7)} ${word}`);
          } else {
            console.log(`  ✖ ${nameOf(entry.playerId)} elendi (${entry.reason}${entry.by ? `, kilitleyen: ${nameOf(entry.by)}` : ""})`);
          }
        }
        printed = s.game?.chain.length ?? 0;
        if (s.status === "finished") { finished = true; resolve(s); }
      }
      const g = s.game;
      if (!g || g.status !== "playing" || g.turnPlayerId !== bot.playerId) return;
      const turnId = g.turnId;
      setTimeout(async () => {
        if (finished || bot.last?.game?.turnId !== turnId) return;
        const used = new Set(g.chain.flatMap((c) => (c.kind === "word" ? [c.word] : [])));
        let word: string;
        if (!g.currentWord) {
          word = dict.common(length).find((w) => !used.has(w) && neighbors(dict, w, new Set([...used, w])).length >= 4) ?? "kale";
        } else {
          const options = neighbors(dict, g.currentWord, used);
          // Bazen kilitleyen hamleyi seçer, çoğunlukla rastgele oynar.
          const locking = options.filter((o) => neighbors(dict, o, new Set([...used, o])).length === 0);
          word = locking.length && Math.random() < 0.6 ? locking[0]! : options[Math.floor(Math.random() * options.length)]!;
        }
        try {
          const r = await ack<RoomSnapshot>(bot, "move:play", { turnId, word, clientMoveId: `${bot.name}-${moveSeq++}-demo` });
          if (!r.ok && !finished) console.log(`  (${bot.name}: ${r.error.message})`);
        } catch { /* demo kapanırken bekleyen istek */ }
      }, 150 + Math.random() * 250);
    });
  }
});

const start = await ack<RoomSnapshot>(bots[0]!, "game:start", {});
if (!start.ok) throw new Error(start.error.message);
console.log(`\nMaç başladı. Sıra: ${nameOf(start.data.game!.turnPlayerId)}\n`);

// Uzun maçlarda bir bot pes eder, böylece demo bitiş ekranını da gösterir.
const quitter = setTimeout(async () => {
  const s = bots[0]!.last;
  const alive = s?.game?.players.filter((p) => p.alive) ?? [];
  for (const p of alive.slice(0, -1)) {
    if (finished) return;
    const bot = bots.find((b) => b.playerId === p.id)!;
    console.log(`  (${bot.name} pes ediyor)`);
    await ack(bot, "move:quit", {});
  }
}, 8000);

const end = await done;
clearTimeout(quitter);
console.log(`\nKazanan: ${nameOf(end.game!.winnerId)}`);
const missed = end.game!.missed;
if (missed && missed.total) {
  console.log(`${nameOf(missed.playerId)}, ${displayWord(missed.word)} kelimesinden şunları yazabilirdi (${missed.total}): ${missed.options.map(displayWord).join(", ")}`);
} else if (missed) {
  console.log(`${nameOf(missed.playerId)} kilitlendi: ${displayWord(missed.word)} kelimesinden hamle yoktu.`);
}

await new Promise((r) => setTimeout(r, 300)); // bekleyen yanıtlar gelsin
for (const b of bots) b.socket.close();
await running?.app.close();
