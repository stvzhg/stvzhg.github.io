"""Markdown & Obsidian-safe segmentation, masking, and reconstruction utilities.

Pure Python standard library so it works both locally (with CTranslate2 NLLB)
and inside GitHub Actions CI without heavy ML dependencies.
"""

from __future__ import annotations

import hashlib
import re
from typing import Callable, Dict, List, Optional, Tuple

# Ordered inline token regex: preserves embeds, wikilinks, inline code, LaTeX, markdown links, bare URLs
INLINE_PROTECT_RE = re.compile(
    r"(!\[\[[^\]]+\]\]"
    r"|\[\[[^\]]+\]\]"
    r"|`[^`\n]+`"
    r"|\$[^\$\n]+\$"
    r"|\[[^\]]+\]\([^)\s]+(?:\s+\"[^\"]*\")?\)"
    r"|https?://[^\s)>]+)"
)

PLACEHOLDER_RE = re.compile(r"\[(\d+)\]")
FRONTMATTER_RE = re.compile(r"^---\n(.*?)\n---\n?", re.S)
FENCE_OPEN_RE = re.compile(r"^(\s*)(`{3,}|~{3,})")
HEADING_RE = re.compile(r"^(\s*#{1,6}\s+)(.*)$")
CALLOUT_RE = re.compile(r"^(\s*>\s*\[![^\]]+\][+-]?)(\s*)(.*)$")
BLOCKQUOTE_RE = re.compile(r"^(\s*>\s*)(.*)$")
LIST_ITEM_RE = re.compile(r"^(\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?)(.*)$")
TABLE_SEP_RE = re.compile(r"^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$")
HR_RE = re.compile(r"^\s*(?:---+|\*\*\*+|___+)\s*$")
HTML_COMMENT_RE = re.compile(r"^\s*<!--.*-->\s*$")
EMBED_ONLY_RE = re.compile(r"^\s*!\[\[[^\]]+\]\]\s*$")
WIKILINK_RE = re.compile(r"(?<!!)\[\[([^\]]+)\]\]")

# Structural patterns for cleanly unwrapping bold/italic around prose
BOLD_LEAD_RE = re.compile(r"^\*\*([^*]+)\*\*(\s*[:：—–-]\s*)(.+)$")
BOLD_ONLY_RE = re.compile(r"^\*\*([^*]+)\*\*$")
ITALIC_ONLY_RE = re.compile(r"^\*([^*]+)\*$")
BOLD_PLUS_PARENS_RE = re.compile(r"^\*\*([^*]+)\*\*(\s+)\*\(([^)]+)\)\*$")

# Known proper nouns / AI model & tool identifiers that should remain untranslated when standalone
TECH_BRAND_TOKENS = {
    "flux", "flux.1", "flux.2", "klein", "dev", "pro", "qwen", "qwen-image", "qwen3-tts",
    "hidream", "hidream-o1", "sd", "sdxl", "sd3.5", "chroma", "wan", "ltx", "ltx-2.5",
    "hunyuanvideo", "skyreels", "skyreels-v1", "skyreels-v2", "framepack", "ace-step",
    "yue", "yue2", "diffrhythm", "mmaudio", "kokoro", "kokoro-82m", "f5-tts", "cosyvoice",
    "comfyui", "swarmui", "forge", "neo", "invokeai", "pinokio", "draw", "things",
    "dit", "mmdit", "unet", "vae", "lora", "ic-lora", "gguf", "fp8", "fp16", "bf16",
    "int8", "cuda", "mlx", "mps", "rocm", "vram", "ram", "cpu", "gpu", "vlm", "t5",
    "t5-xxl", "clip", "clip-l", "moe", "i2v", "t2v", "ti2v", "ti2v-5b", "a14b", "rife",
    "mit", "apache", "cc", "by-nc", "cc-by", "abok", "gb", "mb", "tb", "fps", "lufs",
    "khz", "hz", "px", "en", "zh", "cn", "jp", "de", "fr", "es", "kr", "moc", "edc",
    "automatic1111", "webui", "civitai", "modelscope", "liblibai", "huggingface",
    "demucs", "ffmpeg", "quartz", "obsidian", "github", "cloudflare", "jekyll", "ansible",
    "pihole", "npm", "frp", "starship", "comfyui-mmaudio", "a1111", "4b", "5b", "7b", "8b", "14b",
}


def normalize_for_nmt(text: str) -> str:
    """Replace typographic dashes that trigger <unk> in some NMT vocabularies."""
    return text.replace("—", " - ").replace("–", "-")


