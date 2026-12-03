# Çevrimiçi çok oyunculu altyapı

Kelime Merdiveni'nin gerçek zamanlı çok oyunculu sunucusu ve tarayıcıdaki **Çevrimiçi** modu. Bu ilk sürümün kapsamı
bilerek dar tutuldu: **tek sunucu, odalar bellekte, Redis ve veritabanı yok.**

## Tarayıcıda denemek

```bash
npm install
npm run build
npm start                 # http://localhost:3000
```

1. Tarayıcıda **http://localhost:3000** adresini aç ve ana menüden **Çevrimiçi**'yi seç.
2. Adını yaz, **Oda kur**'a bas. Ekranda 5 karakterlik oda kodu çıkar; **Davet linki** ile kopyalayabilirsin.
3. **Aynı tarayıcıda yeni bir sekme** aç (her sekme ayrı oyuncudur), linki yapıştır ya da Çevrimiçi → kodla katıl.
4. Ev sahibi **Maçı başlat**'a basar. Sıra kimdeyse onun ekranında giriş açılır, diğerlerinde "Sıra Ece'de" yazar.

Telefonla denemek için: bilgisayar ve telefon aynı ağdaysa telefonda `http://<bilgisayarın-yerel-IP'si>:3000` adresini aç.
Sayfa sunucudan geldiği için ek ayar gerekmez. Sekme yenilenirse oyuncu aynı kimlikle odasına döner.

Sunucu, depodaki `index.html`'i `/` adresinde sunar ve socket.io istemcisini `/socket.io/socket.io.min.js` üzerinden verir.
Oyun GitHub Pages gibi başka bir adreste açılırsa, Çevrimiçi ekranındaki **Sunucu adresi** alanına sunucunun HTTPS adresi
yazılmalı ve o adres sunucunun `CORS_ORIGINS` listesinde olmalı.

## Yapı

```
packages/core      Kurallar, sözlük, protokol tipleri (saf TypeScript, yan etkisiz)
apps/server        NestJS + socket.io sunucusu
web/template.html  Tarayıcı oyununun kaynağı; npm run build:web sözlüğü gömüp kökteki index.html'i üretir
docs/ONLINE.md     Bu doküman
```

- **Kurallar tek yerde:** `packages/core` içindeki `reduce(dict, state, action, rng)` saf bir fonksiyondur. Bir hamlenin geçerli olup olmadığına ve sonucunun ne olacağına yalnızca o karar verir. Sunucu durumu saklar, süreleri tutar ve değişikliği yayınlar. İleride tarayıcı da aynı paketi kullanabilir.
- **Sunucu tek doğru kaynaktır:** İstemci yalnızca niyet gönderir ("bu kelimeyi oynamak istiyorum"); sonucu sunucu belirler ve odadaki herkese yayınlar.

## Çalıştırma

```bash
npm install
npm run build
npm test            # 12 kural testi + 15 uçtan uca socket testi
npm start           # http://localhost:3000
npm run demo        # sunucuyu başlatır, 3 bot gerçek socket bağlantılarıyla oynar
npm run demo -- http://localhost:3000   # çalışan sunucuya bağlanır (BOTS=4 LENGTH=5 ile ayarlanabilir)
```

Docker:

```bash
docker build -t word-ladder-server .
docker run -p 3000:3000 -e CORS_ORIGINS=https://sidarkincal.github.io word-ladder-server
```

Node.js 22 veya üstü gerekir. `GET /health` → `{ ok, protocol, uptimeSec, sessions, rooms, playing }`.

