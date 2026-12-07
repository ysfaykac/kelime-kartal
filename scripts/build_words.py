#!/usr/bin/env python3
"""Build data/words.json from data/kelime-listeleri.md.

Source format (one group per bullet):
  ## Chapter <n> — <title>          -> chapter
  ### <subheading>                 -> ignored (only for reading)
  - **TURKISH MEANING** : Word1, Word2, Word3
    - *Zarflar* : Word4, Word5     -> extra words of the bullet above, same meaning

Every English word becomes one item. Its synonyms are the other words of the
group(s) it appears in, its Turkish meaning is the group's heading. A word that
appears in several groups gets all meanings and all synonyms (merged).

Chapters larger than PART_SIZE items are split into parts, so that sections
unlock in small steps.

Usage:
  python3 scripts/build_words.py          # build data/words.json
  python3 scripts/build_words.py --check  # validate only, exit 1 on errors
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "kelime-listeleri.md"
OUT = ROOT / "data" / "words.json"
PART_SIZE = 120

BULLET = re.compile(r"^- \*\*(.+?)\*\*\s*:\s*(.+)$")
SUB_BULLET = re.compile(r"^\s+- \*(.+?)\*\s*:\s*(.+)$")


def tr_sentence_case(text: str) -> str:
    """'BOZMAK / ZARAR VERMEK' -> 'Bozmak / zarar vermek' (Turkish dotted/dotless i)."""
    if text != text.upper():
        return text
    low = text.replace("I", "ı").replace("İ", "i").lower()
    first = low[0]
    first = {"i": "İ", "ı": "I"}.get(first, first.upper())
    return first + low[1:]


def clean_word(w: str) -> str:
    w = w.strip().strip(".")
    return w[:1].upper() + w[1:] if w else w


def parse(text: str):
    chapters = []  # [{title, groups:[{tr, words}]}]
    errors = []
    for n, line in enumerate(text.splitlines(), start=1):
        if line.startswith("## "):
            chapters.append({"title": line[3:].strip(), "groups": []})
            continue
        m = BULLET.match(line)
        sm = SUB_BULLET.match(line)
        if not (m or sm):
            continue
        if not chapters:
            errors.append(f"line {n}: bullet before any chapter")
            continue
        words = [clean_word(w) for w in (m or sm).group(2).split(",")]
        words = [w for w in words if w]
        if m:
            chapters[-1]["groups"].append({"tr": tr_sentence_case(m.group(1).strip()), "words": words})
        else:
            if not chapters[-1]["groups"]:
                errors.append(f"line {n}: sub-bullet without parent")
                continue
            chapters[-1]["groups"][-1]["words"].extend(words)
        if not words:
            errors.append(f"line {n}: no English words")
    return chapters, errors


def build(chapters):
    items = {}  # key -> item
    order = []  # (chapter index, key) in first-seen order
    for ci, ch in enumerate(chapters):
        for g in ch["groups"]:
            group_words = list(dict.fromkeys(g["words"]))  # drop repeats inside a group
            for w in group_words:
                key = w.lower()
                if key not in items:
                    items[key] = {"word": w, "tr": [], "syn": []}
                    order.append((ci, key))
                it = items[key]
                if g["tr"] not in it["tr"]:
                    it["tr"].append(g["tr"])
                for other in group_words:
                    if other.lower() != key and other not in it["syn"]:
                        it["syn"].append(other)

    sections, out_items = [], []
    for ci, ch in enumerate(chapters):
        keys = [k for c, k in order if c == ci]
        if not keys:
            continue
        parts = [keys[i:i + PART_SIZE] for i in range(0, len(keys), PART_SIZE)]
        # spread evenly so the last part is not tiny
        if len(parts) > 1:
            size = -(-len(keys) // len(parts))
            parts = [keys[i:i + size] for i in range(0, len(keys), size)]
        m = re.match(r"Chapter\s+(\S+)\s+—\s+(.+)$", ch["title"])
        chapter, name = (m.group(1), m.group(2)) if m else ("", ch["title"])
        for pi, part in enumerate(parts):
            sid = f"s{len(sections) + 1:02d}"
            part_label = f"{pi + 1}/{len(parts)}" if len(parts) > 1 else ""
            title = ch["title"] + (f" ({part_label})" if part_label else "")
            sections.append({"id": sid, "title": title, "chapter": chapter, "name": name,
                             "part": part_label, "count": len(part)})
            for k in part:
                it = items[k]
                out_items.append({
                    "id": len(out_items) + 1,
                    "word": it["word"],
                    "tr": " · ".join(it["tr"]),
                    "syn": it["syn"],
                    "section": sid,
                })
    return sections, out_items


def main():
    chapters, errors = parse(SRC.read_text(encoding="utf-8"))
    sections, items = build(chapters)
    for e in errors:
        print("ERROR", e)
    for s in sections:
        print(f"{s['id']}  {s['count']:>4}  {s['title']}")
    with_syn = sum(1 for i in items if i["syn"])
    print(f"items: {len(items)} ({with_syn} with synonyms, {len(items) - with_syn} Turkish-only), "
          f"sections: {len(sections)}, errors: {len(errors)}")
    if errors:
        sys.exit(1)
    if "--check" not in sys.argv:
        OUT.write_text(json.dumps({"sections": sections, "items": items},
                                  ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"wrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
