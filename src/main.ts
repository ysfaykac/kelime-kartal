import "@fontsource-variable/figtree";
import "./style.css";
import { importRawKey, open, openWithKey, Sealed } from "./crypto";
import { classifySyncError, pushMerged, retryDelay, SyncConfig, SyncProblem } from "./sync";
import {
  applyResults,
  buildReviewRound,
  buildRound,
  Card,
  dueQueue,
  grade,
  isUnlocked,
  Item,
  isLearned,
  dropRow,
  joinPiece,
  tapAction,
  PieceRef,
  mergeFiles,
  migrate,
  parseBackup,
  Progress,
  restoreBackup,
  ResetBackup,
  rightColumn,
  Section,
  sectionProgress,
  sectionStats,
  startCountdown,
  remaining,
  pauseCountdown,
  resumeCountdown,
  parseRoundSize,
  roundSeconds,
  ROUND_SIZE_CHOICES,
} from "./logic";

// Filled by setData() once the word list is decrypted.
let items: Item[] = [];
let sections: Section[] = [];
const bySection = new Map<string, Item[]>();
/** lower-cased English word -> item, for dictionary lookups of left and right tiles */
const byWord = new Map<string, Item>();

/** Sync settings shipped inside the encrypted file; null = progress stays on this device only. */
let syncCfg: SyncConfig | null = null;

function setData(json: string) {
  const d = JSON.parse(json) as { items: Item[]; sections: Section[]; sync?: SyncConfig };
  syncCfg = d.sync ?? null;
  items = d.items;
  sections = d.sections;
  for (const i of items) {
    bySection.set(i.section, [...(bySection.get(i.section) ?? []), i]);
    byWord.set(i.word.toLocaleLowerCase("en"), i);
  }
}

// ---------- storage ----------
const KEY_PROGRESS = "kk.progress.v1"; // values migrated on load, see migrate()
const KEY_OPEN_ALL = "kk.openAll.v1";
const KEY_ROUND_SIZE = "kk.roundSize.v1";
/** AES key derived from the password, so this device does not ask again */
const KEY_DEVICE = "kk.key.v1";

function loadProgress(): Progress {
  try {
    return migrate(JSON.parse(localStorage.getItem(KEY_PROGRESS) ?? "{}"));
  } catch {
    return {};
  }
}
const KEY_RESET = "kk.resetAt.v1";
let progress = loadProgress();
/** progress saved by the last "reset all" on this device, kept until undone or replaced */
const KEY_BACKUP = "kk.backup.v1";
let backup: ResetBackup | null = parseBackup(localStorage.getItem(KEY_BACKUP));
let undoing = false;
let resetAt = Number(localStorage.getItem(KEY_RESET) ?? 0);
let openAll = localStorage.getItem(KEY_OPEN_ALL) === "1";
let roundPref = parseRoundSize(localStorage.getItem(KEY_ROUND_SIZE));

function saveLocal() {
  localStorage.setItem(KEY_PROGRESS, JSON.stringify(progress));
  localStorage.setItem(KEY_RESET, String(resetAt));
}
/** Save on this device and queue a sync to the repo. */
function saveProgress() {
  saveLocal();
  void sync();
}

// ---------- sync ----------
type SyncStatus = "off" | "busy" | "ok" | "error" | "auth" | "corrupt" | "failed";
let syncStatus: SyncStatus = "off";
const syncLabel = document.createElement("span");
const SYNC_TEXT: Record<SyncStatus, string> = {
  off: "Sadece bu cihazda kayıtlı",
  busy: "Eşitleniyor",
  ok: "Tüm cihazlarda eşit",
  error: "Eşitlenemedi · bu cihazda kayıtlı, sonra tekrar denenecek",
  auth: "Eşitleme izni geçersiz · bu cihazda kayıtlı, token yenilenmeli",
  corrupt: "Eşitleme dosyası okunamadı · bu cihazda kayıtlı",
  failed: "Eşitlenemedi · bu cihazda kayıtlı",
};
const STATUS_OF: Record<SyncProblem, SyncStatus> = {
  retry: "error",
  auth: "auth",
  corrupt: "corrupt",
  other: "failed",
};
function setSync(st: SyncStatus) {
  syncStatus = st;
  syncLabel.className = `sync sync-${st}`;
  syncLabel.textContent = SYNC_TEXT[st];
}
setSync("off");

