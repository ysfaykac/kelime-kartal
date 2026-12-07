---
description: Tam döngü — keşfet, fikir üret, analiz et; istenirse en iyi fikri geliştir
argument-hint: "[odak] [otomatik]"
---

Argümanlar: $ARGUMENTS

1. `kesifci` → haritayı güncelle.
2. `fikir-uretici` → fikirleri üret (odak verildiyse ona göre).
3. `analist` → analiz ve backlog.
4. Kullanıcıya backlog'un ilk 5 satırını göster.
5. **Onay kapısı:**
   - Argümanlarda `otomatik` kelimesi **yoksa**: dur ve kullanıcıya hangi fikrin geliştirileceğini sor.
   - Argümanlarda `otomatik` **varsa**: Kararı `ÖNER` olan, **Risk ≤ 2** ve **Efor ≤ 2** olan en yüksek
     skorlu fikri seç; `/gelistir` komutundaki adımları o fikir için uygula. Böyle bir fikir yoksa
     geliştirme yapma, sadece raporla.
6. Geliştirme yapıldıysa `/gelistir` zaten `retro`'yu çağırmıştır; yapılmadıysa şimdi `retro` ajanını çağır.
7. Bitince kısa bir döngü özeti yaz (retro'nun metrik eğilimi ve bekleyen öneriler dahil) ve
   `.ajan/raporlar/dongu-YYYY-MM-DD.md` dosyasına da kaydet.
