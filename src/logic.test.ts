import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import {
  applyResults,
  Card,
  buildRound,
  buildReviewRound,
  dueQueue,
  isDue,
  reviewDueAt,
  restoreBackup,
  parseBackup,
  DAY_MS,
  REVIEW_DAYS,
  REVIEW_SLACK_MS,
  grade,
  dropRow,
  joinPiece,
  tapAction,
  PieceRef,
  isLearned,
  isMissed,
  emptyFile,
  isUnlocked,
  mergeFiles,
  migrate,
  queue,
  Item,
  LEARN_STREAK,
  MAX_ROUND,
  MIN_ROUND,
  Progress,
  roundSize,
  parseRoundSize,
  roundSeconds,
  sectionProgress,
  Section,
  validTargets,
  startCountdown,
  remaining,
  pauseCountdown,
  resumeCountdown,
} from "./logic";

// The real list (data/words.json) is local only; CI uses the small committed fixture.
const REAL = new URL("../data/words.json", import.meta.url);
const FIXTURE = new URL("./test-fixture.json", import.meta.url);
const data = JSON.parse(readFileSync(existsSync(REAL) ? REAL : FIXTURE, "utf8"));
const items = data.items as Item[];
const LEARNED = { s: LEARN_STREAK, t: 0, w: false, m: 0 };
const sections = data.sections as Section[];

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

const bySection = new Map<string, Item[]>();
for (const i of items) bySection.set(i.section, [...(bySection.get(i.section) ?? []), i]);

describe("roundSize", () => {
  const sec = bySection.get(sections[0].id)!;
  it("starts at MIN_ROUND", () => expect(roundSize(sec, {})).toBe(MIN_ROUND));
  it("reaches MAX_ROUND when almost all learned", () => {
    const p: Progress = {};
    sec.slice(0, sec.length - 1).forEach((i) => (p[i.id] = LEARNED));
    expect(roundSize(sec, p)).toBe(MAX_ROUND);
  });
  it("auto thresholds follow the learned share", () => {
    const mk = (id: number): Item => ({ id, word: `w${id}`, tr: `tr${id}`, syn: [], section: "x" });
    const ten = Array.from({ length: 10 }, (_, i) => mk(i + 1));
    const expected = [4, 4, 5, 5, 6, 6, 7, 7, 8, 8];
    [0, 2, 3, 4, 5, 6, 7, 8, 9, 10].forEach((n, k) => {
      const p: Progress = {};
      ten.slice(0, n).forEach((i) => (p[i.id] = LEARNED));
      expect(roundSize(ten, p)).toBe(expected[k]);
    });
  });
  it("a fixed size ignores the learned share", () => {
    expect(roundSize(sec, {}, 8)).toBe(8);
    const p: Progress = {};
    sec.forEach((i) => (p[i.id] = LEARNED));
    expect(roundSize(sec, p, 4)).toBe(4);
  });
});

describe("parseRoundSize", () => {
  it("falls back to auto for anything unknown", () => {
    for (const raw of [null, "", "7", "abc", "auto"]) expect(parseRoundSize(raw)).toBe("auto");
  });
  it("accepts 4, 6 and 8", () => {
    expect(parseRoundSize("4")).toBe(4);
    expect(parseRoundSize("6")).toBe(6);
    expect(parseRoundSize("8")).toBe(8);
  });
});

