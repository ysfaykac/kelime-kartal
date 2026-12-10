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
- Puzzle board: words on the left, synonyms (or Turkish meanings) on the right, facing each other. Drag any piece onto a piece of the other column: the dragged piece moves into that row (swapping with the piece there) and the row locks (gap closes, word tab fits the target notch). Tap-to-pair: tapping a piece selects it (`.selected`, `aria-pressed`); tapping a piece of the other column then moves the selected piece into that row and locks it, like a drag; tapping the selected piece again deselects it or, if its row is locked, unlocks the row; Enter/Space do the same from the keyboard, Escape deselects. The rule lives in `tapAction()` (`src/logic.ts`); dropping a piece anywhere but on a piece of the other column (own column, outside, cancelled drag) changes nothing and the piece slides back. The dragged piece itself follows the finger (`.lifted`); after every drop the board is redrawn and pieces slide from their old to their new place (FLIP with the Web Animations API: `snapshot()` / `flipFrom()`, keyed by `data-key`), so a drop snaps into place and a drop on empty space slides back. "Bitir" (enabled when every row is locked) marks rows right/wrong without showing the correct match; rows not locked at time-out count as wrong.
- Each round has a countdown at the top, `roundSeconds(pairs) = max(90, 15 × pairs)` (`src/logic.ts`, pairs = real card count: 90 s up to 6 pairs, 120 s at 8), shown only as a shrinking bar with no seconds; it turns red in the last 5 s. It pauses while the tab is hidden (`visibilitychange`, helpers `startCountdown`/`pauseCountdown` in `src/logic.ts`) and continues from where it stopped. At 0 the round is graded as it stands; unpaired words count as wrong.
- After grading ("Bitir" or time-out) the dictionary zone opens: drag any English tile onto it to see its Turkish meaning. No timer then; "Devam" starts the next round. Before grading the dictionary is locked.
- Queue (`queue()` in `src/logic.ts`): never-shown words first (shuffled), then words whose last answer was wrong, then the rest, oldest answer first. A missed word goes to the back of the line and keeps coming back until learned; once new words run out, missed words come first. Home and round header show the "hatalı" count.
- Display (`sectionProgress()` in `src/logic.ts`): the percentage and bar count each word as streak/LEARN_STREAK, so every right answer moves them; the detail line shows "N/total öğrenildi · N öğreniliyor (last answer right) · N hatalı (last answer wrong)". Unlocking still needs every word learned.
- Progress per word: `{s: streak (above 3: review level), t: answer tick, w: last answer wrong, m: total misses}`; the old v1 number format is migrated on load.
- Grading accepts any right-side text that is a valid synonym/meaning of the word; rounds are built so only one fits.
- Correct answer: streak +1; wrong: streak 0 and marked missed, except for a learned word (review lapse): it drops to `s = LEARN_STREAK`, stays learned, so sections stay done and nothing re-locks. Learned at `LEARN_STREAK` (3) in a row.
- Spaced review: above `LEARN_STREAK` the streak is the review level. A learned word is due `REVIEW_DAYS` (1, 3, 7, 21, 60, then 60 forever) after its `at`, minus 4 h slack. No stored due field (only `r`, set by undo-reset): `reviewDueAt()` derives it, so old devices and `mergeFiles` need nothing new; states without `at` are due at once. Home shows "N kelime tekrar bekliyor" when any are due; a review round takes up to the chosen round size (8 on Automatic) of due words across all sections, most overdue first.
- Round size: on Automatic it grows from 4 to 8 with the share of learned words in the section (≤20 % → 4, ≤40 % → 5, ≤60 % → 6, ≤80 % → 7, above → 8); the home footer also offers a fixed 4, 6 or 8. The choice is per device (`kk.roundSize.v1`, not synced); a section round then shows a line saying it grows as you learn.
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
`{v: 1, resetAt, words: {id: {s, t, w, m, at, r?}}}`. The app pulls and merges on login and when the tab
becomes visible on the home screen, and pushes after each graded round. Merge (`mergeFiles`): per word
the newer `at` wins; "İlerlemeyi sıfırla" sets `resetAt` so older states from any device are dropped;
"Bölümü tekrarla" overwrites the section's words with fresh timestamped states instead of deleting them,
so the reset survives a merge (it now asks to confirm). "İlerlemeyi sıfırla" first saves this device's progress to `kk.backup.v1`;
"Geri al" on home writes back the backed-up words not answered since, with an `at` above `resetAt` and the old `at` kept
as `r`. `reviewDueAt` counts from `r ?? at`; the first answer drops `r`. Writes retry on sha conflicts (409/422): 3 attempts with a random
250-750 ms wait between them. `classifySyncError` sorts failures into retry / auth / corrupt / other.
Transient ones (network, 5xx, 408, rate limit, repeated conflict) retry after 5, 15 and 60 s, then stop;
the `online` event retries at once, and tab return or the next round also try again. 401, 403 (not a rate
limit) and a PUT 404 show "token yenilenmeli" with no retry. An unreadable remote file shows its own
message and is never overwritten automatically. In every failure the local copy is used.
