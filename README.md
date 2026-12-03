# Kelime Merdiveni

**Türkçe Word Ladder** · Her hamlede kelimenin tek bir harfini değiştir, sırayı devret. Hamlesiz kalan kaybeder.

### [▶ Oyunu oyna](https://sidarkincal.github.io/word-ladder/)

[![Kelime Merdiveni ekran görüntüsü](ekran-goruntusu.png)](https://sidarkincal.github.io/word-ladder/)

## Modlar

- **Bilgisayara karşı:** Tek başına; kolay, orta ya da zor rakip.
- **Arkadaşlarla:** 2–6 kişi, aynı telefonda sırayla. Takılan, pes eden ya da süresi biten elenir; son kalan kazanır.
- **Günlük bulmaca:** Herkese aynı başlangıç ve hedef kelime. Hedefe en az hamleyle ulaş, seriyi bozma.
- **Çevrimiçi:** 2–6 kişi farklı cihazlardan; biri oda kurar, diğerleri oda kodu ya da davet linkiyle katılır.

## Kurallar

1. Her hamlede kelimenin yalnızca bir harfi değişir; harflerin yeri sabittir (KALE → KARE).
2. Yeni kelime sözlükte olmalı ve o maçta daha önce kullanılmamış olmalı.
3. Sıradakine hiç hamle bırakmayan kelimeyi oynarsan o oyuncu kilitlenir ve elenir.

## Özellikler

- 3, 4, 5 ve 6 harfli kelimelerle oynama
- Hamle süresi, ipucu hakkı ve başlangıç kelimesi ayarları
- Wordle tarzı, kelimeleri göstermeyen sonuç paylaşımı
- İstatistikler ve günlük seri (tarayıcıda saklanır)
- Telefon ve masaüstü için ayrı düzen

## Sözlük

Kelimeler TDK tabanlı iki açık listeden alınmış, özel isimleri ayıklanmış kök kelimelerdir:
[CanNuhlar/Turkce-Kelime-Listesi](https://github.com/CanNuhlar/Turkce-Kelime-Listesi) ve
[mertemin/turkish-word-list](https://github.com/mertemin/turkish-word-list).
Çekimli haller (evde, kaşı gibi) kabul edilmez. Kelime anlamları [TDK Sözlük](https://sozluk.gov.tr)'te açılır.

## Çalıştırma

Kurulum gerekmez: `index.html` dosyasını tarayıcıda açman yeterli. Sözlük dosyanın içine gömülüdür.

## Çevrimiçi çok oyunculu mod

Sunucu Render'da yayında: **https://kelime-merdiveni.onrender.com**. Oyunu GitHub Pages'ten açtığında Çevrimiçi modu bu sunucuya bağlanır.
Ücretsiz planda sunucu 15 dakika kullanılmazsa uyur; ilk bağlantı yaklaşık bir dakika sürebilir.

Gerçek zamanlı çok oyunculu altyapı `packages/core` (kurallar) ve `apps/server` (NestJS + socket.io) altında.
Şimdilik tek sunucu ve bellek içi odalarla çalışıyor. Kendi bilgisayarında denemek için:

```bash
npm install && npm run build && npm start
```

Sonra **http://localhost:3000** → **Çevrimiçi** → oda kur; ikinci bir sekmeden kodla katıl.
`npm test` kural ve uçtan uca testleri, `npm run demo` botların sunucu üzerinden birbirine karşı oynadığı maçı çalıştırır.

Render ayarı `render.yaml` dosyasında; kurulum adımları [docs/ONLINE.md](docs/ONLINE.md#renderda-yayınlama) içinde.

Protokol, ortam değişkenleri ve eşzamanlılık garantileri: [docs/ONLINE.md](docs/ONLINE.md)