describe("buildRound", () => {
  it("is never ambiguous, across every section and many seeds", () => {
    for (const s of sections) {
      const sec = bySection.get(s.id)!;
      for (let seed = 1; seed <= 30; seed++) {
        const cards = buildRound(sec, {}, seeded(seed));
        expect(cards.length).toBeGreaterThan(0);
        for (const a of cards)
          for (const b of cards)
            if (a !== b) expect(validTargets(a.item).has(b.target.toLocaleLowerCase("en"))).toBe(false);
      }
    }
  });

  it("fixed sizes 6 and 8 stay unambiguous, within the size and without repeated text", () => {
    for (const s of sections) {
      const sec = bySection.get(s.id)!;
      for (const size of [6, 8] as const)
        for (let seed = 1; seed <= 30; seed++) {
          const cards = buildRound(sec, {}, seeded(seed), size);
          expect(cards.length).toBeGreaterThan(0);
          expect(cards.length).toBeLessThanOrEqual(size);
          for (const a of cards)
            for (const b of cards)
              if (a !== b) expect(validTargets(a.item).has(b.target.toLocaleLowerCase("en"))).toBe(false);
          const texts = cards.flatMap((c) => [c.item.word, c.target].map((t) => t.toLocaleLowerCase("en")));
          expect(new Set(texts).size).toBe(texts.length);
        }
    }
  });

  it("passes the fixed size through", () => {
    const ten: Item[] = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, word: `w${i}`, tr: `tr${i}`, syn: [], section: "x" }));
    expect(buildRound(ten, {}, seeded(1), 8).length).toBe(8);
    expect(buildRound(ten, {}, seeded(1)).length).toBe(MIN_ROUND);
  });

  it("never shows the same text twice on the board", () => {
    const mk = (id: number, word: string, syn: string[]): Item => ({ id, word, tr: `tr${id}`, syn, section: "x" });
    const sec = [mk(1, "same", ["identical"]), mk(2, "identical", ["same"]), mk(3, "big", ["large"])];
    for (let seed = 1; seed <= 30; seed++) {
      const cards = buildRound(sec, {}, seeded(seed));
      const texts = cards.flatMap((c) => [c.item.word, c.target].map((t) => t.toLocaleLowerCase("en")));
      expect(new Set(texts).size).toBe(texts.length);
    }
    for (const s of sections)
      for (let seed = 1; seed <= 30; seed++) {
        const cards = buildRound(bySection.get(s.id)!, {}, seeded(seed));
        const texts = cards.flatMap((c) => [c.item.word, c.target].map((t) => t.toLocaleLowerCase("en")));
        expect(new Set(texts).size).toBe(texts.length);
      }
  });

  it("skips learned words", () => {
    const sec = bySection.get(sections[1].id)!;
    const p: Progress = {};
    sec.slice(0, -2).forEach((i) => (p[i.id] = LEARNED));
    const cards = buildRound(sec, p, seeded(7));
    expect(cards.every((c) => !isLearned(p, c.item.id))).toBe(true);
    expect(cards.length).toBeLessThanOrEqual(2);
  });
});

describe("grade + applyResults", () => {
  const cards = buildRound(bySection.get(sections[2].id)!, {}, seeded(3));

  it("marks right pairs correct and missing pairs wrong", () => {
    const pairs: Record<number, string> = {};
    cards.slice(1).forEach((c) => (pairs[c.item.id] = c.target));
    const res = grade(cards, pairs);
    expect(res[0].correct).toBe(false);
    expect(res.slice(1).every((r) => r.correct)).toBe(true);
  });

  it("learns a word after LEARN_STREAK correct rounds and resets on a miss", () => {
    const card = cards[0];
    let p: Progress = {};
    for (let n = 0; n < LEARN_STREAK; n++) p = applyResults(p, grade([card], { [card.item.id]: card.target }));
    expect(isLearned(p, card.item.id)).toBe(true);
    const q = cards[1];
    let p2: Progress = {};
    for (let n = 0; n < LEARN_STREAK - 1; n++) p2 = applyResults(p2, grade([q], { [q.item.id]: q.target }));
    p2 = applyResults(p2, grade([q], {}));
    expect(p2[q.item.id].s).toBe(0);
    expect(isMissed(p2, q.item.id)).toBe(true);
  });
});

