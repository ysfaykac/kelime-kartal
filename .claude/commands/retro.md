---
description: Öğrenme döngüsünü çalıştırır; istersen bir geri bildirim notu da ekler
argument-hint: "[geri bildirim notu (opsiyonel)]"
---

Not: $ARGUMENTS

1. Not boş değilse `.ajan/geri-bildirim.md` dosyasına bugünün tarihiyle tek satır olarak ekle:
   `- YYYY-MM-DD | kullanıcı | <not>`
2. `retro` ajanını çağır (son retro'dan bu yana olan her şey için).
3. Ajanın özetini kullanıcıya ver.
4. `.ajan/oneriler/` altında `durum: bekliyor` olan her öneri için kullanıcıya göster:
   hedef ajan, neden (tek cümle), eski → yeni metin. Sonra sor:
   "Uygulamamı istediklerini söyle (ör. `/retro-uygula O-002`) ya da reddet."
