// Pure learning logic: no DOM, no storage. Covered by src/logic.test.ts.

export interface Item {
  id: number;
  word: string;
  tr: string;
  syn: string[];
  section: string;
}

export interface Section {
  id: string;
  title: string;
  /** "A", "1", "2-A" … from the source heading */
  chapter: string;
  name: string;
  /** "1/3" when a chapter is split, else "" */
  part: string;
  count: number;
}

/** Learning state of one word. Missing = never shown. */
export interface WordState {
  /** correct answers in a row; above LEARN_STREAK it is the review level */
  s: number;
  /** tick (global answer counter) when last answered; orders the review queue */
  t: number;
  /** last answer was wrong */
  w: boolean;
  /** total wrong answers */
  m: number;
  /** wall-clock ms of the last change; decides which copy wins when devices merge */
  at?: number;
  /** wall-clock ms the review interval counts from, when it differs from `at`; only set by undoing a reset, dropped on the next answer */
  r?: number;
}

/** item id -> state */
export type Progress = Record<number, WordState>;

export interface Card {
  item: Item;
  /** Text shown on the right side: a synonym, or the Turkish meaning if the word has none. */
  target: string;
}

export interface PairResult {
  card: Card;
  chosen: string | null;
  correct: boolean;
}

export const LEARN_STREAK = 3;
export const MIN_ROUND = 4;
export const MAX_ROUND = 8;

export type Rng = () => number;

export const isLearned = (p: Progress, id: number) => (p[id]?.s ?? 0) >= LEARN_STREAK;
export const isMissed = (p: Progress, id: number) => !!p[id]?.w && !isLearned(p, id);

/** Review intervals in days, by level (streak above LEARN_STREAK); the last one repeats forever. */
export const REVIEW_DAYS = [1, 3, 7, 21, 60];
export const DAY_MS = 86_400_000;
/** Due a little early, so "tomorrow" is not missed when studying at a slightly earlier hour. */
export const REVIEW_SLACK_MS = 4 * 3_600_000;

/** When a learned word is due for review (ms), or null if it is not learned. Derived from `r ?? at` and the level, no stored due field. */
export function reviewDueAt(st: WordState | undefined): number | null {
  if (!st || st.s < LEARN_STREAK) return null;
  const lvl = Math.min(st.s - LEARN_STREAK, REVIEW_DAYS.length - 1);
  return (st.r ?? st.at ?? 0) + REVIEW_DAYS[lvl] * DAY_MS - REVIEW_SLACK_MS;
}

export const isDue = (p: Progress, id: number, now: number) => {
  const d = reviewDueAt(p[id]);
  return d !== null && now >= d;
};

/** Learned words whose review is due, most overdue first (ties: answered longest ago first). */
export function dueQueue(items: Item[], p: Progress, now: number): Item[] {
  return items
    .filter((i) => isDue(p, i.id, now))
    .sort((a, b) => reviewDueAt(p[a.id])! - reviewDueAt(p[b.id])! || p[a.id].t - p[b.id].t);
}

const norm = (s: string) => s.trim().toLocaleLowerCase("en");

/** Every right-side text that counts as a correct match for this item. */
export function validTargets(item: Item): Set<string> {
  return new Set([...item.syn.map(norm), norm(item.tr)]);
}

export function sectionStats(items: Item[], p: Progress) {
  const learned = items.filter((i) => isLearned(p, i.id)).length;
  return { learned, total: items.length, done: learned === items.length };
}

/**
 * Finer progress for display: words learned, on the way (last answer right,
 * streak not yet full), missed (last answer wrong) and never shown, plus a
 * share where each word counts streak/LEARN_STREAK, so every right answer moves it.
 */