describe("board moves", () => {
  it("joins only a piece of the other column", () => {
    expect(dropRow("L", "R:3")).toBe(3);
    expect(dropRow("R", "L:0")).toBe(0);
  });

  it("ignores drops on the own column, the dictionary, outside or a cancelled drag", () => {
    expect(dropRow("L", "L:2")).toBeNull();
    expect(dropRow("R", "R:1")).toBeNull();
    expect(dropRow("L", "dict")).toBeNull();
    expect(dropRow("L", undefined)).toBeNull();
    expect(dropRow("R", "")).toBeNull();
  });

  it("swaps into the target row, locks it and unlocks the source row", () => {
    const r = joinPiece(["a", "b", "c"], new Set([0, 1]), 0, 2);
    expect(r.col).toEqual(["c", "b", "a"]);
    expect([...r.joined].sort()).toEqual([1, 2]);
  });

  it("keeps a pair locked when a piece is dropped back on its partner", () => {
    const r = joinPiece(["a", "b"], new Set([1]), 1, 1);
    expect(r.col).toEqual(["a", "b"]);
    expect([...r.joined]).toEqual([1]);
  });

  it("locks a new row without touching other locks", () => {
    const r = joinPiece([5, 6, 7], new Set([1]), 2, 0);
    expect(r.col).toEqual([7, 6, 5]);
    expect([...r.joined].sort()).toEqual([0, 1]);
  });

  it("does not mutate its inputs", () => {
    const col = ["a", "b", "c"];
    const joined = new Set([0]);
    joinPiece(col, joined, 0, 2);
    expect(col).toEqual(["a", "b", "c"]);
    expect([...joined]).toEqual([0]);
  });
});

describe("tap to pair", () => {
  const L = (row: number): PieceRef => ({ side: "L", row });
  const R = (row: number): PieceRef => ({ side: "R", row });

  it("selects the first tapped piece, even a locked one", () => {
    expect(tapAction(null, L(2), false)).toEqual({ kind: "select", piece: L(2) });
    expect(tapAction(null, R(0), true)).toEqual({ kind: "select", piece: R(0) });
  });

  it("deselects an unlocked piece tapped again", () => {
    expect(tapAction(L(1), L(1), false)).toEqual({ kind: "clear" });
  });

  it("unlocks a locked piece tapped again", () => {
    expect(tapAction(R(3), R(3), true)).toEqual({ kind: "unlock", row: 3 });
  });

  it("moves the selection within a column", () => {
    expect(tapAction(L(1), L(3), true)).toEqual({ kind: "select", piece: L(3) });
  });

  it("joins the selected piece into the tapped row of the other column", () => {
    expect(tapAction(L(1), R(3), false)).toEqual({ kind: "join", side: "L", from: 1, to: 3 });
    expect(tapAction(L(1), R(3), true)).toEqual({ kind: "join", side: "L", from: 1, to: 3 });
    expect(tapAction(R(2), L(2), false)).toEqual({ kind: "join", side: "R", from: 2, to: 2 });
  });

  it("pairs like a drag when combined with joinPiece", () => {
    const a = tapAction(L(1), R(3), false);
    if (a.kind !== "join") throw new Error("expected join");
    const r = joinPiece(["w0", "w1", "w2", "w3"], new Set<number>(), a.from, a.to);
    expect(r.col).toEqual(["w0", "w3", "w2", "w1"]);
    expect([...r.joined]).toEqual([3]);
  });
});

