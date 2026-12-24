#!/usr/bin/env python3
"""Build a static bilingual Quartz content tree (`/` = English, `/zh/` = Simplified Chinese).

Pure Python 3 standard library — runs in <0.2s both locally and in GitHub Actions CI
using `translations/cache.json` (plus optional `translations/overrides.json`).
"""

from __future__ import annotations

import argparse
import json
import pathlib
import re
import shutil
import sys
from typing import Dict, List, Tuple

from markdown_segments import (
    detect_language,
    needs_translation,
    parse_frontmatter,
    rebuild_frontmatter,
    rewrite_wikilinks,
    segment_hash,
    transform_markdown_body,
)

IGNORE_DIRS = {".git", ".obsidian", ".github", "00-Inbox", "30-Projects", "40-Daily", "private"}


def load_lookup(cache_path: pathlib.Path, overrides_path: pathlib.Path) -> Dict[str, Dict[str, str]]:
    lookup: Dict[str, Dict[str, str]] = {"en->zh": {}, "zh->en": {}}
    if cache_path.exists():
        raw = json.loads(cache_path.read_text(encoding="utf-8"))
        for direction in ("en->zh", "zh->en"):
            for h, entry in raw.get(direction, {}).items():
                if isinstance(entry, dict) and "tgt" in entry:
                    lookup[direction][h] = entry["tgt"]
                elif isinstance(entry, str):
                    lookup[direction][h] = entry

    if overrides_path.exists():
        raw_ov = json.loads(overrides_path.read_text(encoding="utf-8"))
        for direction in ("en->zh", "zh->en"):
            for src_text, tgt_text in raw_ov.get(direction, {}).items():
                lookup[direction][segment_hash(src_text)] = tgt_text

    return lookup


def make_translator(direction: str, lookup: Dict[str, Dict[str, str]], missing_counter: List[int]):
    table = lookup.get(direction, {})

    def _translate(segment: str) -> str:
        s = segment.strip()
        if not s:
            return segment
        h = segment_hash(s)
        if h in table:
            return table[h]
        missing_counter[0] += 1
        return segment

    return _translate


def rewrite_localized_attachments(body: str, target_lang: str, attachments_dir: pathlib.Path) -> str:
    """For non-English pages (e.g. `zh`), swap `90-Meta/Attachments/<topic>/<file>` embeds
    to `90-Meta/Attachments/<topic>-<lang>/<file>` whenever a localized asset exists."""
    if target_lang == "en" or not attachments_dir.is_dir():
        return body

    pattern = re.compile(r"!\[\[90-Meta/Attachments/([^/\]]+)/([^\|\]]+)(\|[^\]]+)?\]\]")

    def _replace(match: re.Match[str]) -> str:
        folder, filename, suffix = match.group(1), match.group(2), match.group(3) or ""
        loc_folder = f"{folder}-{target_lang}"
        if (attachments_dir / loc_folder / filename).is_file():
            return f"![[90-Meta/Attachments/{loc_folder}/{filename}{suffix}]]"
        return match.group(0)

    return pattern.sub(_replace, body)


