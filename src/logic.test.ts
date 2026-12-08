import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import {
  applyResults,
  buildRound,
  grade,
  isLearned,
  isMissed,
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
  sectionProgress,
  Section,
  validTargets,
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
    p = applyResults(p, grade([card], {}));
    expect(p[card.item.id].s).toBe(0);
    expect(isMissed(p, card.item.id)).toBe(true);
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