describe("review answers", () => {
  const sec0 = bySection.get(sections[0].id)!;
  const x = sec0[0];
  const card = (item: Item): Card => ({ item, target: "" });
  const right = (item: Item) => ({ card: card(item), chosen: "", correct: true });
  const wrong = (item: Item) => ({ card: card(item), chosen: null, correct: false });

  it("a right review answer raises the level", () => {
    const p: Progress = { [x.id]: { s: 3, t: 1, w: false, m: 0, at: 0 } };
    expect(applyResults(p, [right(x)], 1000)[x.id]).toEqual({ s: 4, t: 2, w: false, m: 0, at: 1000 });
  });
  it("a wrong review answer drops to the first level but keeps the word learned", () => {
    const p: Progress = { [x.id]: { s: 5, t: 1, w: false, m: 0, at: 0 } };
    const r = applyResults(p, [wrong(x)], 1000);
    expect(r[x.id]).toEqual({ s: LEARN_STREAK, t: 2, w: true, m: 1, at: 1000 });
    expect(isLearned(r, x.id)).toBe(true);
    expect(isMissed(r, x.id)).toBe(false);
    expect(reviewDueAt(r[x.id])).toBe(1000 + DAY_MS - REVIEW_SLACK_MS);
  });
  it("a lapse in review does not lock the next section", () => {
    const p: Progress = {};
    sec0.forEach((i) => (p[i.id] = LEARNED));
    const r = applyResults(p, [wrong(sec0[0])], 1000);
    expect(isUnlocked(sections, 1, bySection, r)).toBe(true);
    const sp = sectionProgress(sec0, r);
    expect(sp.learned).toBe(sec0.length);
    expect(sp.missed).toBe(0);
    expect(sp.share).toBe(1);
  });
});

describe("isUnlocked", () => {
  it("opens the next section only when the previous one is done", () => {
    expect(isUnlocked(sections, 0, bySection, {})).toBe(true);
    expect(isUnlocked(sections, 1, bySection, {})).toBe(false);
    const p: Progress = {};
    bySection.get(sections[0].id)!.forEach((i) => (p[i.id] = LEARNED));
    expect(isUnlocked(sections, 1, bySection, p)).toBe(true);
  });
});

describe("queue", () => {
  const sec = bySection.get(sections[3].id)!;
  const [a, b] = sec;
  // a answered wrong, b answered right, everything else never shown
  let p: Progress = {};
  p = applyResults(p, [
    { card: { item: a, target: "" }, chosen: null, correct: false },
    { card: { item: b, target: "" }, chosen: "", correct: true },
  ]);

  it("shows new words first, then missed words, then the rest", () => {
    const q = queue(sec, p, seeded(1));
    expect(q.length).toBe(sec.length);
    expect(q[q.length - 2].id).toBe(a.id);
    expect(q[q.length - 1].id).toBe(b.id);
  });

  it("puts missed words first once no new words are left", () => {
    const all: Progress = { ...p };
    let t = 100;
    for (const i of sec) if (!all[i.id]) all[i.id] = { s: 1, t: t++, w: false, m: 0 };
    expect(queue(sec, all, seeded(1))[0].id).toBe(a.id);
    expect(buildRound(sec, all, seeded(1))[0].item.id).toBe(a.id);
  });
});

describe("migrate", () => {
  it("reads the v1 streak-number format", () => {
    expect(migrate({ 5: 2, 6: 0 })).toEqual({
      5: { s: 2, t: 0, w: false, m: 0 },
      6: { s: 0, t: 0, w: true, m: 1 },
    });
    expect(migrate(null)).toEqual({});
  });
});