def segment_hash(text: str) -> str:
    return hashlib.sha256(normalize_for_nmt(text.strip()).encode("utf-8")).hexdigest()[:16]


def parse_frontmatter(md_text: str) -> Tuple[Optional[str], Dict[str, object], str]:
    """Return (raw_yaml_block_or_None, parsed_simple_fields, body)."""
    m = FRONTMATTER_RE.match(md_text)
    if not m:
        return None, {}, md_text

    raw_yaml = m.group(1)
    body = md_text[m.end():]
    fields: Dict[str, object] = {}
    current_list_key: Optional[str] = None

    for line in raw_yaml.splitlines():
        if current_list_key is not None:
            if line.startswith("  - ") or line.startswith("- "):
                val = line.split("- ", 1)[1].strip().strip('"').strip("'")
                lst = fields.setdefault(current_list_key, [])
                if isinstance(lst, list):
                    lst.append(val)
                continue
            else:
                current_list_key = None

        if ":" in line and not line.startswith(" "):
            k, v = line.split(":", 1)
            k = k.strip()
            v = v.strip()
            if v == "":
                fields[k] = []
                current_list_key = k
            elif v.startswith("[") and v.endswith("]"):
                items = [x.strip().strip('"').strip("'") for x in v[1:-1].split(",") if x.strip()]
                fields[k] = items
            elif v.lower() == "true":
                fields[k] = True
            elif v.lower() == "false":
                fields[k] = False
            else:
                fields[k] = v.strip('"').strip("'")

    return raw_yaml, fields, body


def detect_language(body: str, fields: Dict[str, object]) -> str:
    explicit = str(fields.get("lang", "")).strip().lower()
    if explicit in ("zh", "zh-cn", "zh-hans"):
        return "zh"
    if explicit in ("en", "en-us", "en-gb"):
        return "en"
    title = str(fields.get("title", ""))
    sample = f"{title}\n{body}"
    sample = re.sub(r"```.*?```", "", sample, flags=re.S)
    sample = re.sub(r"https?://\S+", "", sample)
    cjk = len(re.findall(r"[\u4e00-\u9fff]", sample))
    latin = len(re.findall(r"[A-Za-z]", sample))
    return "zh" if cjk >= 15 and cjk * 3 >= latin else "en"


def is_brand_or_spec_only(text: str) -> bool:
    """Return True if text is purely model/tool identifiers, numbers, or specs (skip NMT)."""
    # Preserve multilingual nomenclature lines like `Bowline (EN) · もやい結び (JP) · 称人结 (CN)` verbatim
    if "·" in text and "(EN)" in text and ("(CN)" in text or "(JP)" in text):
        return True
    # Never skip Chinese text
    if re.search(r"[\u4e00-\u9fff]", text):
        return False
    stripped = INLINE_PROTECT_RE.sub("", text)
    stripped = re.sub(r"[*_~`#>\-\|\[\]\(\)/\\+=—–·•,:;!?&]+", " ", stripped).strip()
    if not stripped:
        return True
    words = stripped.split()
    if len(words) > 7:
        return False

    non_tech = 0
    for w in words:
        wl = w.lower().strip(".")
        if not wl:
            continue
        # Numbers, versions, dimensions, percentages, VRAM sizes
        if re.match(r"^[~<>]?\$?\d+(?:[.,x×-]\d+)*[%+]?(?:gb|mb|kb|b|m|k|fps|px|mm|cm|m|s|ms|x|×)?$", wl):
            continue
        if wl in TECH_BRAND_TOKENS:
            continue
        # Pure uppercase acronyms (<= 6 chars) or hyphenated technical codes with digits
        if (w.isupper() and len(w) <= 6) or (re.search(r"\d", w) and re.search(r"[A-Za-z]", w)):
            continue
        non_tech += 1

    return non_tech == 0


def needs_translation(text: str) -> bool:
    """Return False if text has no meaningful natural-language prose to translate."""
    stripped = INLINE_PROTECT_RE.sub("", text)
    stripped = re.sub(r"[*_~`#>\-\|\[\]\(\)0-9.,:;!?/\\+=—–·•\s]+", "", stripped)
    if len(stripped) < 2:
        return False
    if is_brand_or_spec_only(text):
        return False
    return True


def mask_inline(text: str) -> Tuple[str, List[str]]:
    tokens: List[str] = []

    def _repl(match: re.Match) -> str:
        idx = len(tokens)
        tokens.append(match.group(0))
        return f"[{idx}]"

    masked = INLINE_PROTECT_RE.sub(_repl, text)
    return masked, tokens