def main() -> None:
    parser = argparse.ArgumentParser(description="Materialize bilingual Quartz content tree from vault + cache.")
    parser.add_argument("--src", required=True, help="Source Obsidian vault directory")
    parser.add_argument("--out", required=True, help="Output Quartz bilingual content directory")
    parser.add_argument(
        "--cache",
        default=str(pathlib.Path(__file__).resolve().parent.parent / "translations" / "cache.json"),
        help="Path to translations/cache.json",
    )
    parser.add_argument(
        "--overrides",
        default=str(pathlib.Path(__file__).resolve().parent.parent / "translations" / "overrides.json"),
        help="Optional path to translations/overrides.json",
    )
    args = parser.parse_args()

    src_dir = pathlib.Path(args.src)
    out_dir = pathlib.Path(args.out)
    if not src_dir.is_dir():
        print(f"Source directory not found: {src_dir}", file=sys.stderr)
        sys.exit(1)

    lookup = load_lookup(pathlib.Path(args.cache), pathlib.Path(args.overrides))

    # Clean output directory (preserve .gitkeep if present)
    out_dir.mkdir(parents=True, exist_ok=True)
    for child in list(out_dir.iterdir()):
        if child.name == ".gitkeep":
            continue
        if child.is_dir():
            shutil.rmtree(child)
        else:
            child.unlink()

    # Copy shared non-markdown assets (90-Meta/Attachments) once at root
    attachments_src = src_dir / "90-Meta" / "Attachments"
    if attachments_src.is_dir():
        shutil.copytree(attachments_src, out_dir / "90-Meta" / "Attachments")

    # Collect published notes
    published_notes: List[Tuple[pathlib.Path, str, str, Dict[str, object], str, str]] = []
    # (path, rel_posix_no_ext, raw_yaml, fields, body, src_lang)
    stem_to_rel: Dict[str, str] = {}
    title_lookup: Dict[Tuple[str, str], str] = {}

    has_dedicated_index = (src_dir / "index.md").exists()

    for md_path in sorted(src_dir.rglob("*.md")):
        rel = md_path.relative_to(src_dir)
        rel_parts = set(rel.parts[:-1])
        if rel_parts & IGNORE_DIRS or (len(rel.parts) >= 2 and rel.parts[0] == "90-Meta"):
            continue
        if md_path.name == "README.md":
            continue

        md_text = md_path.read_text(encoding="utf-8")
        raw_yaml, fields, body = parse_frontmatter(md_text)
        if not (fields.get("publish") is True or str(fields.get("publish", "")).lower() == "true"):
            continue

        # Map Home.md -> index only when dedicated index.md doesn't exist
        if rel.as_posix() == "Home.md" and not has_dedicated_index:
            rel_no_ext = "index"
        else:
            rel_no_ext = rel.with_suffix("").as_posix()

        src_lang = detect_language(body, fields)
        published_notes.append((md_path, rel_no_ext, raw_yaml or "", fields, body, src_lang))
        stem_to_rel[md_path.stem] = rel_no_ext
        if rel_no_ext == "index":
            stem_to_rel["Home"] = "index"
            stem_to_rel["index"] = "index"

    # Pre-compute localized titles for clean wikilink display text
    dummy_missing = [0]
    for md_path, rel_no_ext, _, fields, _, src_lang in published_notes:
        orig_title = str(fields.get("title", md_path.stem)).strip()
        title_lookup[(rel_no_ext, src_lang)] = orig_title
        other_lang = "zh" if src_lang == "en" else "en"
        if needs_translation(orig_title):
            tr_fn = make_translator(f"{src_lang}->{other_lang}", lookup, dummy_missing)
            title_lookup[(rel_no_ext, other_lang)] = tr_fn(orig_title)
        else:
            title_lookup[(rel_no_ext, other_lang)] = orig_title

    missing_hits = [0]
    en_count = 0
    zh_count = 0

    for md_path, rel_no_ext, raw_yaml, fields, body, src_lang in published_notes:
        for target_lang in ("en", "zh"):
            dest_rel = pathlib.Path(f"zh/{rel_no_ext}.md") if target_lang == "zh" else pathlib.Path(f"{rel_no_ext}.md")
            dest_path = out_dir / dest_rel
            dest_path.parent.mkdir(parents=True, exist_ok=True)

            if target_lang == src_lang:
                new_title = title_lookup[(rel_no_ext, target_lang)]
                new_body = body
            else:
                direction = f"{src_lang}->{target_lang}"
                tr_fn = make_translator(direction, lookup, missing_hits)
                new_title = title_lookup[(rel_no_ext, target_lang)]
                new_body = transform_markdown_body(body, tr_fn)

            new_body = rewrite_wikilinks(new_body, target_lang, stem_to_rel, title_lookup)
            new_body = rewrite_localized_attachments(new_body, target_lang, attachments_src)
            fm_out = rebuild_frontmatter(
                raw_yaml,
                new_title=new_title,
                target_lang=target_lang,
                strip_aliases=(target_lang == "zh"),
            )
            dest_path.write_text(fm_out + new_body, encoding="utf-8")
            if target_lang == "en":
                en_count += 1
            else:
                zh_count += 1

    print(
        f"[Bilingual] Materialized {en_count} EN + {zh_count} ZH pages into {out_dir} "
        f"(cache misses: {missing_hits[0]})"
    )


if __name__ == "__main__":
    main()