export function sectionProgress(items: Item[], p: Progress) {
  let learned = 0, onTheWay = 0, missed = 0, fresh = 0, points = 0;
  for (const i of items) {
    const st = p[i.id];
    if (!st) fresh++;
    else if (st.s >= LEARN_STREAK) learned++;
    else if (st.w) missed++;
    else onTheWay++;
    points += Math.min(st?.s ?? 0, LEARN_STREAK);
  }
  const total = items.length;
  return { learned, onTheWay, missed, fresh, total, share: total ? points / (total * LEARN_STREAK) : 1 };
}

/** Round size the user picked on this device; "auto" grows with the learned share. */
export type RoundSizePref = "auto" | 4 | 6 | 8;
export const ROUND_SIZE_CHOICES = [4, 6, 8] as const;
/** Stored value -> preference; anything unknown (null, garbage, old values) is "auto". */
export function parseRoundSize(raw: string | null): RoundSizePref {
  return ROUND_SIZE_CHOICES.find((n) => String(n) === raw) ?? "auto";
}

/** A fixed pref wins; "auto" grows from MIN_ROUND to MAX_ROUND as the section gets learned. */
export function roundSize(items: Item[], p: Progress, pref: RoundSizePref = "auto"): number {
  if (pref !== "auto") return pref;
  const { learned, total } = sectionStats(items, p);
  const share = total ? learned / total : 1;
  return MIN_ROUND + Math.floor(share * (MAX_ROUND - MIN_ROUND + 1 - 1e-9));
}

function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Order of the unlearned words: never-shown words first (shuffled), then words
 * whose last answer was wrong, then the rest; inside each group the word
 * answered longest ago comes first. So a missed word goes to the back of the
 * line and keeps coming back until it is learned.
 */
export function queue(items: Item[], p: Progress, rng: Rng = Math.random): Item[] {
  const open = items.filter((i) => !isLearned(p, i.id));
  const fresh = shuffle(open.filter((i) => !p[i.id]), rng);
  const seen = open.filter((i) => p[i.id]);
  const byTick = (a: Item, b: Item) => p[a.id].t - p[b.id].t;
  return [
    ...fresh,
    ...seen.filter((i) => p[i.id].w).sort(byTick),
    ...seen.filter((i) => !p[i.id].w).sort(byTick),
  ];
}

/**
 * Pick cards from the pool, in order, up to `size`.
 * Guarantees the round is unambiguous: no right-side text is a valid
 * match for more than one left-side word, and no text appears twice on the
 * board (e.g. "same" ↔ "identical" next to "identical" ↔ "same").
 */
function pickCards(pool: Item[], size: number, rng: Rng): Card[] {
  const cards: Card[] = [];
  const valid = new Map<number, Set<string>>();
  const shown = new Set<string>(); // every word and target already on the board
  for (const item of pool) {
    if (cards.length >= size) break;
    const target = item.syn.length ? item.syn[Math.floor(rng() * item.syn.length)] : item.tr;
    const t = norm(target);
    const w = norm(item.word);
    const v = validTargets(item);
    const clash =
      shown.has(t) || shown.has(w) || t === w || cards.some((c) => valid.get(c.item.id)!.has(t) || v.has(norm(c.target)));
    if (clash) continue;
    cards.push({ item, target });
    valid.set(item.id, v);
    shown.add(t).add(w);
  }
  return cards;
}

/** Cards for one round from the section's unlearned items. */
export function buildRound(items: Item[], p: Progress, rng: Rng = Math.random, pref: RoundSizePref = "auto"): Card[] {
  const pool = queue(items, p, rng);
  return pickCards(pool, roundSize(items, p, pref), rng);
}

/** Cards for a review round: learned words that are due, across sections, most overdue first. */
export function buildReviewRound(
  items: Item[],
  p: Progress,
  now: number,
  rng: Rng = Math.random,
  pref: RoundSizePref = "auto",
): Card[] {
  return pickCards(dueQueue(items, p, now), pref === "auto" ? MAX_ROUND : pref, rng);
}