### Ortam değişkenleri

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `PORT` / `HOST` | `3000` / `0.0.0.0` | Dinlenen adres |
| `CORS_ORIGINS` | `https://sidarkincal.github.io,http://localhost:8080,http://127.0.0.1:8080` | Virgülle ayrılmış izinli kaynaklar |
| `DISCONNECT_GRACE_MS` | `30000` | Bağlantısı kopanın geri dönmesi için beklenen süre. Sonra lobide odadan çıkarılır, maçta elenir |
| `ROOM_IDLE_MS` | `600000` | Bağlı kimse kalmayan oda bu süre sonra silinir |
| `SESSION_IDLE_MS` | `1800000` | Odası olmayan, bağlantısı kopmuş oturumun ömrü |
| `MAX_ROOMS` | `1000` | Aynı anda en fazla oda |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_MS` | `20` / `5000` | Soket başına istek sınırı |
| `TIME_SCALE` | `1` | **Yalnızca test için.** Tüm süreleri çarpar |
| `LOG` | açık | `LOG=0` günlüğü kapatır |
| `WEB_INDEX` | depodaki `index.html` | `/` adresinde sunulacak oyun dosyası |

## Render'da yayınlama

Depodaki `render.yaml` Render'a sunucuyu nasıl kuracağını söyler: Docker ile, ücretsiz planda, Frankfurt bölgesinde, `online-sunucu` dalından.

1. https://dashboard.render.com adresine GitHub hesabıyla gir.
2. **New → Blueprint**'i seç, `sidarkincal/word-ladder` reposunun yanındaki **Connect**'e bas (repo listede yoksa Render'ın GitHub uygulamasına bu repoya erişim ver).
3. Formda Blueprint'e bir ad ver, dal olarak `online-sunucu`'yu seç. Render `render.yaml`'ı okuyup `kelime-merdiveni` servisini listeler; **Deploy Blueprint** ile onayla.
4. Derleme bitince servis adresi `https://kelime-merdiveni.onrender.com` olur. Oyun ve çevrimiçi mod doğrudan bu adreste açılır. Durum kontrolü: `/health`.

Ad alınmışsa Render adresin sonuna ek koyar. O durumda `web/template.html` içindeki `PUBLIC_SERVER` sabitini gerçek adresle değiştirip `npm run build:web` çalıştır; GitHub Pages'teki oyun bu adrese bağlanır.

Ücretsiz planın davranışı:
- 15 dakika trafik gelmezse servis uyur; sonraki ilk istek yaklaşık bir dakika bekletir. Maç sırasındaki hamle mesajları trafik sayılır.
- Render servisi her an yeniden başlatabilir; odalar bellekte durduğu için o an açık odalar kapanır.
- Bu dala her push otomatik yeniden yayın başlatır (`autoDeployTrigger: commit`); yayın sırasında da açık odalar kapanır.
- Dal `main`'e birleştiğinde `render.yaml`'daki `branch` değerini `main` yap.

## Protokol (socket.io, sürüm 1)

İstemci bağlanırken `auth: { protocol: 1, token? }` gönderir. Sunucu önce `session` olayıyla
`{ token, playerId, roomCode }` döner. `token` saklanıp yeniden bağlanırken gönderilirse oyuncu aynı kimlikle
ve aynı odaya geri döner. Sürüm uyuşmazsa `error` (`PROTOCOL_MISMATCH`) gönderilip bağlantı kapatılır.

Her istek socket.io **ack** ile yanıtlanır: `{ ok: true, data }` ya da `{ ok: false, error: { code, message, details? } }`.
Hata mesajları Türkçedir ve doğrudan gösterilebilir.

| İstemci → sunucu | Gövde | Yanıt (`data`) |
|---|---|---|
| `room:create` | `{ name, maxPlayers: 2–6, settings }` | `RoomSnapshot` |
| `room:join` | `{ code, name }` | `RoomSnapshot` |
| `room:leave` | `{}` | `null` |
| `room:settings` | `{ maxPlayers?, settings? }` (yalnızca ev sahibi, lobide) | `RoomSnapshot` |
| `game:start` | `{}` (yalnızca ev sahibi) | `RoomSnapshot` |
| `game:rematch` | `{}` (yalnızca ev sahibi, maç bitince; ilk sıra kayar) | `RoomSnapshot` |
| `move:play` | `{ turnId, word, clientMoveId }` | `RoomSnapshot` |
| `move:hint` | `{ turnId }` | `{ level, position, optionCount, word?, hintsLeft }` |
| `move:quit` | `{}` | `RoomSnapshot` |

`settings`: `{ length: 3|4|5|6, turnSeconds: 0|15|30|60, hintsPerPlayer: 0–5, startMode: "random"|"pick" }`

