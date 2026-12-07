---
description: Onaylanan fikri planlar, ayrı dalda geliştirir ve bağımsız denetimden geçirir
argument-hint: "F-XXX"
---

Geliştirilecek fikir: $ARGUMENTS

Bu komutu kullanıcının çalıştırmış olması, bu fikir için **onay** anlamına gelir.

1. `.ajan/fikirler/` altında fikir dosyasını bul. Bulamazsan dur ve kullanıcıya söyle.
   Karar `REDDET` ise nedenini hatırlat ve yine de devam edilsin mi diye sor.
2. Fikir dosyasında ve `.ajan/backlog.md`'de durumu `onaylandi` yap.
3. `mimar` ajanını çağır → plan. Planda kullanıcıya sorulacak açık karar varsa
   **dur**, soruları kullanıcıya sor, cevapları plan dosyasına ekle, sonra devam et.
4. Durumu `gelistiriliyor` yap. `gelistirici` ajanını plan yoluyla çağır.
   Geliştirici "plan uygulanamaz" veya "çalışma ağacı temiz değil" derse dur ve kullanıcıya bildir.
5. `denetci` ajanını çağır (tur 1). Ona geliştiricinin özetini **verme**; yalnızca fikir ID'sini,
   plan yolunu ve dal adını ver.
6. Karar `DÜZELT` ise `gelistirici`'yi rapor yoluyla tekrar çağır, sonra `denetci` tur 2.
   İkinci turdan sonra hâlâ `DÜZELT` ise dur ve raporu kullanıcıya özetle.
7. `GEÇTİ` ise kullanıcıya şunları ver:
   - Dal adı ve commit sayısı
   - Test sonucu
   - Denetim raporunun yolu ve içindeki PR açıklaması taslağı
   - Sonraki adım önerisi: dalı incelemek, birleştirmek ya da PR açmak (push'u kullanıcı yapar
     veya açıkça izin verir).
8. Sonuç ne olursa olsun (GEÇTİ, 2 turdan sonra DÜZELT ya da bir ajanın durması) en sonda
   `retro` ajanını bu fikir ID'siyle çağır. Yeni öneri (`O-NNN`) oluştuysa kullanıcıya tek satırla
   bildir: "Ekip bu işten ders çıkardı; `/retro` ile önerileri görebilirsin."
