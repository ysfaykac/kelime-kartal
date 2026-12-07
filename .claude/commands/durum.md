---
description: Ajan sisteminin durumunu gösterir (harita tazeliği, backlog, açık dallar)
---

Hiçbir ajan çağırmadan, yalnızca dosyaları okuyarak özetle:

1. `.ajan/harita.md` — `son_commit` ile `git rev-parse HEAD` aynı mı? Değilse kaç commit geride?
2. `.ajan/backlog.md` — durumlara göre fikir sayıları ve ilk 5 satır.
3. `git branch --list 'ajan/*'` — açık ajan dalları ve her birinin son denetim kararı
   (`.ajan/raporlar/` içinden).
4. Öğrenme döngüsü: `.ajan/dersler.md` içindeki ders sayısı (ajan bazında), `.ajan/oneriler/`
   altında bekleyen öneriler, `geri-bildirim.md`'de işlenmemiş satır sayısı ve
   `.ajan/metrikler.md`'nin son satırı.
5. Önerilen sonraki adım (tek cümle).
