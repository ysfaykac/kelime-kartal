# Kelime Kartal
Status: pre-launch

## What it is
Static web app for memorizing YDS vocabulary by matching each English word with a synonym
(or with its Turkish meaning when it has no synonym). Words leave the pool after a streak of
correct answers; sections unlock in order. Progress lives in the browser's localStorage, no backend. The word list ships
encrypted; the site asks for a password once per device.

## Layout
- `data/kelime-listeleri.md` — source word list (user-supplied, gitignored, local only). Edit words here only.
- `data/words.json` — generated from the .md by `scripts/build_words.py` (gitignored).
- `public/words.enc.json` — the encrypted list the site loads (committed). Made by `scripts/encrypt_words.ts`.
- `src/crypto.ts` — PBKDF2 + AES-GCM seal/open, shared by the app and the encrypt script.
- `src/sync.ts` — progress sync to the private repo `ysfaykac/kelime-kartal-data` (`progress.json`) via the GitHub contents API; merge rules in `mergeFiles()` (`src/logic.ts`).
- `.claude/agents/`, `.claude/commands/` — agent team (kesifci → fikir-uretici → analist → mimar → gelistirici ⇄ denetci → retro), commands `/kesfet /fikir /gelistir /dongu /durum /retro /retro-uygula`; state in `.ajan/` (gitignored, local only — never commit it, the repo is public).
- `scripts/build_words.py` — parser: groups → items, merges repeated words, splits chapters into ≤120-word sections.
- `src/logic.ts` — pure learning logic (round building, grading, streaks, unlocking, review scheduling); tests in `src/logic.test.ts`.
- `src/main.ts`, `src/style.css`, `index.html` — vanilla TS UI: home, round (puzzle board: words and synonyms face each other; drag any piece onto a piece of the other column, or tap one then the other, to lock them in one row; timer bar scaled to the pair count; drag-to-dictionary after grading; round size picker on home), search. Styled by the unslop rules (see notes.md).

## Commands
- Change words: edit the .md, then `npm run words && KK_PASSWORD='…' npm run encrypt`, commit `public/words.enc.json`
- Validate only: `python3 scripts/build_words.py --check`
- Dev server: `npm run dev`
- Test: `npm test` (uses the real list if `data/words.json` exists, else `src/test-fixture.json`) · Type check: `npx tsc --noEmit`
- Build: `npm run build` → `dist/`
- Deploy: push to `main`; `.github/workflows/deploy.yml` tests, builds and publishes to GitHub Pages (repo Settings → Pages → Source: GitHub Actions). `vite.config.ts` uses `base: "./"` for the repo subpath.

## Critical traps
- Never commit `data/kelime-listeleri.md` or `data/words.json`: the repo is public, only the encrypted file may go in. Git history was rewritten once to remove them.
- Every push to `main` deploys by itself; don't also start the workflow by hand (the `pages` concurrency group cancels the other run).
- Sync token: `data/sync-token.txt` (gitignored, fine-grained PAT, Contents read/write on `kelime-kartal-data` only) is sealed into `public/words.enc.json` by `npm run encrypt`. No token file → sync off, progress stays per device. Expired token shows 'Eşitleme izni geçersiz': put a new PAT in the token file, run `npm run encrypt` with the same password, commit `public/words.enc.json`.
- Before running an agent command, read `.claude/ajan/KURALLAR.md`: the main session only delegates; agents write code only on `ajan/F-XXX-*` branches; only the user moves an idea to `onaylandi`.
- The password is not stored anywhere in the repo. Re-encrypting with a new password logs every device out (saved key stops working).
- npm cache under ~/.npm has root-owned files: use `--cache <tmp dir>` or fix with `sudo chown -R 501:20 ~/.npm`.
- A word in several groups gets all their meanings and synonyms merged, so some synonym pairs look odd (e.g. "Overwhelming" ↔ "Fundamentally" via the quantity chapter). Fix in the .md, not in code.
- `buildRound` must keep rounds unambiguous (no right-side text valid for two left words); the test checks all sections.
- Item ids are positional: reordering the .md shifts ids and scrambles saved progress. Bump the storage key in `src/main.ts` (`kk.progress.v1`) when that happens.
- Review due time is derived from `r ?? at` + level (`s` above `LEARN_STREAK`, `reviewDueAt()` in `src/logic.ts`): anything that rewrites `at` moves a word's review date unless it keeps the old base in `r` (as undo-reset does).

## Doc index
- `todo.md` — open work and known bugs.
- `notes.md` — word-list source, data decisions, mechanics, password and sync design.
- `.claude/ajan/KURALLAR.md` — agent team rules (read before any agent command); `sablonlar/` — idea, analysis, plan templates; `baslangic/` — empty starter state files.
- `.ajan/backlog.md`, `.ajan/harita.md` (made by `/kesfet`) — agent idea backlog and project map; `fikirler/`, `planlar/`, `raporlar/`.
- `.ajan/dersler.md`, `geri-bildirim.md`, `metrikler.md`, `oneriler/` — agent learning loop (managed by `retro`).
