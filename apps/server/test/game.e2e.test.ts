import { test } from "node:test";
import assert from "node:assert/strict";
import { neighbors, type RoomSnapshot, type HintResult } from "@word-ladder/core";
import { loadDefaultDictionary } from "@word-ladder/core/node";
import { Client, moveId, settings, setupRoom, startServer, sleep } from "./helpers.js";

const dict = loadDefaultDictionary();
const used = (s: RoomSnapshot) => new Set(s.game!.chain.flatMap((c) => (c.kind === "word" ? [c.word] : [])));

test("sağlık ucu", async (t) => {
  const srv = await startServer();
  t.after(() => srv.app.close());
  const res = await fetch(`${srv.url}/health`);
  const body = await res.json() as Record<string, unknown>;
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.protocol, 1);
});

test("oda akışı: kur, katıl, başlat, sırayla oyna; herkes aynı durumu görür", async (t) => {
  const srv = await startServer();
  const { clients: [a, b], code } = await setupRoom(srv.url, ["Ece", "Can"]);
  t.after(async () => { a!.close(); b!.close(); await srv.app.close(); });

  const s0 = await b!.waitState((s) => s.status === "playing");
  assert.equal(s0.game!.turnPlayerId, a!.id);
  assert.equal(s0.game!.currentWord, null);
  assert.deepEqual(s0.members.map((m) => m.name), ["Ece", "Can"]);

  await a!.must("move:play", { turnId: s0.game!.turnId, word: "KALE", clientMoveId: moveId() });
  const s1 = await b!.waitState((s) => s.game?.currentWord === "kale");
  assert.equal(s1.game!.turnPlayerId, b!.id);

  const r = await b!.must("move:play", { turnId: s1.game!.turnId, word: "kare", clientMoveId: moveId() });
  assert.equal(r.game!.currentWord, "kare");
  const sa = await a!.waitState((s) => s.game?.currentWord === "kare");
  assert.equal(sa.version, r.version);
  assert.equal(code.length, 5);
});

test("sunucu doğrulaması: sıra, sözlük, tek harf, tekrar ve eski turnId", async (t) => {
  const srv = await startServer();
  const { clients: [a, b] } = await setupRoom(srv.url, ["Ece", "Can"]);
  t.after(async () => { a!.close(); b!.close(); await srv.app.close(); });
  let s = await a!.must("move:play", { turnId: 1, word: "kale", clientMoveId: moveId() });
  const v = s.version;
  const code = async (c: Client, word: string, turnId = s.game!.turnId) => {
    const r = await c.send("move:play", { turnId, word, clientMoveId: moveId() });
    return r.ok ? "OK" : r.error.code;
  };
  assert.equal(await code(a!, "kare"), "NOT_YOUR_TURN");
  assert.equal(await code(b!, "kaze"), "NOT_IN_DICTIONARY");
  assert.equal(await code(b!, "kore"), "MULTI_CHANGE");
  assert.equal(await code(b!, "kale"), "SAME_WORD");
  assert.equal(await code(b!, "kare", 1), "STALE_TURN");
  assert.equal(await code(b!, "kal"), "INVALID_LENGTH");
  s = await b!.must("move:play", { turnId: s.game!.turnId, word: "kare", clientMoveId: moveId() });
  assert.equal(s.version, v + 1, "reddedilen hamleler durumu değiştirmemeli");
  assert.equal(await code(a!, "kale"), "ALREADY_USED");
});