def unmask_inline(translated: str, tokens: List[str]) -> Optional[str]:
    """Restore placeholders; return None if any placeholder was lost or duplicated."""
    if not tokens:
        return translated
    found = [int(x) for x in PLACEHOLDER_RE.findall(translated)]
    expected = list(range(len(tokens)))
    if sorted(found) != expected:
        return None

    def _repl(match: re.Match) -> str:
        idx = int(match.group(1))
        return tokens[idx] if 0 <= idx < len(tokens) else match.group(0)

    return PLACEHOLDER_RE.sub(_repl, translated)


def split_table_cells(line: str) -> Tuple[str, List[str], str]:
    """Split a Markdown table row into (leading_ws, cells, pipe_flags).
    Respects escaped pipes `\\|` inside cells (e.g. `[[Note\\|Alias]]`).
    """
    m = re.match(r"^(\s*)(.*)$", line)
    indent = m.group(1) if m else ""
    content = (m.group(2) if m else line).strip()
    has_leading = content.startswith("|")
    has_trailing = content.endswith("|") and not content.endswith("\\|")
    inner = content[1:] if has_leading else content
    if has_trailing and inner.endswith("|"):
        inner = inner[:-1]

    cells: List[str] = []
    buf: List[str] = []
    i = 0
    while i < len(inner):
        if inner[i] == "\\" and i + 1 < len(inner) and inner[i + 1] == "|":
            buf.append("\\|")
            i += 2
        elif inner[i] == "|":
            cells.append("".join(buf).strip())
            buf = []
            i += 1
        else:
            buf.append(inner[i])
            i += 1
    cells.append("".join(buf).strip())
    return indent, cells, ("|" if has_leading else "") + ("|" if has_trailing else "")


def _translate_plain_inline(
    text: str,
    translate_fn: Callable[[str], str],
    in_table: bool = False,
) -> str:
    """Translate text after outer bold/italic structure has been unwrapped."""
    if not text.strip() or not needs_translation(text):
        return text

    # Strip stray inner bold/italic markers before NMT so models don't hallucinate on `**`
    cleaned = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
    cleaned = re.sub(r"(?<!\*)\*([^*\n]+)\*(?!\*)", r"\1", cleaned)
    if not needs_translation(cleaned):
        return text

    masked, tokens = mask_inline(cleaned)
    if not needs_translation(PLACEHOLDER_RE.sub("", masked)):
        return text

    norm_masked = normalize_for_nmt(masked)
    translated_masked = translate_fn(norm_masked)
    restored = unmask_inline(translated_masked, tokens)
    if restored is None:
        parts = INLINE_PROTECT_RE.split(cleaned)
        out_parts: List[str] = []
        for idx, part in enumerate(parts):
            if idx % 2 == 1:
                out_parts.append(part)
            else:
                if needs_translation(part):
                    lead_ws = re.match(r"^\s*", part).group(0)
                    trail_ws = re.search(r"\s*$", part).group(0)
                    core = normalize_for_nmt(part.strip())
                    out_parts.append(lead_ws + translate_fn(core) + trail_ws)
                else:
                    out_parts.append(part)
        restored = "".join(out_parts)

    if in_table:
        restored = re.sub(r"(?<!\\)\|", r"\\|", restored)
    return restored


def translate_inline_text(
    text: str,
    translate_fn: Callable[[str], str],
    in_table: bool = False,
) -> str:
    """Translate inline Markdown while preserving bold/italic structure and inline tokens."""
    s = text.strip()
    if not s or not needs_translation(s):
        return text

    # Pattern 1: `**Name** *(subtitle)*` (common in model/comparison tables)
    m_bp = BOLD_PLUS_PARENS_RE.match(s)
    if m_bp:
        name, sp, sub = m_bp.group(1), m_bp.group(2), m_bp.group(3)
        t_name = _translate_plain_inline(name, translate_fn, in_table=in_table)
        t_sub = _translate_plain_inline(sub, translate_fn, in_table=in_table)
        return f"**{t_name}**{sp}*({t_sub})*"

    # Pattern 2: `**Bold Lead**: body` or `**Bold Lead** — body`
    m_bl = BOLD_LEAD_RE.match(s)
    if m_bl:
        lead, sep, rest = m_bl.group(1), m_bl.group(2), m_bl.group(3)
        t_lead = _translate_plain_inline(lead, translate_fn, in_table=in_table)
        t_rest = _translate_plain_inline(rest, translate_fn, in_table=in_table)
        if "：" in sep and not re.search(r"[\u4e00-\u9fff]", t_lead) and re.search(r"[A-Za-z]", t_rest):
            sep = ": "
        return f"**{t_lead}**{sep}{t_rest}"

    # Pattern 3: `**Entirely Bold**`
    m_bo = BOLD_ONLY_RE.match(s)
    if m_bo:
        inner = m_bo.group(1)
        return f"**{_translate_plain_inline(inner, translate_fn, in_table=in_table)}**"

    # Pattern 4: `*Entirely Italic*`
    m_io = ITALIC_ONLY_RE.match(s)
    if m_io:
        inner = m_io.group(1)
        return f"*{_translate_plain_inline(inner, translate_fn, in_table=in_table)}*"

    return _translate_plain_inline(text, translate_fn, in_table=in_table)


