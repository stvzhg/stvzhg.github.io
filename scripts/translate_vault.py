#!/usr/bin/env python3
"""Local NMT translator for Memory Palace using CTranslate2 + NLLB-200 (non-LLM, offline).

Reads `publish: true` notes from the local Obsidian vault, extracts Markdown-safe
prose segments, translates any uncached EN<->ZH segments locally via CTranslate2,
and writes the deduplicated SHA-256 cache to `translations/cache.json`.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import pathlib
import sys
import time
import urllib.request
from typing import Dict, List

import ctranslate2
import sentencepiece as spm

from markdown_segments import (
    PLACEHOLDER_RE,
    collect_segments_from_markdown,
    detect_language,
    needs_translation,
    parse_frontmatter,
    segment_hash,
    unmask_inline,
)

DEFAULT_MODEL_REPO = "winstxnhdw/nllb-200-distilled-1.3B-ct2-int8"
DEFAULT_CACHE_ROOT = pathlib.Path.home() / ".cache" / "memory-palace-nmt"
MODEL_FILES = [
    "config.json",
    "sentencepiece.bpe.model",
    "shared_vocabulary.json",
    "model.bin",
]
NLLB_LANG_CODES = {
    "en": "eng_Latn",
    "zh": "zho_Hans",
}

IGNORE_DIRS = {".git", ".obsidian", ".github", "00-Inbox", "30-Projects", "40-Daily", "90-Meta", "private"}


def _download_small(url: str, dest: pathlib.Path) -> None:
    tmp = dest.with_suffix(dest.suffix + ".tmp")
    req = urllib.request.Request(url, headers={"User-Agent": "memory-palace-nmt/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r, open(tmp, "wb") as f:
        while True:
            buf = r.read(1024 * 256)
            if not buf:
                break
            f.write(buf)
    tmp.replace(dest)


def _download_large_parallel(url: str, dest: pathlib.Path, workers: int = 12, chunk_mb: int = 16) -> None:
    """Resumable multi-connection HTTP Range downloader for large model.bin files."""
    head_req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "memory-palace-nmt/1.0"})
    with urllib.request.urlopen(head_req, timeout=30) as r:
        total_size = int(r.headers.get("Content-Length", "0"))
        accept_ranges = r.headers.get("Accept-Ranges", "").lower()

    if dest.exists() and dest.stat().st_size == total_size and total_size > 0:
        return

    if total_size <= 0 or "bytes" not in accept_ranges:
        _download_small(url, dest)
        return

    part_dir = dest.parent / f".{dest.name}.parts"
    part_dir.mkdir(parents=True, exist_ok=True)
    chunk_size = chunk_mb * 1024 * 1024
    ranges = []
    idx = 0
    for start in range(0, total_size, chunk_size):
        end = min(start + chunk_size - 1, total_size - 1)
        ranges.append((idx, start, end))
        idx += 1

    done_bytes = [0]
    t_start = time.time()

    def fetch_part(item):
        p_idx, start, end = item
        expected = end - start + 1
        p_file = part_dir / f"part_{p_idx:04d}.bin"
        if p_file.exists() and p_file.stat().st_size == expected:
            done_bytes[0] += expected
            return
        for attempt in range(5):
            try:
                tmp_p = p_file.with_suffix(".tmp")
                req = urllib.request.Request(
                    url,
                    headers={
                        "User-Agent": "memory-palace-nmt/1.0",
                        "Range": f"bytes={start}-{end}",
                    },
                )
                with urllib.request.urlopen(req, timeout=120) as r, open(tmp_p, "wb") as f:
                    got = 0
                    while True:
                        buf = r.read(1024 * 256)
                        if not buf:
                            break
                        f.write(buf)
                        got += len(buf)
                if got == expected:
                    tmp_p.replace(p_file)
                    done_bytes[0] += expected
                    elapsed = max(time.time() - t_start, 0.1)
                    mb_done = done_bytes[0] / 1e6
                    mb_tot = total_size / 1e6
                    rate = done_bytes[0] / elapsed / 1e6
                    print(
                        f"  [DL] {dest.name}: {mb_done:.1f}/{mb_tot:.1f} MB "
                        f"({done_bytes[0]*100/total_size:.1f}%) @ {rate:.2f} MB/s",
                        flush=True,
                    )
                    return
            except Exception as exc:
                if attempt == 4:
                    raise RuntimeError(f"Failed part {p_idx} ({start}-{end}): {exc}") from exc
                time.sleep(2 * (attempt + 1))

    print(
        f"[NMT] Downloading {dest.name} ({total_size/1e6:.1f} MB) with {workers} parallel streams...",
        flush=True,
    )
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
        list(ex.map(fetch_part, ranges))

    tmp_out = dest.with_suffix(dest.suffix + ".tmp")
    with open(tmp_out, "wb") as out_f:
        for p_idx, _, _ in ranges:
            p_file = part_dir / f"part_{p_idx:04d}.bin"
            with open(p_file, "rb") as in_f:
                while True:
                    buf = in_f.read(1024 * 1024)
                    if not buf:
                        break
                    out_f.write(buf)
    tmp_out.replace(dest)
    for p_file in part_dir.iterdir():
        p_file.unlink()
    part_dir.rmdir()
    print(f"[NMT] Downloaded {dest.name} cleanly.", flush=True)


def ensure_model_downloaded(model_repo: str) -> pathlib.Path:
    safe_name = model_repo.replace("/", "__")
    model_dir = DEFAULT_CACHE_ROOT / safe_name
    model_dir.mkdir(parents=True, exist_ok=True)
    for fname in MODEL_FILES:
        dest = model_dir / fname
        url = f"https://huggingface.co/{model_repo}/resolve/main/{fname}"
        if fname == "model.bin":
            _download_large_parallel(url, dest)
        elif not dest.exists() or dest.stat().st_size == 0:
            print(f"[NMT] Downloading {fname}...", flush=True)
            _download_small(url, dest)
    return model_dir


def find_published_notes(vault_dir: pathlib.Path) -> List[pathlib.Path]:
    notes: List[pathlib.Path] = []
    for p in sorted(vault_dir.rglob("*.md")):
        rel_parts = set(p.relative_to(vault_dir).parts[:-1])
        if rel_parts & IGNORE_DIRS:
            continue
        if p.name == "README.md":
            continue
        text = p.read_text(encoding="utf-8")
        _, fields, _ = parse_frontmatter(text)
        if fields.get("publish") is True or str(fields.get("publish", "")).lower() == "true":
            notes.append(p)
    return notes


class LocalNLLBTranslator:
    def __init__(self, model_repo: str, inter_threads: int = 2, intra_threads: int = 4):
        print(f"[NMT] Ensuring CTranslate2 model is cached locally: {model_repo}", flush=True)
        model_dir = ensure_model_downloaded(model_repo)
        sp_path = model_dir / "sentencepiece.bpe.model"
        if not sp_path.exists():
            raise FileNotFoundError(f"Missing sentencepiece.bpe.model in {model_dir}")

        self.sp = spm.SentencePieceProcessor()
        self.sp.load(str(sp_path))
        self.translator = ctranslate2.Translator(
            str(model_dir),
            device="cpu",
            compute_type="int8",
            inter_threads=inter_threads,
            intra_threads=intra_threads,
        )
        print(f"[NMT] Model loaded from {model_dir}", flush=True)

    def translate_batch(self, texts: List[str], src_lang: str, tgt_lang: str, batch_size: int = 24) -> List[str]:
        if not texts:
            return []
        src_code = NLLB_LANG_CODES[src_lang]
        tgt_code = NLLB_LANG_CODES[tgt_lang]

        outputs: List[str] = []
        total = len(texts)
        for start in range(0, total, batch_size):
            chunk = texts[start : start + batch_size]
            encoded = [[src_code] + self.sp.encode_as_pieces(t) + ["</s>"] for t in chunk]
            target_prefix = [[tgt_code]] * len(chunk)
            results = self.translator.translate_batch(
                encoded,
                target_prefix=target_prefix,
                beam_size=4,
                max_decoding_length=512,
                no_repeat_ngram_size=3,
                suppress_sequences=[["<unk>"]],
            )
            for res in results:
                hyp = res.hypotheses[0]
                if hyp and hyp[0] == tgt_code:
                    hyp = hyp[1:]
                outputs.append(self.sp.decode(hyp).strip())
            done = min(start + batch_size, total)
            print(f"  [{src_lang}->{tgt_lang}] {done}/{total} segments translated", flush=True)
        return outputs


def load_cache(cache_path: pathlib.Path) -> Dict[str, Dict[str, Dict[str, str]]]:
    if cache_path.exists():
        data = json.loads(cache_path.read_text(encoding="utf-8"))
        data.setdefault("en->zh", {})
        data.setdefault("zh->en", {})
        return data
    return {"en->zh": {}, "zh->en": {}}


def save_cache(cache_path: pathlib.Path, cache: Dict[str, Dict[str, Dict[str, str]]]) -> None:
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    ordered = {
        direction: dict(sorted(entries.items()))
        for direction, entries in sorted(cache.items())
    }
    cache_path.write_text(json.dumps(ordered, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Translate published Obsidian notes locally via CTranslate2 NLLB-200.")
    parser.add_argument(
        "--vault",
        default="/Users/stvzhg/Documents/Projects/Personal Knowledge Base",
        help="Path to the Obsidian vault",
    )
    parser.add_argument(
        "--cache",
        default=str(pathlib.Path(__file__).resolve().parent.parent / "translations" / "cache.json"),
        help="Path to translation cache JSON",
    )
    parser.add_argument(
        "--model",
        default=DEFAULT_MODEL_REPO,
        help="Hugging Face CTranslate2 NLLB-200 repo ID",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Rebuild translation cache from scratch (ignore existing entries)",
    )
    args = parser.parse_args()

    vault_dir = pathlib.Path(args.vault)
    cache_path = pathlib.Path(args.cache)
    if not vault_dir.is_dir():
        print(f"Vault not found: {vault_dir}", file=sys.stderr)
        sys.exit(1)

    t0 = time.time()
    cache = {"en->zh": {}, "zh->en": {}} if args.force else load_cache(cache_path)
    notes = find_published_notes(vault_dir)
    print(f"[NMT] Scanning {len(notes)} published notes in {vault_dir}", flush=True)

    pending: Dict[str, Dict[str, str]] = {"en->zh": {}, "zh->en": {}}

    for note in notes:
        md = note.read_text(encoding="utf-8")
        _, fields, body = parse_frontmatter(md)
        src_lang = detect_language(body, fields)
        tgt_lang = "zh" if src_lang == "en" else "en"
        direction = f"{src_lang}->{tgt_lang}"

        segs = collect_segments_from_markdown(md)
        for seg in segs:
            h = segment_hash(seg)
            if h not in cache[direction] and h not in pending[direction]:
                pending[direction][h] = seg

    total_new = sum(len(v) for v in pending.values())
    if total_new == 0:
        print(f"[NMT] Cache is already up to date ({len(cache['en->zh'])} en->zh, {len(cache['zh->en'])} zh->en).")
        return

    print(f"[NMT] New segments to translate: {len(pending['en->zh'])} en->zh, {len(pending['zh->en'])} zh->en", flush=True)
    nmt = LocalNLLBTranslator(args.model)

    for direction in ("en->zh", "zh->en"):
        items = list(pending[direction].items())
        if not items:
            continue
        src_lang, tgt_lang = direction.split("->")
        hashes = [h for h, _ in items]
        texts = [t for _, t in items]
        translated = nmt.translate_batch(texts, src_lang, tgt_lang)

        fallback_frags: Dict[str, str] = {}
        for h, src_text, tgt_text in zip(hashes, texts, translated):
            cache[direction][h] = {"src": src_text, "tgt": tgt_text}
            ph_nums = [int(x) for x in PLACEHOLDER_RE.findall(src_text)]
            if ph_nums:
                dummy_tokens = [f"T{i}" for i in range(max(ph_nums) + 1)]
                if unmask_inline(tgt_text, dummy_tokens) is None:
                    for frag in PLACEHOLDER_RE.split(src_text):
                        if frag.isdigit():
                            continue
                        f_clean = frag.strip()
                        if f_clean and needs_translation(f_clean):
                            fh = segment_hash(f_clean)
                            if fh not in cache[direction]:
                                fallback_frags[fh] = f_clean

        if fallback_frags:
            print(f"  [{direction}] Translating {len(fallback_frags)} fallback sub-fragments for placeholder safety", flush=True)
            f_hashes = list(fallback_frags.keys())
            f_texts = list(fallback_frags.values())
            f_out = nmt.translate_batch(f_texts, src_lang, tgt_lang)
            for fh, fsrc, ftgt in zip(f_hashes, f_texts, f_out):
                cache[direction][fh] = {"src": fsrc, "tgt": ftgt}

    save_cache(cache_path, cache)
    elapsed = time.time() - t0
    print(
        f"[NMT] Saved {cache_path} in {elapsed:.1f}s "
        f"(total cached: {len(cache['en->zh'])} en->zh, {len(cache['zh->en'])} zh->en)",
        flush=True,
    )


if __name__ == "__main__":
    main()