/** Shuffled right-hand column for a round. */
export function rightColumn(cards: Card[], rng: Rng = Math.random): string[] {
  return shuffle(
    cards.map((c) => c.target),
    rng,
  );
}

/** Row a dropped piece of `side` joins: the row of an other-column piece (`data-drop` "L:3" / "R:0"); null for anything else (own column, dictionary, outside, cancelled drag), which leaves the board as it was. */
export function dropRow(side: "L" | "R", drop: string | undefined): number | null {
  const [tSide, tRow] = (drop ?? "").split(":");
  return (tSide === "L" || tSide === "R") && tSide !== side && tRow !== undefined && tRow !== "" ? Number(tRow) : null;
}

/** Move the piece at row `from` of a column into row `to` (swapping with the piece there) and lock row `to`; the piece swapped into `from` is no longer locked. Returns new values. */
export function joinPiece<T>(col: readonly T[], joined: ReadonlySet<number>, from: number, to: number): { col: T[]; joined: Set<number> } {
  const next = col.slice();
  [next[from], next[to]] = [next[to], next[from]];
  const locked = new Set(joined);
  if (from !== to) locked.delete(from);
  locked.add(to);
  return { col: next, joined: locked };
}

/** A piece on the round board: its column and row. */
export interface PieceRef {
  side: "L" | "R";
  row: number;
}
export type TapAction =
  | { kind: "select"; piece: PieceRef }
  | { kind: "clear" }
  | { kind: "unlock"; row: number }
  | { kind: "join"; side: "L" | "R"; from: number; to: number };

/** What a tap (or Enter/Space) on `tapped` does, given the selected piece and whether the tapped row is locked. A first tap only selects, even a locked piece; a second tap on the selected piece unlocks its row (or just deselects it); a tap on the other column joins the selected piece into that row, as a drag would. */
export function tapAction(selected: PieceRef | null, tapped: PieceRef, locked: boolean): TapAction {
  if (!selected) return { kind: "select", piece: tapped };
  if (selected.side !== tapped.side) return { kind: "join", side: selected.side, from: selected.row, to: tapped.row };
  if (selected.row !== tapped.row) return { kind: "select", piece: tapped };
  return locked ? { kind: "unlock", row: tapped.row } : { kind: "clear" };
}

/** pairs: item id -> chosen right-side text (or missing if left unpaired). */
export function grade(cards: Card[], pairs: Record<number, string>): PairResult[] {
  return cards.map((card) => {
    const chosen = pairs[card.item.id] ?? null;
    const correct = chosen !== null && validTargets(card.item).has(norm(chosen));
    return { card, chosen, correct };
  });
}

/** Correct answers extend the streak, wrong ones reset it and mark the word missed (a learned word only drops to the first review level, so sections stay done). Returns a new object. */
export function applyResults(p: Progress, results: PairResult[], now = Date.now()): Progress {
  const next = { ...p };
  let tick = Math.max(0, ...Object.values(p).map((st) => st.t)) + 1;
  for (const r of results) {
    const prev = next[r.card.item.id] ?? { s: 0, t: 0, w: false, m: 0 };
    next[r.card.item.id] = r.correct
      ? { s: prev.s + 1, t: tick++, w: false, m: prev.m, at: now }
      : { s: prev.s >= LEARN_STREAK ? LEARN_STREAK : 0, t: tick++, w: true, m: prev.m + 1, at: now };
  }
  return next;
}

/** Read stored progress; the v1 format stored only the streak number per word. */
export function migrate(raw: unknown): Progress {
  const out: Progress = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "number") out[+k] = { s: v, t: 0, w: v === 0, m: v === 0 ? 1 : 0 };
    else if (v && typeof v === "object") out[+k] = v as WordState;
  }
  return out;
}

/** A section is open when it is the first one or the one before it is done. */
export function isUnlocked(sections: Section[], idx: number, bySection: Map<string, Item[]>, p: Progress): boolean {
  if (idx === 0) return true;
  return sectionStats(bySection.get(sections[idx - 1].id) ?? [], p).done;
}