| Sunucu → istemci | İçerik |
|---|---|
| `session` | `{ token, playerId, roomCode }` |
| `room:state` | `RoomSnapshot`: odadaki her değişiklikte herkese |
| `room:closed` | `{ code, reason }`: oyuncu çıkarıldı ya da oda kapandı |
| `error` | Bağlantı düzeyinde hata (`PROTOCOL_MISMATCH`, `SESSION_REPLACED`) |

`RoomSnapshot` şunları içerir: `code`, `status` (`lobby` / `playing` / `finished`), `hostId`, `members`, `settings`, `game`, `turnDeadline`, `serverTime` ve `version`. `game` içinde sıra, `turnId`, mevcut kelime, oyuncular, merdiven, elemeler, kazanan ve `missed` var. Tipler `packages/core/src/protocol.ts` ve `game.ts` içinde.

## Eşzamanlılık garantileri

- **Oda kilidi:** Bir odaya gelen her şey (hamle, ipucu, katılma, ayrılma, süre dolması, bağlantı kopması) o odanın kuyruğundan tek tek geçer. İki istek aynı odanın durumunu aynı anda değiştiremez.
- **`turnId`:** Her sıra değişiminde artar. Eski `turnId` ile gelen hamle `STALE_TURN` ile reddedilir; aynı oyuncunun aynı anda gönderdiği iki farklı hamleden yalnızca biri geçer.
- **`clientMoveId`:** Aynı kimlikle tekrar gelen hamle (ağ tekrarı, çift tıklama) ikinci kez uygulanmaz; ilk yanıt aynen döner.
- **Sunucu saati:** Süreyi sunucu tutar (`turnDeadline`). Süre dolduktan sonra gelen hamle, zamanlayıcı henüz çalışmamış olsa bile reddedilir ve süre işlenir. İstemci geri sayımı `turnDeadline - serverTime` farkıyla çizmelidir.
- **Katılma yarışı:** Kapasite denetimi kilit içinde yapılır; dolu odaya aynı anda giren birden fazla kişiden yalnızca boş yer kadarı girer.
- **Tek oturum, tek soket:** Aynı oturum başka sekmede açılırsa eski sokete `SESSION_REPLACED` gönderilip kapatılır.

## Sunucu tarafı doğrulama

- **Hamle denetimi:** Her hamlede sıra, oyuncunun hâlâ oyunda olup olmadığı, süre, uzunluk, tek harf değişimi, Türk alfabesi, sözlük, tekrar ve çıkmaz başlangıç kelimesi denetlenir. Kilit ve süre dolması gibi elemelere de yalnızca sunucu karar verir.
- **İstek gövdesi:** `class-validator` ile doğrulanır; tanımsız alan, yanlış tip ve sınır dışı değer `BAD_REQUEST` döner. socket.io mesajları 16 KB ile sınırlı; soket başına hız sınırı var.
- **Gizlilik:**
  - İpucu yalnızca isteyen oyuncuya yanıt olarak gider; oda durumunda yer almaz.
  - Elenen oyuncunun yazabileceği kelimeler maç sürerken kimseye gönderilmez. Maç bitince yalnızca son elenen için `game.missed` içinde açılır.

## Bilinen sınırlar (bilerek)

- **Kalıcılık yok:** Sunucu yeniden başlarsa odalar ve oturumlar kaybolur.
- **Tek sunucu:** Birden fazla kopya çalıştırmak için oda durumunu paylaşılan bir yere (Redis) ve socket.io'yu Redis adaptörüne taşımak gerekir.
- **Kimlik doğrulaması yok:** Oyuncular misafir oturumuyla oynar; istatistik ve sıralama tablosu yok.
- **İzleyici modu yok:** Başlamış bir maça sonradan katılınamaz.

## Sonraki adımlar

1. Sunucuyu WebSocket destekleyen bir yere taşımak (Render, Fly.io, Railway, VPS) ve `CORS_ORIGINS`'i ayarlamak.
2. Gerekirse Redis (çoklu sunucu) ve PostgreSQL (hesaplar, maç geçmişi).