// At most one pending retry timer; a new sync attempt replaces it.
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryCount = 0;
function clearRetry() {
  clearTimeout(retryTimer);
  retryTimer = undefined;
}
function scheduleRetry() {
  const ms = retryDelay(retryCount);
  if (ms === null) return; // stop; online, visibility or the next round will try again
  retryCount++;
  clearRetry();
  retryTimer = setTimeout(() => {
    retryTimer = undefined;
    void sync().then(() => onHome && renderHome());
  }, ms);
}

let syncChain: Promise<void> = Promise.resolve();
/** Merge this device's progress with the repo copy; runs one at a time. */
function sync(): Promise<void> {
  const cfg = syncCfg;
  if (!cfg) return Promise.resolve();
  clearRetry();
  syncChain = syncChain.then(async () => {
    setSync("busy");
    try {
      const merged = await pushMerged(cfg, { v: 1, resetAt, words: progress });
      // keep answers given while the request was running
      const local = { v: 1 as const, resetAt, words: progress };
      const both = mergeFiles(merged, local);
      progress = both.words;
      resetAt = both.resetAt;
      saveLocal();
      retryCount = 0;
      clearRetry();
      setSync("ok");
    } catch (e) {
      const problem = classifySyncError(e);
      setSync(STATUS_OF[problem]);
      if (problem === "retry") scheduleRetry();
      else retryCount = 0;
    }
  });
  return syncChain;
}

// ---------- tiny DOM helpers ----------
type Child = Node | string | null | false;
function h(tag: string, attrs: Record<string, unknown> = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "class") el.className = String(v);
    else if (v === true) el.setAttribute(k, "");
    else if (v !== false && v != null) el.setAttribute(k, String(v));
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

// Lucide icon paths (static strings, ISC licence)
const ICONS = {
  lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  back: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  book: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
};
function icon(name: keyof typeof ICONS): HTMLElement {
  const span = h("span", { class: "icon", "aria-hidden": "true" });
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return span;
}

const app = document.getElementById("app")!;
/** Countdown of the running round; any screen change stops it. */
let roundTimer: number | undefined;
/** Pause/resume hooks of the running round's countdown; unset when no round is counting. */
let roundClock: { pause(): void; resume(): void } | undefined;
let onHome = false;
function show(...nodes: HTMLElement[]) {
  onHome = false;
  clearInterval(roundTimer);
  roundClock = undefined;
  app.replaceChildren(...nodes);
  window.scrollTo(0, 0);
}