/** What is stored in the sync repo (and mirrored in localStorage). */
export interface ProgressFile {
  v: 1;
  /** ms of the last "reset all"; word states older than this are dropped */
  resetAt: number;
  words: Progress;
}

export const emptyFile = (): ProgressFile => ({ v: 1, resetAt: 0, words: {} });

/**
 * Merge two copies (e.g. this device and the sync repo). Per word the newer
 * change wins; a reset on either side drops everything older than it.
 */
export function mergeFiles(a: ProgressFile, b: ProgressFile): ProgressFile {
  const resetAt = Math.max(a.resetAt, b.resetAt);
  const words: Progress = {};
  for (const src of [a.words, b.words]) {
    for (const [k, st] of Object.entries(src)) {
      const at = st.at ?? 0;
      if (at <= resetAt && resetAt > 0) continue;
      const cur = words[+k];
      if (!cur || at > (cur.at ?? 0)) words[+k] = st;
    }
  }
  return { v: 1, resetAt, words };
}

/** Progress saved on this device just before "reset all", so the reset can be undone. */
export interface ResetBackup {
  /** the resetAt value written by that reset */
  takenAt: number;
  words: Progress;
}

/**
 * Put backed-up words back after a reset (see notes.md "Progress sync"). Words
 * answered after the reset are kept. Restored words get an `at` above resetAt so
 * they win merges, and keep their old review base in `r`.
 */
export function restoreBackup(current: ProgressFile, backup: ResetBackup, now: number): ProgressFile {
  const stamp = Math.max(now, current.resetAt + 1, backup.takenAt + 1);
  const words: Progress = { ...current.words };
  for (const [k, old] of Object.entries(backup.words)) {
    const cur = current.words[+k];
    if (cur && (cur.at ?? 0) > backup.takenAt) continue;
    words[+k] = { ...old, at: stamp, r: old.r ?? old.at ?? 0 };
  }
  return { v: 1, resetAt: current.resetAt, words };
}

/** Read a stored backup; null when missing, unreadable or empty. */
export function parseBackup(raw: string | null): ResetBackup | null {
  if (raw === null) return null;
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!o || typeof o !== "object") return null;
  const { takenAt, words } = o as { takenAt?: unknown; words?: unknown };
  if (typeof takenAt !== "number" || !Number.isFinite(takenAt)) return null;
  if (!words || typeof words !== "object") return null;
  const w = migrate(words);
  if (Object.keys(w).length === 0) return null;
  return { takenAt, words: w };
}

// Round countdown

export const ROUND_SECONDS_PER_PAIR = 15;
export const MIN_ROUND_SECONDS = 90;
/** Seconds to make `pairs` pairs: ROUND_SECONDS_PER_PAIR each, never under MIN_ROUND_SECONDS. */
export const roundSeconds = (pairs: number): number => Math.max(MIN_ROUND_SECONDS, pairs * ROUND_SECONDS_PER_PAIR);

/** Round countdown that can be paused. `endsAt === null` means paused; `left` is then the frozen remainder. */
export interface Countdown {
  left: number;
  endsAt: number | null;
}
export const startCountdown = (ms: number, now: number): Countdown => ({ left: ms, endsAt: now + ms });
export const remaining = (c: Countdown, now: number): number =>
  c.endsAt === null ? c.left : Math.max(0, c.endsAt - now);
/** Freeze the remainder; no-op when already paused. */
export const pauseCountdown = (c: Countdown, now: number): Countdown =>
  c.endsAt === null ? c : { left: remaining(c, now), endsAt: null };
/** Continue from the frozen remainder; no-op when running. */
export const resumeCountdown = (c: Countdown, now: number): Countdown =>
  c.endsAt === null ? { left: c.left, endsAt: now + c.left } : c;