describe("mergeFiles", () => {
  const st = (s: number, at: number) => ({ s, t: 0, w: false, m: 0, at });

  it("keeps the newer state of each word from either side", () => {
    const a = { v: 1 as const, resetAt: 0, words: { 1: st(2, 100), 2: st(0, 50) } };
    const b = { v: 1 as const, resetAt: 0, words: { 1: st(1, 90), 2: st(3, 60), 3: st(1, 10) } };
    expect(mergeFiles(a, b).words).toEqual({ 1: st(2, 100), 2: st(3, 60), 3: st(1, 10) });
  });

  it("drops states older than a reset from the other device", () => {
    const old = { v: 1 as const, resetAt: 0, words: { 1: st(3, 100), 2: st(1, 300) } };
    const reset = { v: 1 as const, resetAt: 200, words: {} };
    expect(mergeFiles(old, reset)).toEqual({ v: 1, resetAt: 200, words: { 2: st(1, 300) } });
  });

  it("merges the same way in either order when every `at` differs", () => {
    const a = { v: 1 as const, resetAt: 150, words: { 1: st(1, 100), 2: st(2, 200) } };
    const b = { v: 1 as const, resetAt: 0, words: { 1: st(3, 300), 3: st(1, 120), 4: st(1, 160) } };
    expect(mergeFiles(a, b)).toEqual({
      v: 1,
      resetAt: 150,
      words: { 1: st(3, 300), 2: st(2, 200), 4: st(1, 160) },
    });
    expect(mergeFiles(b, a)).toEqual(mergeFiles(a, b));
  });

  // Current behavior: strict ">" keeps the first copy. In pushMerged that is the remote copy; in main.ts sync() it is the merged copy.
  it("on equal `at` the first argument wins", () => {
    const a = { v: 1 as const, resetAt: 0, words: { 1: st(1, 100) } };
    const b = { v: 1 as const, resetAt: 0, words: { 1: st(2, 100) } };
    expect(mergeFiles(a, b).words[1]).toEqual(st(1, 100));
    expect(mergeFiles(b, a).words[1]).toEqual(st(2, 100));
  });

  it("keeps a v1 state without `at` when nothing was reset", () => {
    const old = migrate({ 1: 2 });
    expect(old).toEqual({ 1: { s: 2, t: 0, w: false, m: 0 } });
    expect(
      mergeFiles({ v: 1, resetAt: 0, words: old }, { v: 1, resetAt: 0, words: {} }).words,
    ).toEqual({ 1: { s: 2, t: 0, w: false, m: 0 } });
  });

  it("drops a v1 state without `at` once any reset happened", () => {
    const old = migrate({ 1: 2 });
    expect(
      mergeFiles({ v: 1, resetAt: 0, words: old }, { v: 1, resetAt: 50, words: {} }),
    ).toEqual({ v: 1, resetAt: 50, words: {} });
  });

  it("a state with `at` beats one without, in either order", () => {
    const x = { v: 1 as const, resetAt: 0, words: migrate({ 1: 2 }) };
    const y = { v: 1 as const, resetAt: 0, words: { 1: st(1, 10) } };
    expect(mergeFiles(x, y).words[1]).toEqual(st(1, 10));
    expect(mergeFiles(y, x).words[1]).toEqual(st(1, 10));
  });

  it("drops a state whose `at` equals `resetAt`", () => {
    expect(
      mergeFiles({ v: 1, resetAt: 200, words: { 1: st(1, 200), 2: st(1, 201) } }, emptyFile()),
    ).toEqual({ v: 1, resetAt: 200, words: { 2: st(1, 201) } });
  });

  it("drops a side's own states that are older than its own reset", () => {
    expect(
      mergeFiles({ v: 1, resetAt: 200, words: { 1: st(3, 100) } }, emptyFile()).words,
    ).toEqual({});
  });

  it("is idempotent", () => {
    const x = { v: 1 as const, resetAt: 100, words: { 1: st(1, 150), 2: st(3, 300) } };
    expect(mergeFiles(x, x)).toEqual(x);
    const b2 = { v: 1 as const, resetAt: 0, words: { 1: st(2, 120), 3: st(1, 400) } };
    const m = mergeFiles(x, b2);
    expect(m).toEqual({
      v: 1,
      resetAt: 100,
      words: { 1: st(1, 150), 2: st(3, 300), 3: st(1, 400) },
    });
    expect(mergeFiles(m, b2)).toEqual(m);
  });
});

