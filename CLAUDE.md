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
- `scripts/build_words.py` — parser: groups → items, merges repeated words, splits chapters into ≤120-word sections.
- `src/logic.ts` — pure learning logic (round building, grading, streaks, unlocking); tests in `src/logic.test.ts`.
- `src/main.ts`, `src/style.css`, `index.html` — vanilla TS UI: home, round (verdict shown in place, drag-to-dictionary zone on top), search. Styled by the unslop rules (see notes.md).

## Commands
- Change words: edit the .md, then `npm run words && KK_PASSWORD='…' npm run encrypt`, commit `public/words.enc.json`
- Validate only: `python3 scripts/build_words.py --check`
- Dev server: `npm run dev`
- Test: `npm test` (uses the real list if `data/words.json` exists, else `src/test-fixture.json`) · Type check: `npx tsc --noEmit`
- Build: `npm run build` → `dist/`
- Deploy: push to `main`; `.github/workflows/deploy.yml` tests, builds and publishes to GitHub Pages (repo Settings → Pages → Source: GitHub Actions). `vite.config.ts` uses `base: "./"` for the repo subpath.

## Critical traps
- Never commit `data/kelime-listeleri.md` or `data/words.json`: the repo is public, only the encrypted file may go in. Git history was rewritten once to remove them.
- Pushes to `main` have not triggered the deploy workflow so far (cause unknown); start it with `gh workflow run deploy.yml -R ysfaykac/kelime-kartal --ref main`.
- The password is not stored anywhere in the repo. Re-encrypting with a new password logs every device out (saved key stops working).
- npm cache under ~/.npm has root-owned files: use `--cache <tmp dir>` or fix with `sudo chown -R 501:20 ~/.npm`.
- A word in several groups gets all their meanings and synonyms merged, so some synonym pairs look odd (e.g. "Overwhelming" ↔ "Fundamentally" via the quantity chapter). Fix in the .md, not in code.
- `buildRound` must keep rounds unambiguous (no right-side text valid for two left words); the test checks all sections.
- Item ids are positional: reordering the .md shifts ids and scrambles saved progress. Bump the storage key in `src/main.ts` (`kk.progress.v1`) when that happens.

## Doc index
- `todo.md` — open work and known bugs.
- `notes.md` — word-list source, data decisions, mechanics.