def collect_segments_from_markdown(md_text: str) -> List[str]:
    """Collect every normalized segment string needed to translate a document."""
    segments: List[str] = []

    def _record(s: str) -> str:
        s_clean = normalize_for_nmt(s.strip())
        if s_clean:
            segments.append(s_clean)
        return s

    _, fields, body = parse_frontmatter(md_text)
    title = str(fields.get("title", "")).strip()
    if title and needs_translation(title):
        _record(title)

    transform_markdown_body(body, _record)
    return segments


def transform_markdown_body(body: str, translate_fn: Callable[[str], str]) -> str:
    """Walk Markdown body line-by-line, preserving code fences, math blocks, embeds, tables, callouts."""
    lines = body.splitlines()
    out: List[str] = []
    in_fence = False
    fence_char = ""
    fence_len = 0
    in_math = False
    protected_table_cols: set[int] = set()
    in_table = False

    i = 0
    while i < len(lines):
        line = lines[i]

        # Reset table column protection once we leave a table block
        is_table_line = (
            "|" in line
            and (
                line.lstrip().startswith("|")
                or (i + 1 < len(lines) and TABLE_SEP_RE.match(lines[i + 1]))
            )
        )
        if not is_table_line and not TABLE_SEP_RE.match(line):
            in_table = False
            protected_table_cols = set()

        # 1. Fenced code block tracking
        if in_fence:
            out.append(line)
            close_m = re.match(r"^\s*([`~]{3,})\s*$", line)
            if close_m and close_m.group(1)[0] == fence_char and len(close_m.group(1)) >= fence_len:
                in_fence = False
            i += 1
            continue

        open_m = FENCE_OPEN_RE.match(line)
        if open_m:
            in_fence = True
            fence_char = open_m.group(2)[0]
            fence_len = len(open_m.group(2))
            out.append(line)
            i += 1
            continue

        # 2. Display math block ($$ ... $$)
        if line.strip().startswith("$$"):
            out.append(line)
            if line.strip() == "$$" or not line.strip().endswith("$$") or len(line.strip()) == 2:
                in_math = not in_math
            i += 1
            continue
        if in_math:
            out.append(line)
            i += 1
            continue

        # 3. Pass-through structural lines
        if (
            not line.strip()
            or HR_RE.match(line)
            or HTML_COMMENT_RE.match(line)
            or EMBED_ONLY_RE.match(line)
            or TABLE_SEP_RE.match(line)
        ):
            out.append(line)
            i += 1
            continue

        # 4. Markdown table row
        if is_table_line:
            indent, cells, _ = split_table_cells(line)
            is_header_row = not in_table and (i + 1 < len(lines) and TABLE_SEP_RE.match(lines[i + 1]))
            if is_header_row:
                in_table = True
                protected_table_cols = {
                    idx
                    for idx, cell in enumerate(cells)
                    if re.match(
                        r"^(?:\*\*)?(japanese|chinese|german|french|spanish|korean|russian)\b",
                        cell.strip().lower(),
                    )
                }
                new_cells = [translate_inline_text(c, translate_fn, in_table=True) for c in cells]
            else:
                in_table = True
                new_cells = [
                    c if idx in protected_table_cols else translate_inline_text(c, translate_fn, in_table=True)
                    for idx, c in enumerate(cells)
                ]
            out.append(f"{indent}| " + " | ".join(new_cells) + " |")
            i += 1
            continue

        # 5. Heading
        hm = HEADING_RE.match(line)
        if hm:
            prefix, content = hm.group(1), hm.group(2)
            out.append(prefix + translate_inline_text(content, translate_fn))
            i += 1
            continue

        # 6. Obsidian Callout header (`> [!NOTE] Optional Title`)
        cm = CALLOUT_RE.match(line)
        if cm:
            marker, space, title_part = cm.group(1), cm.group(2), cm.group(3)
            if title_part.strip():
                out.append(marker + (space or " ") + translate_inline_text(title_part, translate_fn))
            else:
                out.append(line)
            i += 1
            continue

        # 7. Blockquote line
        bm = BLOCKQUOTE_RE.match(line)
        if bm:
            prefix, content = bm.group(1), bm.group(2)
            out.append(prefix + translate_inline_text(content, translate_fn))
            i += 1
            continue

        # 8. List item (unordered, ordered, checkbox)
        lm = LIST_ITEM_RE.match(line)
        if lm:
            prefix, content = lm.group(1), lm.group(2)
            out.append(prefix + translate_inline_text(content, translate_fn))
            i += 1
            continue

        # 9. Regular prose line
        lead_ws = re.match(r"^\s*", line).group(0)
        out.append(lead_ws + translate_inline_text(line.strip(), translate_fn))
        i += 1

    return "\n".join(out) + ("\n" if body.endswith("\n") else "")