describe("sectionProgress", () => {
  const sec = bySection.get(sections[0].id)!;
  it("counts every right answer toward the share", () => {
    const [a, b, c] = sec;
    const p: Progress = {
      [a.id]: { s: 1, t: 1, w: false, m: 0 },
      [b.id]: { s: 0, t: 2, w: true, m: 1 },
      [c.id]: { s: LEARN_STREAK, t: 3, w: false, m: 0 },
    };
    const r = sectionProgress(sec, p);
    expect([r.learned, r.onTheWay, r.missed, r.fresh]).toEqual([1, 1, 1, sec.length - 3]);
    expect(r.share).toBeCloseTo((1 + LEARN_STREAK) / (sec.length * LEARN_STREAK));
  });
});

describe("review schedule", () => {
  const sec = bySection.get(sections[3].id)!;
  const NOW = 300_000_000;
  it("is null for words that are not learned yet", () => {
    expect(reviewDueAt({ s: 2, t: 0, w: false, m: 0, at: 1000 })).toBeNull();
    expect(reviewDueAt(undefined)).toBeNull();
  });
  it("first review comes a day (minus slack) after learning", () => {
    expect(reviewDueAt({ s: 3, t: 0, w: false, m: 0, at: 1000 })).toBe(72_001_000);
  });
  it("is due exactly at the due time, not a millisecond before", () => {
    const p: Progress = { 1: { s: 3, t: 0, w: false, m: 0, at: 1000 } };
    expect(isDue(p, 1, 72_000_999)).toBe(false);
    expect(isDue(p, 1, 72_001_000)).toBe(true);
    expect(isDue(p, 2, 1e15)).toBe(false);
  });
  it("intervals grow with the level and stop at the last one", () => {
    expect(REVIEW_DAYS).toEqual([1, 3, 7, 21, 60]);
    expect(reviewDueAt({ s: 4, t: 0, w: false, m: 0, at: 0 })).toBe(244_800_000);
    expect(reviewDueAt({ s: 7, t: 0, w: false, m: 0, at: 0 })).toBe(5_169_600_000);
    expect(reviewDueAt({ s: 20, t: 0, w: false, m: 0, at: 0 })).toBe(5_169_600_000);
    expect(DAY_MS - REVIEW_SLACK_MS).toBe(72_000_000);
  });
  it("a v1 state without `at` is due at once", () => {
    const p = migrate({ 1: 3 });
    expect(isDue(p, 1, Date.UTC(2026, 0, 1))).toBe(true);
  });
  it("counts from `r` when a state has one (restored by undo)", () => {
    expect(reviewDueAt({ s: 3, t: 0, w: false, m: 0, at: 999_000_000, r: 1000 })).toBe(72_001_000);
    expect(reviewDueAt({ s: 3, t: 0, w: false, m: 0, at: 999_000_000, r: 0 })).toBe(72_000_000);
  });
  it("a new answer drops `r`, so the review counts from the answer", () => {
    const id = items[0].id;
    const p: Progress = { [id]: { s: 3, t: 5, w: false, m: 0, at: 500, r: 100 } };
    const res = [{ card: { item: items[0], target: "x" }, chosen: "x", correct: true }];
    expect(applyResults(p, res, 1000)[id]).toEqual({ s: 4, t: 6, w: false, m: 0, at: 1000 });
  });
  it("dueQueue lists only learned, due words, most overdue first", () => {
    const [a, b, c, d] = sec;
    const p: Progress = {
      [a.id]: { s: 4, t: 1, w: false, m: 0, at: 0 },
      [b.id]: { s: 3, t: 2, w: false, m: 0, at: 0 },
      [c.id]: { s: 3, t: 3, w: false, m: 0, at: NOW },
      [d.id]: { s: 1, t: 4, w: false, m: 0, at: 0 },
    };
    expect(dueQueue(sec, p, NOW).map((i) => i.id)).toEqual([b.id, a.id]);
  });
  it("dueQueue is empty when nothing is learned", () => {
    expect(dueQueue(sec, {}, NOW)).toEqual([]);
  });
});

