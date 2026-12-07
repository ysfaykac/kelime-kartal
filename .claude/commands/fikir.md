---
description: Yeni yazılım fikirleri üretir ve hepsini analiz edip puanlar
argument-hint: "[odak: ör. performans, güvenlik, ödeme modülü] [adet]"
---

Odak / istek: $ARGUMENTS

1. `.ajan/harita.md` yoksa veya `son_commit` değeri `git rev-parse HEAD` ile aynı değilse,
   önce `kesifci` ajanını çağırıp haritayı güncelle.
2. `.ajan/backlog.md`'deki en büyük ID'yi bul. `fikir-uretici` ajanını çağır; ona odağı,
   istenen adedi (verilmediyse 5–8) ve başlangıç ID'sini ver.
3. Dönen fikir dosyalarının yollarını `analist` ajanına ver ve analiz ettir.
4. Kullanıcıya şunu göster:
   - Backlog'un ilk 5 satırı (ID, başlık, skor, karar) tablo olarak
   - Önerilen en iyi 1–3 fikir için birer cümle neden
5. Sonunda sor: "Hangisini geliştirmemi istersin? `/gelistir F-XXX` ile başlatabilirsin."
   Kullanıcı onay vermeden hiçbir fikri `onaylandi` yapma.
6. Kullanıcı önerilen fikirlerden birini beğenmediğini ya da reddettiğini söylerse, nedenini
   (söylemediyse kısaca sor) `.ajan/geri-bildirim.md`'ye yaz. Fikrin durumunu `reddedildi`
   yap ve backlog'u güncelle.