def rewrite_wikilinks(
    body: str,
    target_lang: str,
    stem_to_rel: Dict[str, str],
    title_lookup: Dict[Tuple[str, str], str],
) -> str:
    """Rewrite internal [[Wikilinks]] to target the matching language branch cleanly."""
    lines = body.splitlines()
    out: List[str] = []
    in_fence = False
    fence_char = ""
    fence_len = 0

    for line in lines:
        if in_fence:
            out.append(line)
            cm = re.match(r"^\s*([`~]{3,})\s*$", line)
            if cm and cm.group(1)[0] == fence_char and len(cm.group(1)) >= fence_len:
                in_fence = False
            continue
        om = FENCE_OPEN_RE.match(line)
        if om:
            in_fence = True
            fence_char = om.group(2)[0]
            fence_len = len(om.group(2))
            out.append(line)
            continue

        in_table = "|" in line and line.lstrip().startswith("|")

        def _rewrite(match: re.Match) -> str:
            raw = match.group(1)
            if "\\|" in raw:
                target_part, display_part = raw.split("\\|", 1)
            elif "|" in raw:
                target_part, display_part = raw.split("|", 1)
            else:
                target_part, display_part = raw, None

            if "#" in target_part:
                note_ref, anchor = target_part.split("#", 1)
                anchor_str = "#" + anchor
            else:
                note_ref, anchor_str = target_part, ""

            note_ref_clean = note_ref.strip()
            rel = stem_to_rel.get(note_ref_clean)
            if rel is None:
                return match.group(0)

            dest_path = f"zh/{rel}" if target_lang == "zh" else rel
            if display_part is not None:
                display = display_part.strip()
            else:
                display = title_lookup.get((rel, target_lang), note_ref_clean)

            sep = "\\|" if in_table else "|"
            return f"[[{dest_path}{anchor_str}{sep}{display}]]"

        out.append(WIKILINK_RE.sub(_rewrite, line))

    return "\n".join(out) + ("\n" if body.endswith("\n") else "")


def rebuild_frontmatter(
    raw_yaml: Optional[str],
    new_title: Optional[str],
    target_lang: str,
    strip_aliases: bool,
) -> str:
    """Update title, set lang, and optionally strip aliases (for /zh/ mirror to avoid redirect collisions)."""
    if raw_yaml is None:
        return ""

    lines = raw_yaml.splitlines()
    out: List[str] = []
    skip_aliases = False
    has_lang = False

    for line in lines:
        if skip_aliases:
            if line.startswith("  - ") or line.startswith("- ") or line.startswith("  "):
                continue
            skip_aliases = False

        if strip_aliases and re.match(r"^aliases\s*:", line):
            skip_aliases = True
            continue

        if new_title is not None and re.match(r"^title\s*:", line):
            safe_title = new_title.replace('"', '\\"')
            if any(ch in safe_title for ch in (":", "#", "[", "]", "{", "}", "&", "*", "!", "|", ">", "'")):
                out.append(f'title: "{safe_title}"')
            else:
                out.append(f"title: {safe_title}")
            continue

        if re.match(r"^lang\s*:", line):
            out.append(f"lang: {target_lang}")
            has_lang = True
            continue

        out.append(line)

    if not has_lang:
        out.append(f"lang: {target_lang}")

    return "---\n" + "\n".join(out) + "\n---\n"