describe("buildReviewRound", () => {
  const NOW = Date.UTC(2026, 0, 1);
  it("is never ambiguous across sections, for many seeds", () => {
    const all: Progress = {};
    for (const i of items) all[i.id] = LEARNED;
    for (let seed = 1; seed <= 30; seed++) {
      const cards = buildReviewRound(items, all, NOW, seeded(seed));
      expect(cards.length).toBeGreaterThan(0);
      expect(cards.length).toBeLessThanOrEqual(MAX_ROUND);
      for (const a of cards)
        for (const b of cards)
          if (a !== b) expect(validTargets(a.item).has(b.target.toLocaleLowerCase("en"))).toBe(false);
      for (const c of cards) expect(isDue(all, c.item.id, NOW)).toBe(true);
    }
  });
  it("honors a fixed size", () => {
    const all: Progress = {};
    for (const i of items) all[i.id] = LEARNED;
    for (let seed = 1; seed <= 10; seed++) {
      const n = buildReviewRound(items, all, NOW, seeded(seed), 4).length;
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThanOrEqual(4);
    }
  });
  it("is empty when nothing is due", () => {
    expect(buildReviewRound(items, {}, NOW)).toEqual([]);
    const fresh: Progress = { [items[0].id]: { ...LEARNED, at: NOW } };
    expect(buildReviewRound([items[0]], fresh, NOW)).toEqual([]);
  });
});

describe("restoreBackup", () => {
  const backup = {
    takenAt: 1000,
    words: {
      1: { s: 5, t: 7, w: false, m: 1, at: 400 },
      2: { s: 1, t: 8, w: true, m: 2, at: 600 },
      3: { s: 3, t: 9, w: false, m: 0, at: 700 },
    } as Progress,
  };
  const current = { v: 1 as const, resetAt: 1000, words: { 3: { s: 1, t: 1, w: false, m: 0, at: 1500 } } as Progress };
  const restored = restoreBackup(current, backup, 2000);

  it("puts backed-up words back above the reset, keeping `t` and the old `at` as `r`", () => {
    expect(restored).toEqual({
      v: 1,
      resetAt: 1000,
      words: {
        1: { s: 5, t: 7, w: false, m: 1, at: 2000, r: 400 },
        2: { s: 1, t: 8, w: true, m: 2, at: 2000, r: 600 },
        3: { s: 1, t: 1, w: false, m: 0, at: 1500 },
      },
    });
  });
  it("keeps a word answered after the reset", () => {
    expect(restored.words[3]).toEqual(current.words[3]);
    expect(Object.keys(current.words)).toEqual(["3"]);
  });
  it("keeps the review date of a restored word", () => {
    expect(reviewDueAt(restored.words[1])).toBe(reviewDueAt(backup.words[1]));
    expect(reviewDueAt(restored.words[1])).toBe(590_400_400);
  });
  it("restored words survive a merge with the reset remote and with a stale device, in either order", () => {
    const remote = { v: 1 as const, resetAt: 1000, words: {} };
    const stale = { v: 1 as const, resetAt: 0, words: { 1: { s: 2, t: 3, w: false, m: 0, at: 300 } } };
    expect(mergeFiles(remote, restored)).toEqual(restored);
    expect(mergeFiles(restored, remote)).toEqual(restored);
    expect(mergeFiles(stale, restored)).toEqual(restored);
    expect(mergeFiles(restored, stale)).toEqual(restored);
  });
  it("stamps above the reset even when the clock is behind", () => {
    const r = restoreBackup(
      { v: 1, resetAt: 1000, words: {} },
      { takenAt: 1000, words: { 1: { s: 1, t: 1, w: false, m: 0, at: 400 } } },
      500,
    );
    expect(r.words[1]).toEqual({ s: 1, t: 1, w: false, m: 0, at: 1001, r: 400 });
    expect(mergeFiles(r, emptyFile()).words[1].at).toBe(1001);
  });
  it("a v1 state without `at` comes back due at once", () => {
    const now = Date.UTC(2026, 0, 1);
    const w = restoreBackup({ v: 1, resetAt: 1000, words: {} }, { takenAt: 1000, words: migrate({ 1: 3 }) }, now).words;
    expect(w[1]).toEqual({ s: 3, t: 0, w: false, m: 0, at: now, r: 0 });
    expect(isDue(w, 1, now)).toBe(true);
  });
  it("a second reset and undo keeps the first review base", () => {
    const again = restoreBackup(
      { v: 1, resetAt: 3000, words: {} },
      { takenAt: 3000, words: { 1: restored.words[1] } },
      4000,
    );
    expect(again.words[1]).toEqual({ s: 5, t: 7, w: false, m: 1, at: 4000, r: 400 });
  });
  it("overwrites a current entry that is not newer than the reset", () => {
    const r = restoreBackup(
      { v: 1, resetAt: 0, words: { 1: { s: 0, t: 0, w: false, m: 0, at: 1000 } } },
      { takenAt: 1000, words: { 1: { s: 4, t: 6, w: false, m: 0, at: 800 } } },
      2000,
    );
    expect(r.words[1]).toEqual({ s: 4, t: 6, w: false, m: 0, at: 2000, r: 800 });
  });
});

