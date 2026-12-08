# Notes

## Word list
Source: `data/kelime-listeleri.md`, supplied by the user ("Reading Words — Kelime Listeleri").
Format: `- **Turkish meaning** : English1, English2, …`; indented `- *Zarflar* : …` lines add words to the bullet above.
The Phrasal Verbs and ÜDS Sağlık Sözlüğü chapters have one English term per bullet, so those words are
matched against their Turkish meaning instead of a synonym.
The Chapter 1 collocation paragraph (not a bullet) is skipped.
Run `python3 scripts/build_words.py --check` to see item and section counts.

## Mechanics
- Round: left = unlearned words of the section, right = one synonym each (or the Turkish meaning), shuffled.
- Puzzle board: the round's English words start in a pool; every right-side text (synonym or Turkish meaning) is a row with an empty socket on its left. Drag a word onto a row to snap it in (word piece has a tab, target piece the matching notch). Dragging a placed word to another row swaps the two; dropping it on the pool, outside the board or tapping it sends it back. "Bitir" (enabled when every word is placed) marks each row right/wrong but never shows the correct match; words still in the pool at time-out count as wrong.
- Each round has a 30 s countdown at the top (`MATCH_SECONDS` in `src/main.ts`, turns red in the last 5 s). At 0 the round is graded as it stands; unpaired words count as wrong.
- After grading ("Bitir" or time-out) the dictionary zone opens: drag any English tile onto it to see its Turkish meaning. No timer then; "Devam" starts the next round. Before grading the dictionary is locked.
- Queue (`queue()` in `src/logic.ts`): never-shown words first (shuffled), then words whose last answer was wrong, then the rest, oldest answer first. A missed word goes to the back of the line and keeps coming back until learned; once new words run out, missed words come first. Home and round header show the "hatalı" count.
- Progress per word: `{s: streak, t: answer tick, w: last answer wrong, m: total misses}`; the old v1 number format is migrated on load.
- Grading accepts any right-side text that is a valid synonym/meaning of the word; rounds are built so only one fits.
- Correct answer: streak +1; wrong: streak 0 and marked missed. Learned at `LEARN_STREAK` (3) in a row.
- Round size grows from 4 to 8 with the share of learned words in the section.
- Next section unlocks when the previous one is fully learned; "Tüm bölümleri aç" on the home screen overrides.

## UI style
Follows the rules of the unslop skill (github.com/heydamir/unslop): graphite neutral ramp, one teal accent,
green/red only for right/wrong, Figtree (self-hosted via @fontsource-variable/figtree), weights 400/500,
4px spacing grid, Lucide line icons instead of emoji, no exclamation marks or trailing periods in labels,
one easing curve cubic-bezier(0.22, 1, 0.36, 1), transitions 150ms.

## Password protection
GitHub Pages is static, so there is no server-side login. Instead the word list is encrypted:
PBKDF2-SHA256 (600k iterations, random salt) derives an AES-256-GCM key from the password;
`public/words.enc.json` holds `{v, iter, salt, iv, data}`. The app fetches it, asks for the password,
and stores the derived raw key in localStorage (`kk.key.v1`) so the device is not asked again;
"Çıkış yap" deletes it. A wrong password fails GCM authentication. The app code itself is public;
only the word list is protected.

## Progress sync
Progress lives in `progress.json` of the private repo `ysfaykac/kelime-kartal-data`:
`{v: 1, resetAt, words: {id: {s, t, w, m, at}}}`. The app pulls and merges on login and when the tab
becomes visible on the home screen, and pushes after each graded round. Merge (`mergeFiles`): per word
the newer `at` wins; "İlerlemeyi sıfırla" sets `resetAt` so older states from any device are dropped;
"Bölümü tekrarla" overwrites the section's words with fresh timestamped states instead of deleting them,
so the reset survives a merge. Writes retry on sha conflicts (409/422). If GitHub is unreachable the
local copy is used and the home screen says so.