/** "%26" — share of the section, where each right answer counts a third of a word */
function percentText(s: Section) {
  return `%${Math.round(sectionProgress(bySection.get(s.id)!, progress).share * 100)}`;
}
/** "0 öğrenildi · 86 öğreniliyor · 25 hatalı" (zero parts left out, except "öğrenildi") */
function detailText(s: Section) {
  const r = sectionProgress(bySection.get(s.id)!, progress);
  return [
    `${r.learned}/${r.total} öğrenildi`,
    r.onTheWay ? `${r.onTheWay} öğreniliyor` : "",
    r.missed ? `${r.missed} hatalı` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

const sectionMeta = (s: Section) =>
  [`${sections.indexOf(s) + 1}. bölüm`, s.part && `kısım ${s.part}`].filter(Boolean).join(" · ");

// ---------- home ----------
function renderHome() {
  renderHomeScreen();
  onHome = true;
}

/**
 * Put the backed-up progress back. Sync first, so answers given on another device
 * after the reset are pulled in and kept by restoreBackup instead of being overwritten.
 */
async function undoReset() {
  if (undoing) return;
  undoing = true;
  try {
    await Promise.race([sync(), new Promise((r) => setTimeout(r, 6000))]);
    const b = backup;
    if (!b) return;
    const f = restoreBackup({ v: 1, resetAt, words: progress }, b, Date.now());
    progress = f.words;
    backup = null;
    localStorage.removeItem(KEY_BACKUP);
    saveProgress();
    if (onHome) renderHome();
  } finally {
    undoing = false;
  }
}

function renderHomeScreen() {
  const learnedTotal = items.filter((i) => isLearned(progress, i.id)).length;
  const list = h("ol", { class: "sections" });
  const due = dueCount();
  sections.forEach((s, idx) => {
    const st = sectionStats(bySection.get(s.id)!, progress);
    const open = openAll || isUnlocked(sections, idx, bySection, progress);
    const pct = Math.round(sectionProgress(bySection.get(s.id)!, progress).share * 100);
    list.append(
      h(
        "li",
        {},
        h(
          "button",
          {
            class: `section${open ? "" : " locked"}${st.done ? " done" : ""}`,
            disabled: !open,
            onclick: () => startSection(s),
          },
          h(
            "span",
            { class: "body" },
            h("span", { class: "meta" }, sectionMeta(s)),
            h("span", { class: "title" }, s.name),
            h("span", { class: "bar" }, h("span", { style: `width:${pct}%` })),
            open && pct > 0 ? h("span", { class: "detail" }, detailText(s)) : null,
          ),
          open ? h("span", { class: "count" }, percentText(s)) : icon("lock"),
        ),
      ),
    );
  });

  show(
    h(
      "header",
      { class: "top" },
      h(
        "div",
        {},
        h("h1", {}, "Kelime Kartal"),
        h("p", { class: "muted" }, `${learnedTotal} / ${items.length} kelime öğrenildi`),
        syncLabel,
      ),
      h("button", { class: "btn", onclick: renderSearch }, icon("search"), "Ara"),
    ),
    ...[
      backup
        ? h(
            "p",
            { class: "muted small" },
            "İlerleme sıfırlandı · ",
            h("button", { class: "link", onclick: undoReset }, "Geri al"),
          )
        : null,
      due
        ? h(
            "button",
            { class: "section review", onclick: startReview },
            h(
              "span",
              { class: "body" },
              h("span", { class: "meta" }, "Tekrar"),
              h("span", { class: "title" }, `${due} kelime tekrar bekliyor`),
            ),
            h("span", { class: "count" }, String(due)),
          )
        : null,
    ].filter((n): n is HTMLElement => n !== null),
    list,
    h(
      "footer",
      {},
      h(
        "label",
        { class: "check" },
        h("input", {
          type: "checkbox",
          checked: openAll,
          onchange: (e: Event) => {
            openAll = (e.target as HTMLInputElement).checked;
            localStorage.setItem(KEY_OPEN_ALL, openAll ? "1" : "0");
            renderHome();
          },
        }),
        "Tüm bölümleri aç",
      ),
      h(
        "label",
        { class: "check" },
        "Tur boyu",
        h(
          "select",
          {
            onchange: (e: Event) => {
              roundPref = parseRoundSize((e.target as HTMLSelectElement).value);
              try {
                localStorage.setItem(KEY_ROUND_SIZE, String(roundPref));
              } catch {
                alert("Tur boyu bu cihazda kaydedilemedi; yalnızca bu oturumda geçerli.");
              }
            },
          },
          h("option", { value: "auto", selected: roundPref === "auto" }, "Otomatik (4→8)"),
          ...ROUND_SIZE_CHOICES.map((n) => h("option", { value: String(n), selected: roundPref === n }, String(n))),
        ),
      ),
      h(
        "button",
        {
          class: "link danger",
          onclick: () => {
            if (confirm("Tüm ilerleme silinsin mi?")) {
              const now = Date.now();
              // an empty second reset must not wipe the earlier backup
              if (Object.keys(progress).length > 0) {
                backup = { takenAt: now, words: progress };
                localStorage.setItem(KEY_BACKUP, JSON.stringify(backup));
              }
              progress = {};
              resetAt = now;
              saveProgress();
              renderHome();
            }
          },
        },
        "İlerlemeyi sıfırla",
      ),
      h(
        "button",
        {
          class: "link",
          onclick: () => {
            localStorage.removeItem(KEY_DEVICE);
            location.reload();
          },
        },
        "Çıkış yap",
      ),
    ),
  );
}

// ---------- round ----------
function startSection(s: Section) {
  const sec = bySection.get(s.id)!;
  if (sectionStats(sec, progress).done) return renderDone(s);
  renderRound(sectionCtx(s), buildRound(sec, progress, Math.random, roundPref));
}

/** What a round screen needs to know about where its cards come from (a section, or the review pool). */
interface RoundCtx {
  meta: string; // small line above the title
  title: string;
  count: () => string; // right side of the header, redrawn after grading
  detail: () => string; // line under the title
  nextLabel: () => string; // button after grading
  next: () => void; // what that button does
}
function sectionCtx(s: Section): RoundCtx {
  return {
    meta: sectionMeta(s),
    title: s.name,
    count: () => percentText(s),
    detail: () =>
      roundPref === "auto" ? `${detailText(s)} · tur öğrendikçe 4'ten 8'e büyür` : detailText(s),
    nextLabel: () => (sectionStats(bySection.get(s.id)!, progress).done ? "Bölümü bitir" : "Devam"),
    next: () => startSection(s),
  };
}

const dueCount = () => dueQueue(items, progress, Date.now()).length;
function reviewCtx(): RoundCtx {
  return {
    meta: "Tekrar",
    title: "Öğrenilen kelimeler",
    count: () => String(dueCount()),
    detail: () => (dueCount() ? `${dueCount()} kelime tekrar bekliyor` : "Tekrar bekleyen kelime kalmadı"),
    nextLabel: () => (dueCount() ? "Devam" : "Tekrarı bitir"),
    next: startReview,
  };
}
/** One review round from learned words that are due, across all sections; home when none are left. */
function startReview() {
  const cards = buildReviewRound(items, progress, Date.now(), Math.random, roundPref);
  if (!cards.length) return renderHome();
  renderRound(reviewCtx(), cards);
}

/** Drop zone at the top of the round screen: drag a word onto it to see its Turkish meaning. */
function makeDictionary() {
  const zone = h("div", { class: "dict-zone locked", "aria-live": "polite" });
  const hint = (text: string) => zone.replaceChildren(icon("book"), h("span", { class: "muted" }, text));
  hint("Sözlük · eşleştirmeler bitince açılır");
  return {
    el: zone,
    enabled: false,
    enable() {
      this.enabled = true;
      zone.classList.remove("locked");
      zone.dataset.drop = "dict";
      hint("Sözlük açık · bir kelimeyi buraya sürükle");
    },
    lookup(text: string) {
      const it = byWord.get(text.toLocaleLowerCase("en"));
      zone.classList.add("filled");
      zone.replaceChildren(
        h("span", { class: "dict-word" }, text),
        h("span", { class: "dict-tr" }, it ? it.tr : "Sözlükte yok"),
      );
    },
  };
}

const DRAG_PX = 6;
/** A drop counts as soon as the dragged piece reaches this far into a target (sideways). */
const SNAP_PX = 16;

/**
 * Pointer-based drag (mouse and touch) that moves the piece itself under the
 * finger. Drop targets are elements with a data-drop attribute; the one the
 * dragged piece covers most (at least SNAP_PX into it) gets the "hover" class. A press that moves less than DRAG_PX is a
 * tap and calls onTap instead. The caller redraws after onDrop and animates the
 * pieces from where they were (see flipFrom), so a dropped piece slides into
 * place or back.
 */
function dragPiece(
  down: PointerEvent,
  piece: HTMLElement,
  onDrop: (target: HTMLElement | null) => void,
  onTap?: () => void,
) {
  if (down.button !== 0) return;
  down.preventDefault();
  const x0 = down.clientX;
  const y0 = down.clientY;
  let lifted = false;
  let over: HTMLElement | null = null;

  const side = piece.dataset.drop?.split(":")[0];
  /** The other-column piece (or dictionary) the dragged piece covers most, at least SNAP_PX into it; falls back to what is under the pointer. */
  const targetAt = (e: PointerEvent) => {
    const a = piece.getBoundingClientRect();
    let best: HTMLElement | null = null;
    let bestArea = 0;
    document.querySelectorAll<HTMLElement>("[data-drop]").forEach((el) => {
      if (el === piece || (side && el.dataset.drop!.startsWith(side + ":"))) return;
      const b = el.getBoundingClientRect();
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const hgt = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      const area = w >= SNAP_PX && hgt > 0 ? w * hgt : 0;
      if (area > bestArea) {
        best = el;
        bestArea = area;
      }
    });
    return (
      best ??
      (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-drop]") ??
      null
    );
  };
  const setOver = (t: HTMLElement | null) => {
    if (t === over) return;
    over?.classList.remove("hover");
    over = t;
    over?.classList.add("hover");
  };
  const move = (e: PointerEvent) => {
    const dx = e.clientX - x0;
    const dy = e.clientY - y0;
    if (!lifted && Math.hypot(dx, dy) < DRAG_PX) return;
    if (!lifted) {
      lifted = true;
      piece.classList.add("lifted"); // pointer-events: none, so elementFromPoint sees what is below
    }
    piece.style.transform = `translate(${dx}px, ${dy}px) scale(1.04)`;
    setOver(targetAt(e));
  };
  const up = (e: PointerEvent) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    if (!lifted) {
      if (e.type === "pointerup") onTap?.();
      return;
    }
    const t = e.type === "pointerup" ? targetAt(e) : null;
    setOver(null);
    onDrop(t); // the caller redraws; the old (lifted) position is read before that
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}

/** Rects of all keyed pieces, read before a redraw. */
function snapshot(root: HTMLElement) {
  const m = new Map<string, DOMRect>();
  root.querySelectorAll<HTMLElement>("[data-key]").forEach((el) => m.set(el.dataset.key!, el.getBoundingClientRect()));
  return m;
}

/** FLIP: after a redraw, slide each keyed piece from its old position to its new one. */
function flipFrom(root: HTMLElement, before: Map<string, DOMRect>) {
  root.querySelectorAll<HTMLElement>("[data-key]").forEach((el) => {
    const b = before.get(el.dataset.key!);
    if (!b) return;
    const a = el.getBoundingClientRect();
    const dx = b.left + b.width / 2 - (a.left + a.width / 2);
    const dy = b.top + b.height / 2 - (a.top + a.height / 2);
    const scale = b.width / a.width;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(scale - 1) < 0.01) return;
    el.animate(
      [{ transform: `translate(${dx}px, ${dy}px) scale(${scale})` }, { transform: "none" }],
      { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  });
}

/**
 * Puzzle board: words on the left, synonyms (or Turkish meanings) on the right,
 * facing each other. Drag any piece onto any piece of the other column: the
 * dragged piece moves into that row (swapping with the piece there) and the two
 * lock together. Or tap a piece to select it, then tap a piece of the other column to pair them (Enter/Space from the keyboard); tapping the selected piece again unlocks its row. Dropping a piece anywhere but on the other column leaves the board as it was.
 */
function renderRound(ctx: RoundCtx, cards: Card[]) {
  let leftOrder = cards.map((c) => c.item.id); // row -> item id
  let rightOrder = rightColumn(cards); // row -> right text
  let joined = new Set<number>(); // rows whose two pieces are locked together
  let verdict: Map<number, boolean> | null = null; // set after "Bitir"
  let selected: PieceRef | null = null; // piece picked by a tap or Enter, waiting for its partner

  const dict = makeDictionary();
  const timer = h("div", { class: "timer", hidden: true });
  const count = h("span", { class: "count" });
  const detail = h("p", { class: "meta" });
  const hint = h("p", { class: "muted small hint" });
  const rows = h("div", { class: "rows" });
  const actions = h("div", { class: "actions" });

  const wordOf = (id: number) => cards.find((c) => c.item.id === id)!.item.word;
  const pairs = () => {
    const out: Record<number, string> = {};
    for (const r of joined) out[leftOrder[r]] = rightOrder[r];
    return out;
  };

  /** Move the piece at (side, from) into row `to` of the same side and lock row `to`. */
  function join(side: "L" | "R", from: number, to: number) {
    if (side === "L") ({ col: leftOrder, joined } = joinPiece(leftOrder, joined, from, to));
    else ({ col: rightOrder, joined } = joinPiece(rightOrder, joined, from, to));
  }

  /** Tap or Enter/Space on a piece: select it, pair the selected piece with it, or unlock (see tapAction). */
  function tap(side: "L" | "R", row: number) {
    if (verdict) return;
    const a = tapAction(selected, { side, row }, joined.has(row));
    selected = a.kind === "select" ? a.piece : null;
    if (a.kind === "unlock") joined.delete(a.row);
    else if (a.kind === "join") join(a.side, a.from, a.to);
    draw();
  }

  function onDrop(side: "L" | "R", from: number, target: HTMLElement | null) {
    selected = null;
    const to = dropRow(side, target?.dataset.drop);
    if (to !== null) join(side, from, to);
    draw(); // anything but an other-column piece changes nothing: the piece slides back, still locked if it was
  }

  function piece(side: "L" | "R", row: number, text: string) {
    const mark = verdict && joined.has(row) ? verdict.get(leftOrder[row])! : verdict && side === "L" ? false : null;
    const picked = !verdict && selected?.side === side && selected.row === row;
    const el = h(
      "div",
      {
        class: `piece ${side === "L" ? "word" : "target"}${mark === null ? "" : mark ? " ok" : " bad"}${picked ? " selected" : ""}`,
        "aria-pressed": verdict ? null : String(picked),
        role: "button",
        tabindex: "0",
        "data-drop": verdict ? null : `${side}:${row}`,
        "data-key": side === "L" ? `L:${leftOrder[row]}` : `R:${text}`,
      },
      h("span", { class: "tile-text" }, text),
    );
    el.addEventListener("pointerdown", (e) => {
      if (verdict)
        return dragPiece(e, el, (t) => {
          if (t?.dataset.drop === "dict") dict.lookup(text);
          draw(); // slide back into the board
        });
      dragPiece(
        e,
        el,
        (t) => onDrop(side, row, t),
        () => tap(side, row),
      );
    });
    el.addEventListener("keydown", (e) => {
      if (verdict) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault(); // Space would scroll the page
        tap(side, row);
      } else if (e.key === "Escape" && selected) {
        selected = null;
        draw();
      }
    });
    return el;
  }

  function draw() {
    const active = document.activeElement as HTMLElement | null;
    const focusKey = active && rows.contains(active) ? active.dataset.key : undefined;
    const before = snapshot(rows);
    rows.replaceChildren(
      ...leftOrder.map((id, r) => {
        const locked = joined.has(r);
        const mark = verdict ? (locked ? verdict.get(id)! : false) : null; // unlocked at the end = wrong
        return h(
          "div",
          { class: `row${locked ? " joined" : ""}${mark === null ? "" : mark ? " ok" : " bad"}` },
          piece("L", r, wordOf(id)),
          piece("R", r, rightOrder[r]),
          mark === null ? null : icon(mark ? "check" : "x"),
        );
      }),
    );

    flipFrom(rows, before);
    if (focusKey) [...rows.querySelectorAll<HTMLElement>("[data-key]")].find((el) => el.dataset.key === focusKey)?.focus({ preventScroll: true });
    count.textContent = ctx.count();
    detail.textContent = ctx.detail();
    hint.textContent = verdict
      ? "Bir kelimeyi sözlüğe sürükleyip Türkçesine bakabilirsin"
      : "Bir parçayı karşı taraftaki eşinin üzerine sürükle ya da ikisine sırayla dokun";
    if (verdict) {
      const ok = [...verdict.values()].filter(Boolean).length;
      actions.replaceChildren(
        h("span", { class: "score" }, `${ok}/${cards.length} doğru`),
        h("button", { class: "btn primary", onclick: ctx.next }, ctx.nextLabel()),
      );
    } else {
      actions.replaceChildren(
        h("button", { class: "btn primary", disabled: joined.size !== cards.length, onclick: finish }, "Bitir"),
      );
    }
  }

  /** Grade the round ("Bitir" or time-out): rows not locked together count as wrong. Opens the dictionary. */
  function finish() {
    if (verdict) return;
    clearInterval(roundTimer);
    roundClock = undefined;
    timer.hidden = true;
    const results = grade(cards, pairs());
    progress = applyResults(progress, results);
    saveProgress();
    verdict = new Map(results.map((r) => [r.card.item.id, r.correct]));
    dict.enable();
    draw();
  }

  /** roundSeconds(pairs) to make the pairs, shown only as a shrinking bar (no seconds); at 0 the round is graded as it stands. */
  function startRoundTimer() {
    const total = roundSeconds(cards.length) * 1000;
    let clock = startCountdown(total, Date.now());
    const fill = h("span", { class: "timer-fill" });
    timer.replaceChildren(h("span", { class: "timer-bar", role: "progressbar", "aria-label": "Kalan süre" }, fill));
    timer.hidden = false;
    const tick = () => {
      const left = remaining(clock, Date.now());
      fill.style.transform = `scaleX(${left / total})`;
      timer.classList.toggle("low", left <= 5000);
      if (left === 0) finish();
    };
    tick();
    roundTimer = window.setInterval(tick, 200);
    roundClock = {
      pause: () => (clock = pauseCountdown(clock, Date.now())),
      resume: () => {
        clock = resumeCountdown(clock, Date.now());
        tick();
      },
    };
  }

  draw();
  show(
    h(
      "header",
      { class: "top" },
      h("button", { class: "btn icon-only", "aria-label": "Bölümler", onclick: renderHome }, icon("back")),
      h("div", { class: "grow" }, h("p", { class: "meta" }, ctx.meta), h("h2", {}, ctx.title), detail),
      count,
    ),
    timer,
    dict.el,
    hint,
    rows,
    actions,
  );
  startRoundTimer(); // after show(), which stops any previous timer
}

function renderDone(s: Section) {
  const idx = sections.indexOf(s);
  const next = sections[idx + 1];
  show(
    h(
      "header",
      { class: "done-head" },
      h("p", { class: "meta" }, sectionMeta(s)),
      h("h2", {}, "Bölüm tamamlandı"),
      h("p", { class: "muted" }, `${s.name}: ${s.count} kelimenin hepsi öğrenildi`),
    ),
    h(
      "div",
      { class: "actions" },
      h(
        "button",
        {
          class: "btn",
          onclick: () => {
            if (!confirm(`"${s.name}" bölümündeki ilerleme silinsin mi?`)) return;
            // overwrite instead of delete, so the reset wins when devices merge
            const now = Date.now();
            for (const i of bySection.get(s.id)!) progress[i.id] = { s: 0, t: 0, w: false, m: 0, at: now };
            saveProgress();
            startSection(s);
          },
        },
        "Bölümü tekrarla",
      ),
      next
        ? h("button", { class: "btn primary", onclick: () => startSection(next) }, "Sonraki bölüm")
        : h("button", { class: "btn primary", onclick: renderHome }, "Bölümler"),
    ),
  );
}

// ---------- search ----------
function renderSearch() {
  const input = h("input", { type: "search", placeholder: "İngilizce ya da Türkçe" }) as HTMLInputElement;
  const list = h("ul", { class: "search-list" });
  const fold = (s: string) => s.toLocaleLowerCase("tr");

  function draw() {
    const q = fold(input.value.trim());
    const hits = (q ? items.filter((i) => fold(i.word).includes(q) || fold(i.tr).includes(q)) : items).slice(0, 150);
    list.replaceChildren(
      ...hits.map((i) =>
        h(
          "li",
          {},
          h("span", { class: "dict-word" }, i.word),
          h("span", { class: "dict-tr" }, i.tr),
          i.syn.length ? h("span", { class: "muted small" }, i.syn.join(", ")) : null,
        ),
      ),
    );
  }
  input.addEventListener("input", draw);
  draw();
  show(
    h(
      "header",
      { class: "top" },
      h("button", { class: "btn icon-only", "aria-label": "Bölümler", onclick: renderHome }, icon("back")),
      h("h2", { class: "grow" }, "Kelime ara"),
    ),
    input,
    list,
  );
  input.focus();
}

// ---------- password gate ----------
async function fetchSealed(): Promise<Sealed> {
  const res = await fetch("./words.enc.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(`words.enc.json: HTTP ${res.status}`);
  return res.json();
}

function renderLogin(sealed: Sealed) {
  const input = h("input", {
    type: "password",
    autocomplete: "current-password",
    placeholder: "Şifre",
    "aria-label": "Şifre",
  }) as HTMLInputElement;
  const error = h("p", { class: "login-error", role: "alert" });
  const submit = h("button", { class: "btn primary", type: "submit" }, "Giriş") as HTMLButtonElement;
  const form = h(
    "form",
    { class: "login" },
    h("h1", {}, "Kelime Kartal"),
    h("p", { class: "muted" }, "Devam etmek için şifreyi gir"),
    input,
    error,
    submit,
  );
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!input.value) return;
    submit.disabled = true;
    submit.textContent = "Açılıyor";
    error.textContent = "";
    try {
      const { text, rawKey } = await open(sealed, input.value);
      localStorage.setItem(KEY_DEVICE, rawKey);
      setData(text);
      await syncThenHome();
    } catch {
      error.textContent = "Şifre yanlış";
      submit.disabled = false;
      submit.textContent = "Giriş";
      input.select();
    }
  });
  show(form);
  input.focus();
}

