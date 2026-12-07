---
description: Retro ajanının önerdiği talimat iyileştirmesini ilgili ajan dosyasına uygular (ya da reddeder)
argument-hint: "O-XXX [reddet]"
---

Argüman: $ARGUMENTS

Bu komutu kullanıcının çalıştırmış olması o öneri için **onay** (ya da `reddet` varsa ret) demektir.

1. `.ajan/oneriler/O-XXX.md` dosyasını oku. `durum: bekliyor` değilse dur ve bildir.
2. **reddet** verildiyse: `durum: reddedildi` yap, `.ajan/geri-bildirim.md`'ye
   `- YYYY-MM-DD | kullanıcı | O-XXX reddedildi` satırını ekle ve bitir.
3. Aksi halde:
   - Hedef dosyada "Eski metin"i bul. Bulamazsan uygulama; dosya değişmiş demektir, kullanıcıya söyle.
   - Değişikliği uygula. Rol, araçlar (`tools:`), model ve güvenlik/yasak kuralları
     değişiyorsa **uygulama** ve kullanıcıya bunun kapsam dışı olduğunu söyle.
   - Öneri dosyasında `durum: uygulandi` ve `uygulandi: YYYY-MM-DD` yaz.
   - Öneride listelenen dersleri `.ajan/dersler.md`'den sil (artık kalıcı talimatın parçası;
     iki yerde durmasın) ve silinen her dersin yerine hiçbir şey bırakma.
4. Kullanıcıya hedef dosyadaki değişikliği diff olarak göster ve
   `git add .claude/agents && git commit -m "ajan: O-XXX uygulandı"` önerisinde bulun
   (commit'i kullanıcı onaylarsa yap).
