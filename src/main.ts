import "@fontsource-variable/figtree";
import "./style.css";
import { importRawKey, open, openWithKey, Sealed } from "./crypto";
import { pushMerged, SyncConfig } from "./sync";
import {
  applyResults,
  buildRound,
  Card,
  grade,
  isUnlocked,
  Item,
  isLearned,
  isMissed,
  mergeFiles,
  migrate,
  Progress,
  rightColumn,
  Section,
  sectionStats,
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
let resetAt = Number(localStorage.getItem(KEY_RESET) ?? 0);
let openAll = localStorage.getItem(KEY_OPEN_ALL) === "1";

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
type SyncStatus = "off" | "busy" | "ok" | "error";
let syncStatus: SyncStatus = "off";
const syncLabel = document.createElement("span");
const SYNC_TEXT: Record<SyncStatus, string> = {
  off: "Sadece bu cihazda kayıtlı",
  busy: "Eşitleniyor",
  ok: "Tüm cihazlarda eşit",
  error: "Eşitlenemedi · bu cihazda kayıtlı, sonra tekrar denenecek",
};
function setSync(st: SyncStatus) {
  syncStatus = st;
  syncLabel.className = `sync sync-${st}`;
  syncLabel.textContent = SYNC_TEXT[st];
}
setSync("off");

let syncChain: Promise<void> = Promise.resolve();
/** Merge this device's progress with the repo copy; runs one at a time. */
function sync(): Promise<void> {
  const cfg = syncCfg;
  if (!cfg) return Promise.resolve();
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
      setSync("ok");
    } catch {
      setSync("error");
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
let onHome = false;
function show(...nodes: HTMLElement[]) {
  onHome = false;
  clearInterval(roundTimer);
  app.replaceChildren(...nodes);
  window.scrollTo(0, 0);
}

const missedIn = (s: Section) => bySection.get(s.id)!.filter((i) => isMissed(progress, i.id)).length;
function countText(s: Section) {
  const st = sectionStats(bySection.get(s.id)!, progress);
  const missed = missedIn(s);
  return `${st.learned}/${st.total}` + (missed ? ` · ${missed} hatalı` : "");
}

const sectionMeta = (s: Section) =>
  [`${sections.indexOf(s) + 1}. bölüm`, s.part && `kısım ${s.part}`].filter(Boolean).join(" · ");

// ---------- home ----------
function renderHome() {
  renderHomeScreen();
  onHome = true;
}

function renderHomeScreen() {
  const learnedTotal = items.filter((i) => isLearned(progress, i.id)).length;
  const list = h("ol", { class: "sections" });
  sections.forEach((s, idx) => {
    const st = sectionStats(bySection.get(s.id)!, progress);
    const open = openAll || isUnlocked(sections, idx, bySection, progress);
    const pct = Math.round((st.learned / st.total) * 100);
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
          ),
          open ? h("span", { class: "count" }, countText(s)) : icon("lock"),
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
        "button",
        {
          class: "link danger",
          onclick: () => {
            if (confirm("Tüm ilerleme silinsin mi?")) {
              progress = {};
              resetAt = Date.now();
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
  renderRound(s, buildRound(sec, progress));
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
      hint("Sözlük açık · bir kelimeyi buraya sürükle");
    },
    hover(on: boolean) {
      zone.classList.toggle("hover", on);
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

type Dict = ReturnType<typeof makeDictionary>;

/**
 * Pointer-based drag (mouse and touch). A press that moves less than
 * DRAG_PX stays a normal click, so tapping to pair keeps working.
 */
const DRAG_PX = 8;
const MATCH_SECONDS = 30;
function makeDraggable(tile: HTMLElement, text: string, dict: Dict) {
  tile.addEventListener("pointerdown", (down) => {
    if (down.button !== 0 || !dict.enabled) return;
    const x0 = down.clientX;
    const y0 = down.clientY;
    let ghost: HTMLElement | null = null;

    const overZone = (e: PointerEvent) => {
      const r = dict.el.getBoundingClientRect();
      return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    };
    const move = (e: PointerEvent) => {
      if (!ghost && Math.hypot(e.clientX - x0, e.clientY - y0) < DRAG_PX) return;
      if (!ghost) {
        ghost = h("div", { class: "ghost" }, text);
        document.body.append(ghost);
        tile.classList.add("dragging");
      }
      ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -50%)`;
      dict.hover(overZone(e));
    };
    const up = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (!ghost) return;
      ghost.remove();
      tile.classList.remove("dragging");
      dict.hover(false);
      if (e.type === "pointerup" && overZone(e)) dict.lookup(text);
      // Swallow the click the browser may fire right after this pointerup (drop on the tile itself),
      // but only for this event loop turn, so the next real tap still works.
      const swallow = (c: Event) => c.stopImmediatePropagation();
      tile.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => tile.removeEventListener("click", swallow, { capture: true }), 0);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  });
}

function renderRound(s: Section, cards: Card[]) {
  const right = rightColumn(cards);
  const pairs: Record<number, string> = {}; // item id -> right text
  let selLeft: number | null = null;
  let selRight: string | null = null;
  let verdict: Map<number, boolean> | null = null; // set after "Bitir"

  const dict = makeDictionary();
  const timer = h("div", { class: "timer", hidden: true });
  const count = h("span", { class: "count" });
  const leftCol = h("div", { class: "col" });
  const rightCol = h("div", { class: "col" });
  const actions = h("div", { class: "actions" });

  const pairNo = (id: number) => cards.findIndex((c) => c.item.id === id) + 1;
  const ownerOf = (text: string) => {
    const id = Object.keys(pairs).find((k) => pairs[+k] === text);
    return id === undefined ? null : +id;
  };

  function tryPair() {
    if (selLeft === null || selRight === null) return;
    const prev = ownerOf(selRight);
    if (prev !== null) delete pairs[prev];
    pairs[selLeft] = selRight;
    selLeft = selRight = null;
  }

  /** mark: true/false after grading (right/wrong), null before grading or for an unused right tile */
  function tile(text: string, owner: number | null, selected: boolean, mark: boolean | null, onTap: () => void) {
    const state = mark === null ? "" : mark ? " ok" : " bad";
    const el = h(
      "button",
      { class: `tile${selected ? " sel" : ""}${owner !== null ? " paired" : ""}${state}`, onclick: verdict ? null : onTap },
      h("span", { class: "tile-text" }, text),
      owner !== null ? h("span", { class: "badge" }, String(pairNo(owner))) : null,
      mark === null ? null : icon(mark ? "check" : "x"),
    );
    makeDraggable(el, text, dict);
    return el;
  }

  function draw() {
    leftCol.replaceChildren(
      ...cards.map((c) => {
        const id = c.item.id;
        const paired = id in pairs;
        // an unpaired word after time-out counts as wrong
        const mark = verdict ? verdict.get(id)! : null;
        return tile(c.item.word, paired ? id : null, selLeft === id, mark, () => {
          if (paired) delete pairs[id];
          else {
            selLeft = selLeft === id ? null : id;
            tryPair();
          }
          draw();
        });
      }),
    );
    rightCol.replaceChildren(
      ...right.map((text) => {
        const owner = ownerOf(text);
        const mark = verdict && owner !== null ? verdict.get(owner)! : null;
        return tile(text, owner, selRight === text, mark, () => {
          if (owner !== null) delete pairs[owner];
          else {
            selRight = selRight === text ? null : text;
            tryPair();
          }
          draw();
        });
      }),
    );

    count.textContent = countText(s);
    if (verdict) {
      const ok = [...verdict.values()].filter(Boolean).length;
      const done = sectionStats(bySection.get(s.id)!, progress).done;
      actions.replaceChildren(
        h("span", { class: "score" }, `${ok}/${cards.length} doğru`),
        h("button", { class: "btn primary", onclick: () => startSection(s) }, done ? "Bölümü bitir" : "Devam"),
      );
    } else {
      const complete = Object.keys(pairs).length === cards.length;
      actions.replaceChildren(
        h(
          "button",
          {
            class: "btn primary",
            disabled: !complete,
            onclick: finish,
          },
          "Bitir",
        ),
      );
    }
  }

  /** Grade the round ("Bitir" or time-out): unpaired words count as wrong. Opens the dictionary. */
  function finish() {
    if (verdict) return;
    clearInterval(roundTimer);
    timer.hidden = true;
    selLeft = selRight = null;
    const results = grade(cards, pairs);
    progress = applyResults(progress, results);
    saveProgress();
    verdict = new Map(results.map((r) => [r.card.item.id, r.correct]));
    dict.enable();
    draw();
  }

  /** MATCH_SECONDS to make the pairs; at 0 the round is graded as it stands. */
  function startRoundTimer() {
    const end = Date.now() + MATCH_SECONDS * 1000;
    const fill = h("span", { class: "timer-fill" });
    const label = h("span", { class: "timer-label" });
    timer.replaceChildren(label, h("span", { class: "timer-bar" }, fill));
    timer.hidden = false;
    const tick = () => {
      const left = Math.max(0, end - Date.now());
      label.textContent = `Kalan süre ${Math.ceil(left / 1000)} sn`;
      fill.style.transform = `scaleX(${left / (MATCH_SECONDS * 1000)})`;
      timer.classList.toggle("low", left <= 5000);
      if (left === 0) finish();
    };
    tick();
    roundTimer = window.setInterval(tick, 200);
  }

  draw();
  show(
    h(
      "header",
      { class: "top" },
      h("button", { class: "btn icon-only", "aria-label": "Bölümler", onclick: renderHome }, icon("back")),
      h(
        "div",
        { class: "grow" },
        h("p", { class: "meta" }, sectionMeta(s)),
        h("h2", {}, s.name),
      ),
      count,
    ),
    timer,
    dict.el,
    h("div", { class: "board" }, leftCol, rightCol),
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