test("eşzamanlılık: aynı oyuncu aynı sırada iki farklı hamleyi aynı anda gönderirse yalnızca biri geçer", async (t) => {
  const srv = await startServer();
  const { clients: [a, b] } = await setupRoom(srv.url, ["Ece", "Can"]);
  t.after(async () => { a!.close(); b!.close(); await srv.app.close(); });
  const s = await a!.must("move:play", { turnId: 1, word: "kale", clientMoveId: moveId() });
  const [x, y] = neighbors(dict, "kale", used(s));
  const results = await Promise.all([
    b!.send("move:play", { turnId: s.game!.turnId, word: x, clientMoveId: moveId() }),
    b!.send("move:play", { turnId: s.game!.turnId, word: y, clientMoveId: moveId() }),
  ]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  const rejected = results.find((r) => !r.ok)!;
  assert.ok(!rejected.ok && ["STALE_TURN", "NOT_YOUR_TURN"].includes(rejected.error.code));
  const final = await a!.waitState((st) => st.game!.chain.length === 2);
  assert.equal(final.game!.chain.filter((c) => c.kind === "word").length, 2);
});

test("eşzamanlılık: iki oyuncu aynı anda oynarsa yalnızca sırası olan geçer", async (t) => {
  const srv = await startServer();
  const { clients: [a, b] } = await setupRoom(srv.url, ["Ece", "Can"]);
  t.after(async () => { a!.close(); b!.close(); await srv.app.close(); });
  const s = await a!.must("move:play", { turnId: 1, word: "kale", clientMoveId: moveId() });
  const [x, y] = neighbors(dict, "kale", used(s));
  const [ra, rb] = await Promise.all([
    a!.send("move:play", { turnId: s.game!.turnId, word: x, clientMoveId: moveId() }),
    b!.send("move:play", { turnId: s.game!.turnId, word: y, clientMoveId: moveId() }),
  ]);
  assert.equal(rb.ok, true);
  assert.ok(!ra.ok && ["NOT_YOUR_TURN", "STALE_TURN"].includes(ra.error.code));
});

test("tekrar gönderim: aynı clientMoveId ikinci kez uygulanmaz, aynı yanıt döner", async (t) => {
  const srv = await startServer();
  const { clients: [a, b] } = await setupRoom(srv.url, ["Ece", "Can"]);
  t.after(async () => { a!.close(); b!.close(); await srv.app.close(); });
  const id = moveId();
  const [r1, r2] = await Promise.all([
    a!.send("move:play", { turnId: 1, word: "kale", clientMoveId: id }),
    a!.send("move:play", { turnId: 1, word: "kale", clientMoveId: id }),
  ]);
  assert.ok(r1.ok && r2.ok);
  assert.deepEqual(r1, r2);
  const r3 = await a!.send("move:play", { turnId: 1, word: "kale", clientMoveId: id });
  assert.deepEqual(r3, r1);
  const s = await b!.waitState((st) => st.game?.currentWord === "kale");
  assert.equal(s.game!.chain.length, 1);
});

test("eşzamanlı katılma: 2 kişilik odaya aynı anda 4 kişi girmeye çalışırsa yalnızca biri girer", async (t) => {
  const srv = await startServer();
  const host = await Client.connect(srv.url);
  const others = await Promise.all([1, 2, 3, 4].map(() => Client.connect(srv.url)));
  t.after(async () => { host.close(); others.forEach((c) => c.close()); await srv.app.close(); });
  const room = await host.must("room:create", { name: "Ev", maxPlayers: 2, settings: settings() });
  const results = await Promise.all(others.map((c, i) => c.send("room:join", { code: room.code, name: `O${i}` })));
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.ok(results.filter((r) => !r.ok).every((r) => !r.ok && r.error.code === "ROOM_FULL"));
  const s = await host.waitState((st) => st.members.length === 2);
  assert.equal(s.members.length, 2);
});

test("süre: sunucu saatiyle dolar, sıradaki elenir, maç kalanlarla sürer", async (t) => {
  const srv = await startServer({ timeScale: 0.02 }); // 15 sn → 300 ms
  const { clients: [a, b, c] } = await setupRoom(srv.url, ["Ece", "Can", "Ali"], settings({ turnSeconds: 15, startMode: "random" }));
  t.after(async () => { a!.close(); b!.close(); c!.close(); await srv.app.close(); });
  const s0 = await c!.waitState((s) => s.status === "playing");
  assert.ok(s0.turnDeadline && s0.turnDeadline > s0.serverTime);
  const s1 = await c!.waitState((s) => s.game!.eliminations.length === 1, 2000);
  assert.deepEqual(s1.game!.eliminations[0], { playerId: a!.id, reason: "timeout", by: null, word: s0.game!.currentWord });
  assert.equal(s1.game!.turnPlayerId, b!.id);
  assert.equal(s1.status, "playing");
  // Süresi dolmuş oyuncunun geç gelen hamlesi reddedilir
  const late = await a!.send("move:play", { turnId: s0.game!.turnId, word: neighbors(dict, s0.game!.currentWord!)[0], clientMoveId: moveId() });
  assert.ok(!late.ok && ["STALE_TURN", "NOT_IN_GAME"].includes(late.error.code));
});

test("kilit: sıradaki oyuncu elenir, yeni turun kelimesini bir sonraki seçer", async (t) => {
  const srv = await startServer();
  const { clients: [a, b, c] } = await setupRoom(srv.url, ["Ece", "Can", "Ali"]);
  t.after(async () => { a!.close(); b!.close(); c!.close(); await srv.app.close(); });
  let s = await a!.must("move:play", { turnId: 1, word: "abes", clientMoveId: moveId() });
  s = await b!.must("move:play", { turnId: s.game!.turnId, word: "ases", clientMoveId: moveId() });
  assert.deepEqual(s.game!.eliminations[0], { playerId: c!.id, reason: "stuck", by: b!.id, word: "ases" });
  assert.equal(s.game!.round, 2);
  assert.equal(s.game!.currentWord, null);
  assert.equal(s.game!.turnPlayerId, a!.id);
});

test("ipucu yalnızca isteyene gider; kaçırılan kelimeler yalnızca maç sonunda ve son elenen için", async (t) => {
  const srv = await startServer();
  const { clients: [a, b, c] } = await setupRoom(srv.url, ["Ece", "Can", "Ali"], settings({ startMode: "random", hintsPerPlayer: 3 }));
  t.after(async () => { a!.close(); b!.close(); c!.close(); await srv.app.close(); });
  const s0 = await a!.waitState((s) => s.status === "playing");
  const h1 = await a!.must<HintResult>("move:hint", { turnId: s0.game!.turnId });
  const h2 = await a!.must<HintResult>("move:hint", { turnId: s0.game!.turnId });
  assert.equal(h1.level, 1);
  assert.equal(h1.word, undefined);
  assert.ok(h2.word && neighbors(dict, s0.game!.currentWord!).includes(h2.word));
  assert.equal(h2.hintsLeft, 1);
  const sb = await b!.waitState((s) => s.game!.players[0]!.hintsLeft === 1);
  assert.ok(!JSON.stringify(b!.states).includes(`"hint"`), "ipucu diğer oyunculara sızmamalı");
  assert.equal(sb.game!.missed, null);

  await b!.must("move:quit");
  const mid = await c!.waitState((s) => s.game!.eliminations.length === 1);
  assert.equal(mid.game!.missed, null);
  assert.ok(!JSON.stringify(c!.states).includes(`"options"`), "maç sürerken seçenekler gönderilmemeli");

  const word = mid.game!.currentWord!;
  await a!.must("move:quit");
  const end = await c!.waitState((s) => s.status === "finished");
  assert.equal(end.game!.winnerId, c!.id);
  assert.equal(end.game!.missed!.playerId, a!.id);
  assert.equal(end.game!.missed!.word, word);
  assert.equal(end.game!.missed!.total, neighbors(dict, word, used(mid)).length);
});

test("yeniden bağlanma: oturum anahtarıyla aynı oyuncu olarak döner ve oynamaya devam eder", async (t) => {
  const srv = await startServer({ disconnectGraceMs: 30_000, timeScale: 1 });
  const { clients: [a, b], code } = await setupRoom(srv.url, ["Ece", "Can"]);
  let b2: Client | undefined;
  t.after(async () => { a!.close(); b!.close(); b2?.close(); await srv.app.close(); });
  const s = await a!.must("move:play", { turnId: 1, word: "kale", clientMoveId: moveId() });
  const token = b!.session.token;
  b!.close();
  await a!.waitState((st) => st.members.some((m) => m.playerId === b!.id && !m.connected));
  b2 = await Client.connect(srv.url, { protocol: 1, token });
  assert.equal(b2.session.playerId, b!.id);
  assert.equal(b2.session.roomCode, code);
  const back = await b2.waitState((st) => st.members.every((m) => m.connected));
  assert.equal(back.game!.turnPlayerId, b2.id);
  await b2.must("move:play", { turnId: s.game!.turnId, word: "kare", clientMoveId: moveId() });
});

test("bağlantı kopması: bekleme süresi dolunca maçtaki oyuncu elenir; lobide odadan çıkarılır", async (t) => {
  const srv = await startServer({ disconnectGraceMs: 10_000, timeScale: 0.02 }); // 200 ms
  const { clients: [a, b] } = await setupRoom(srv.url, ["Ece", "Can"]);
  const lobby = await setupRoom(srv.url, ["Ev", "Misafir"], settings(), false);
  t.after(async () => { a!.close(); lobby.clients[0]!.close(); await srv.app.close(); });
  b!.close();
  const end = await a!.waitState((s) => s.status === "finished", 2000);
  assert.equal(end.game!.eliminations[0]!.reason, "disconnect");
  assert.equal(end.game!.winnerId, a!.id);

  lobby.clients[1]!.close();
  const s = await lobby.clients[0]!.waitState((st) => st.members.length === 1, 2000);
  assert.equal(s.members[0]!.name, "Ev");
});

test("ev sahibi ayrılırsa yetki devredilir; yetkisiz işlemler reddedilir", async (t) => {
  const srv = await startServer();
  const { clients: [a, b, c], code } = await setupRoom(srv.url, ["Ece", "Can", "Ali"], settings(), false);
  const outsider = await Client.connect(srv.url);
  t.after(async () => { [a, b, c, outsider].forEach((x) => x!.close()); await srv.app.close(); });
  const notHost = await b!.send("game:start");
  assert.ok(!notHost.ok && notHost.error.code === "NOT_HOST");
  const settingsByGuest = await b!.send("room:settings", { settings: { length: 5 } });
  assert.ok(!settingsByGuest.ok && settingsByGuest.error.code === "NOT_HOST");
  const changed = await a!.must("room:settings", { settings: { length: 5, turnSeconds: 30 } });
  assert.equal(changed.settings.length, 5);
  await a!.must("room:leave");
  const s = await b!.waitState((st) => st.members.length === 2);
  assert.equal(s.hostId, b!.id);
  const started = await b!.must("game:start");
  assert.equal(started.status, "playing");
  const late = await outsider.send("room:join", { code, name: "Geç" });
  assert.ok(!late.ok && late.error.code === "ALREADY_STARTED");
  const missing = await outsider.send("room:join", { code: "ZZZZZ", name: "Yok" });
  assert.ok(!missing.ok && missing.error.code === "ROOM_NOT_FOUND");
  const twice = await b!.send("room:create", { name: "İki", maxPlayers: 2, settings: settings() });
  assert.ok(!twice.ok && twice.error.code === "ALREADY_IN_ROOM");
});

test("rövanş: maç bitince ev sahibi yeniden başlatır, ilk sıra kayar", async (t) => {
  const srv = await startServer();
  const { clients: [a, b] } = await setupRoom(srv.url, ["Ece", "Can"]);
  t.after(async () => { a!.close(); b!.close(); await srv.app.close(); });
  const early = await a!.send("game:rematch");
  assert.ok(!early.ok && early.error.code === "NOT_FINISHED");
  await b!.must("move:quit");
  await a!.waitState((s) => s.status === "finished");
  const again = await a!.must("game:rematch");
  assert.equal(again.status, "playing");
  assert.equal(again.game!.turnPlayerId, b!.id);
  assert.equal(again.game!.chain.length, 0);
});

test("istek doğrulama, hız sınırı, protokol sürümü ve oturumun başka sekmede açılması", async (t) => {
  const srv = await startServer({ rateLimitMax: 5, rateLimitWindowMs: 60_000 });
  const a = await Client.connect(srv.url);
  t.after(async () => { a.close(); await srv.app.close(); });
  const extra = await a.send("room:create", { name: "Ece", maxPlayers: 2, settings: settings(), admin: true });
  assert.ok(!extra.ok && extra.error.code === "BAD_REQUEST");
  const badType = await a.send("room:create", { name: "Ece", maxPlayers: "2", settings: settings() });
  assert.ok(!badType.ok && badType.error.code === "BAD_REQUEST");
  const badLen = await a.send("room:create", { name: "Ece", maxPlayers: 2, settings: settings({ length: 9 as 4 }) });
  assert.ok(!badLen.ok && badLen.error.code === "BAD_REQUEST");
  const results = await Promise.all([1, 2, 3, 4, 5].map(() => a.send("room:leave")));
  assert.ok(results.some((r) => !r.ok && r.error.code === "RATE_LIMITED"));

  const old = await Client.connect(srv.url, { protocol: 0 }).catch(() => null);
  assert.equal(old, null, "eski sürüm oturum almamalı");

  const b = await Client.connect(srv.url);
  const b2 = await Client.connect(srv.url, { protocol: 1, token: b.session.token });
  await sleep(100);
  assert.equal(b.errors[0]?.code, "SESSION_REPLACED");
  assert.equal(b.socket.connected, false);
  assert.equal(b2.session.playerId, b.session.playerId);
  b2.close();
});