describe("parseBackup", () => {
  it("returns null for missing, broken or empty input", () => {
    expect(parseBackup(null)).toBeNull();
    expect(parseBackup("x")).toBeNull();
    expect(parseBackup('{"takenAt":5}')).toBeNull();
    expect(parseBackup('{"takenAt":"5","words":{}}')).toBeNull();
    expect(parseBackup('{"takenAt":5,"words":null}')).toBeNull();
    expect(parseBackup('{"takenAt":5,"words":{}}')).toBeNull();
  });
  it("reads a valid backup", () => {
    expect(parseBackup('{"takenAt":5,"words":{"1":{"s":1,"t":2,"w":false,"m":0,"at":3}}}')).toEqual({
      takenAt: 5,
      words: { 1: { s: 1, t: 2, w: false, m: 0, at: 3 } },
    });
  });
});

describe("countdown", () => {
  const c = startCountdown(60_000, 1_000);
  const p = pauseCountdown(c, 11_000);

  it("counts down from the start", () => {
    expect(remaining(c, 1_000)).toBe(60_000);
    expect(remaining(c, 11_000)).toBe(50_000);
    expect(remaining(c, 61_000)).toBe(0);
    expect(remaining(c, 99_000)).toBe(0);
  });

  it("freezes while paused", () => {
    expect(p).toEqual({ left: 50_000, endsAt: null });
    expect(remaining(p, 1_000_000)).toBe(50_000);
  });

  it("resumes from the frozen remainder", () => {
    const r = resumeCountdown(p, 1_000_000);
    expect(r.endsAt).toBe(1_050_000);
    expect(remaining(r, 1_020_000)).toBe(30_000);
    expect(remaining(r, 1_050_000)).toBe(0);
  });

  it("pause and resume are idempotent", () => {
    expect(pauseCountdown(p, 20_000)).toEqual(p);
    expect(resumeCountdown(c, 5_000)).toEqual(c);
  });

  it("a pause after time ran out stays at zero", () => {
    const z = pauseCountdown(startCountdown(60_000, 0), 70_000);
    expect(z).toEqual({ left: 0, endsAt: null });
    expect(remaining(resumeCountdown(z, 80_000), 80_000)).toBe(0);
  });

  it("does not mutate its input", () => {
    pauseCountdown(c, 11_000);
    expect(c).toEqual({ left: 60_000, endsAt: 61_000 });
  });
});

describe("roundSeconds", () => {
  it("is 15 s per pair, never under 90 s", () => {
    const table: [number, number][] = [[1, 90], [4, 90], [5, 90], [6, 90], [7, 105], [8, 120]];
    for (const [pairs, secs] of table) expect(roundSeconds(pairs)).toBe(secs);
  });
});