/** First sync before showing progress; gives up after a few seconds and uses the local copy. */
async function syncThenHome() {
  if (syncCfg) {
    show(h("p", { class: "muted loading" }, "İlerleme yükleniyor"));
    await Promise.race([sync(), new Promise((r) => setTimeout(r, 6000))]);
  }
  renderHome();
}

// Coming back to the tab (e.g. after studying on the phone): refresh the home screen.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !onHome || !syncCfg) return;
  void sync().then(() => onHome && renderHome());
});

// Leaving the tab mid-round (call, app switch): stop the clock so the round isn't graded while away.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") roundClock?.pause();
  else roundClock?.resume();
});

// Back online after an outage: retry now instead of waiting for the backoff.
window.addEventListener("online", () => {
  if (syncStatus !== "error" || !syncCfg) return;
  retryCount = 0;
  void sync().then(() => onHome && renderHome());
});

async function boot() {
  let sealed: Sealed;
  try {
    sealed = await fetchSealed();
  } catch (e) {
    show(h("p", { class: "login-error" }, `Kelime listesi yüklenemedi: ${(e as Error).message}`));
    return;
  }
  const saved = localStorage.getItem(KEY_DEVICE);
  if (saved) {
    try {
      setData(await openWithKey(sealed, await importRawKey(saved)));
      return await syncThenHome();
    } catch {
      localStorage.removeItem(KEY_DEVICE); // password changed since: ask again
    }
  }
  renderLogin(sealed);
}

boot();
