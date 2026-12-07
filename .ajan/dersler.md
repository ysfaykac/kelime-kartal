# Ekip Dersleri

> `retro` ajanı yönetir. Her ajan işe başlamadan **Genel** ve kendi bölümünü okur.
> Biçim: `- [D-NNN] <ders> — kaynak: F-XXX, görülme: N`. Bölüm başına en fazla 12 ders.

## Genel
- [D-001] Bir fikre başlamadan önce `git status` bak; kullanıcının commit edilmemiş değişiklikleri varsa yönetici mimar/geliştiriciye geçmeden kullanıcıya sorup onları ayrı commit'e alsın — kaynak: yds-app F-005/F-003, görülme: 2
- [D-002] Bu projede `data/kelime-listeleri.md`, `data/words.json` ve `data/sync-token.txt` asla commit edilmez ve içerikleri rapor/fikir dosyalarına yazılmaz (depo herkese açık; yalnızca `public/words.enc.json` yayınlanır) — kaynak: proje kuralı, görülme: 1

## kesifci

## fikir-uretici

## analist

## mimar
- [D-003] Plandaki test beklentilerini yazmadan önce planın kendi algoritmasıyla elle yürüt; çelişki varsa algoritmayı sorgula ve yöneticiye yaz — kaynak: yds-app F-017, görülme: 1

## gelistirici
- [D-004] Elle yapılan doğrulama adımlarının sonucunu commit mesajına ya da rapora yaz veya kalıcı test yap; commit edilmeyen kontrolü denetçi doğrulayamaz — kaynak: yds-app F-016, görülme: 1
- [D-005] Kırmızı testi "flake" ya da "ilgisiz" diye geçme; en az 2 koşuyla ya da `main`'de aynı testi koşturarak kanıtla, yoksa gerçek hata say — kaynak: yds-app F-019/F-017, görülme: 2

## denetci
