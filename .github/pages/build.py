#!/usr/bin/env python3
"""
Zero-dependency static site generator for OpenHub Knowledge Base.
Scans industry category folders, parses Markdown + YAML frontmatter,
copies assets, and outputs a static site ready for GitHub Pages.
"""

import argparse
import hashlib
import html
import json
import os
import re
import shutil
import sys
from collections import Counter
from datetime import datetime
from pathlib import Path
from urllib.parse import quote, urlparse

# Preset industry categories in display order (mirrors AGENTS.md)
CATEGORY_ORDER = [
    "AI与技术",
    "AI教育",
    "产品与商业",
    "开发与运维",
    "Web3与金融",
    "其他",
]

IGNORE_DIRS = {
    ".git",
    ".github",
    "tools",
    "_site",
    "node_modules",
    ".vscode",
    ".idea",
}

REPO_URL = "https://github.com/douyaolai/openhub"


def parse_frontmatter(text: str):
    """Parse YAML-style frontmatter without PyYAML dependency."""
    m = re.match(r"^---\r?\n(.*?)\r?\n---\r?\n?", text, re.S)
    if not m:
        return {}, text
    raw_fm = m.group(1)
    body = text[m.end():]
    meta = {}
    for line in raw_fm.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        kv = re.match(r"^([A-Za-z0-9_-]+):\s*(.*)$", line)
        if not kv:
            continue
        key, val = kv.group(1).strip(), kv.group(2).strip()
        if key == "tags":
            if val.startswith("[") and val.endswith("]"):
                inner = val[1:-1]
                tags = [
                    t.strip().strip('"').strip("'")
                    for t in re.split(r"[,，]", inner)
                    if t.strip()
                ]
                meta["tags"] = tags
            else:
                meta["tags"] = [val] if val else []
        else:
            if (val.startswith('"') and val.endswith('"')) or (
                val.startswith("'") and val.endswith("'")
            ):
                val = val[1:-1]
            meta[key] = val
    meta.setdefault("tags", [])
    return meta, body


def extract_summary(body: str):
    """Extract the '一句话摘要' section blockquote text and return (summary, body_without_h1_and_summary)."""
    lines = body.splitlines()
    summary_lines = []
    out_lines = []
    i = 0
    # Strip leading H1 matching document title
    while i < len(lines) and not lines[i].strip():
        i += 1
    if i < len(lines) and re.match(r"^#\s+", lines[i]):
        i += 1
    while i < len(lines):
        line = lines[i]
        if re.match(r"^##\s+一句话摘要\s*$", line.strip()):
            i += 1
            while i < len(lines) and not lines[i].strip():
                i += 1
            while i < len(lines) and not re.match(r"^##\s+", lines[i].strip()):
                s = lines[i].strip()
                if s.startswith(">"):
                    s = re.sub(r"^>\s?", "", s)
                if s:
                    summary_lines.append(s)
                i += 1
            continue
        out_lines.append(line)
        i += 1
    summary = " ".join(summary_lines).strip()
    # Strip inline markdown syntax from plain summary for clean card/list/callout display
    summary = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", summary)
    summary = re.sub(r"`([^`]+)`", r"\1", summary)
    summary = re.sub(r"\*\*([^*]+)\*\*", r"\1", summary)
    summary = re.sub(r"__([^_]+)__", r"\1", summary)
    summary = re.sub(r"~~([^~]+)~~", r"\1", summary)
    return summary, "\n".join(out_lines).strip()


def extract_repo_meta(source: str, body: str):
    """Extract GitHub repo slug, stars, and language if present in markdown."""
    repo = ""
    stars = ""
    language = ""

    if source and "github.com/" in source:
        parsed = urlparse(source)
        parts = [p for p in parsed.path.strip("/").split("/") if p]
        if len(parts) >= 2:
            repo = f"{parts[0]}/{parts[1]}"

    # Pattern 1: | Star / Fork | 5,809 / 854 |
    m = re.search(r"\|\s*Star\s*/\s*Fork\s*\|\s*([0-9,]+(?:\.[0-9]+)?\s*[kKmM万]?)", body, re.I)
    if m:
        stars = m.group(1).strip()
    if not stars:
        # Pattern 2: | 热度 | 60,666 Star / ...
        m = re.search(r"\|\s*热度\s*\|\s*([0-9,]+(?:\.[0-9]+)?\s*[kKmM万]?)\s*[Ss]tar", body)
        if m:
            stars = m.group(1).strip()
    if not stars:
        # Pattern 3: | Stars | 12,345 |
        m = re.search(r"\|\s*Stars?\s*\|\s*([0-9,]+(?:\.[0-9]+)?\s*[kKmM万]?)", body, re.I)
        if m:
            stars = m.group(1).strip()
    if not stars and repo:
        # Fallback in summary/body: e.g. 30k Star / 14 万 Star
        m = re.search(r"([0-9,]+(?:\.[0-9]+)?\s*[kK万])\s*[Ss]tar", body)
        if m:
            stars = m.group(1).strip()

    # Format compact star string (e.g. 60,666 -> 60.7k, 5,809 -> 5.8k)
    stars = format_stars(stars)

    # Language extraction
    m_lang = re.search(r"\|\s*语言\s*(?:/\s*许可)?\s*\|\s*([^|/\n]+)", body)
    if m_lang:
        cand = m_lang.group(1).strip().strip("`")
        if cand and cand != "—" and len(cand) <= 24:
            language = cand
    if not language:
        m_lang2 = re.search(r"主语言\s*([A-Za-z0-9+#.-]+)", body)
        if m_lang2:
            language = m_lang2.group(1).strip()

    return repo, stars, language


def format_stars(raw: str) -> str:
    if not raw:
        return ""
    raw = raw.strip()
    if re.match(r"^[0-9,]+$", raw):
        n = int(raw.replace(",", ""))
        if n >= 10000:
            return f"{n / 1000:.1f}k"
        if n >= 1000:
            return f"{n / 1000:.1f}k"
        return str(n)
    return raw


def classify_subtype(doc_type: str, source: str, body: str) -> str:
    if doc_type == "图片":
        return "image"
    if doc_type == "文件" or (source and source.lower().endswith(".pdf")):
        return "pdf"
    if doc_type == "文字":
        return "text"
    if source and "github.com" in source.lower():
        return "github"
    if doc_type == "网址" or (source and source.startswith("http")):
        return "web"
    return "text"


def resolve_asset_url(rel_path: str, category: str) -> str:
    """Rewrite ./assets/foo.jpg -> ./assets/<encoded-category>/<encoded-filename>."""
    cleaned = rel_path.strip()
    if cleaned.startswith("./assets/"):
        fname = cleaned[len("./assets/"):]
        return f"./assets/{quote(category)}/{quote(fname)}"
    if cleaned.startswith("assets/"):
        fname = cleaned[len("assets/"):]
        return f"./assets/{quote(category)}/{quote(fname)}"
    return cleaned


def strip_markdown_plain(md: str) -> str:
    """Convert Markdown into clean plain text for search indexing."""
    text = re.sub(r"```.*?```", " ", md, flags=re.S)
    text = re.sub(r"</?(?:details|summary)[^>]*>", " ", text, flags=re.I)
    text = re.sub(r"!\[([^\]]*)\]\([^)]+\)", r" \1 ", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r" \1 ", text)
    text = re.sub(r"<https?://[^>]+>", " ", text)
    text = re.sub(r"[#>*`~|_\\-]+", " ", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip()


class MarkdownRenderer:
    """
    Clean, zero-dependency Markdown -> HTML renderer tailored to OpenHub's archive format.
    Supports headings (with TOC IDs), nested lists, indented tables inside lists,
    standard tables, fenced code blocks, blockquotes, <details>/<summary>,
    images (with lightbox hooks), PDF attachment cards, autolinks, and inline styles.
    """

    def __init__(self, category: str):
        self.category = category
        self.toc = []
        self.heading_counter = 0

    def render(self, md: str) -> str:
        # Normalize line endings
        md = md.replace("\r\n", "\n").replace("\r", "\n")
        return self._render_blocks(md.splitlines())

    def _next_heading_id(self, text: str) -> str:
        self.heading_counter += 1
        plain = re.sub(r"<[^>]+>", "", text).strip()
        slug = re.sub(r"[^\w\u4e00-\u9fff-]+", "-", plain).strip("-").lower()
        return f"h-{self.heading_counter}-{slug[:32]}" if slug else f"h-{self.heading_counter}"

    def _is_table_sep(self, line: str) -> bool:
        s = line.strip()
        if "|" not in s:
            return False
        cells = [c.strip() for c in s.strip("|").split("|")]
        if not cells:
            return False
        return all(bool(re.match(r"^:?-{2,}:?$", c)) for c in cells)

    def _parse_table_row(self, line: str):
        s = line.strip()
        if s.startswith("|"):
            s = s[1:]
        if s.endswith("|"):
            s = s[:-1]
        # Split by unescaped |
        cells = re.split(r"(?<!\\)\|", s)
        return [c.replace("\\|", "|").strip() for c in cells]

    def _render_table(self, header_line: str, sep_line: str, body_lines):
        headers = self._parse_table_row(header_line)
        sep_cells = self._parse_table_row(sep_line)
        aligns = []
        for sc in sep_cells:
            sc = sc.strip()
            if sc.startswith(":") and sc.endswith(":"):
                aligns.append("center")
            elif sc.endswith(":"):
                aligns.append("right")
            else:
                aligns.append("")

        out = ['<div class="md-table-wrap"><table class="md-table"><thead><tr>']
        for idx, h in enumerate(headers):
            al = f' style="text-align:{aligns[idx]}"' if idx < len(aligns) and aligns[idx] else ""
            out.append(f"<th{al}>{self._render_inline(h)}</th>")
        out.append("</tr></thead><tbody>")
        for row_line in body_lines:
            cells = self._parse_table_row(row_line)
            out.append("<tr>")
            for idx in range(len(headers)):
                val = cells[idx] if idx < len(cells) else ""
                al = f' style="text-align:{aligns[idx]}"' if idx < len(aligns) and aligns[idx] else ""
                out.append(f"<td{al}>{self._render_inline(val)}</td>")
            out.append("</tr>")
        out.append("</tbody></table></div>")
        return "".join(out)

    def _render_code_block(self, lang: str, code_lines):
        code_text = "\n".join(code_lines)
        safe_lang = html.escape(lang.strip()) if lang else ""
        lang_badge = f'<span class="code-lang">{safe_lang}</span>' if safe_lang else '<span class="code-lang">text</span>'
        return (
            f'<div class="code-block">'
            f'<div class="code-header">{lang_badge}'
            f'<button type="button" class="code-copy-btn" data-copy-code>复制</button></div>'
            f'<pre><code class="lang-{safe_lang}">{html.escape(code_text)}</code></pre>'
            f'</div>'
        )

    def _render_blocks(self, lines, allow_toc=True) -> str:
        out = []
        i = 0
        n = len(lines)

        while i < n:
            line = lines[i]
            stripped = line.strip()

            # Blank line
            if not stripped:
                i += 1
                continue

            # HTML <details> block
            if re.match(r"^<details(?:\s+[^>]*)?>$", stripped, re.I):
                open_attr = " open" if "open" in stripped.lower() else ""
                i += 1
                summary_text = "展开查看详情"
                inner_lines = []
                depth = 1
                while i < n and depth > 0:
                    cur = lines[i].strip()
                    if re.match(r"^<details(?:\s+[^>]*)?>$", cur, re.I):
                        depth += 1
                        inner_lines.append(lines[i])
                    elif re.match(r"^</details>$", cur, re.I):
                        depth -= 1
                        if depth > 0:
                            inner_lines.append(lines[i])
                    elif depth == 1 and re.match(r"^<summary>(.*?)</summary>$", cur, re.I):
                        m_sum = re.match(r"^<summary>(.*?)</summary>$", cur, re.I)
                        summary_text = m_sum.group(1).strip()
                    else:
                        inner_lines.append(lines[i])
                    i += 1
                inner_html = self._render_blocks(inner_lines, allow_toc=False)
                out.append(
                    f'<details class="md-details"{open_attr}>'
                    f'<summary class="md-summary"><span>{self._render_inline(summary_text)}</span>'
                    f'<svg class="details-chevron" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 4l4 4-4 4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
                    f'</summary>'
                    f'<div class="md-details-body">{inner_html}</div>'
                    f'</details>'
                )
                continue

            # Fenced code block
            m_fence = re.match(r"^(\s*)```(.*)$", line)
            if m_fence:
                lang = m_fence.group(2).strip()
                i += 1
                code_lines = []
                while i < n and not re.match(r"^\s*```\s*$", lines[i]):
                    code_lines.append(lines[i])
                    i += 1
                if i < n:
                    i += 1  # consume closing fence
                out.append(self._render_code_block(lang, code_lines))
                continue

            # Horizontal rule
            if re.match(r"^(?:---+|___+|\*\*\*+)\s*$", stripped):
                out.append('<hr class="md-hr" />')
                i += 1
                continue

            # Heading
            m_head = re.match(r"^(#{1,6})\s+(.+?)\s*#*\s*$", stripped)
            if m_head:
                level = len(m_head.group(1))
                text = m_head.group(2)
                rendered = self._render_inline(text)
                hid = self._next_heading_id(rendered)
                if allow_toc and level in (2, 3):
                    plain_title = re.sub(r"<[^>]+>", "", rendered).strip()
                    self.toc.append({"id": hid, "level": level, "text": plain_title})
                out.append(f'<h{level} id="{hid}" class="md-h{level}">{rendered}</h{level}>')
                i += 1
                continue

            # Table (top-level or indented)
            if "|" in stripped and i + 1 < n and self._is_table_sep(lines[i + 1]):
                header_line = lines[i]
                sep_line = lines[i + 1]
                i += 2
                body_rows = []
                while i < n and lines[i].strip() and "|" in lines[i]:
                    body_rows.append(lines[i])
                    i += 1
                out.append(self._render_table(header_line, sep_line, body_rows))
                continue

            # Blockquote
            if stripped.startswith(">"):
                bq_lines = []
                while i < n:
                    s = lines[i].strip()
                    if s.startswith(">"):
                        bq_lines.append(re.sub(r"^>\s?", "", s))
                        i += 1
                    elif not s:
                        # Peek ahead to see if blockquote continues immediately after blank line
                        if i + 1 < n and lines[i + 1].strip().startswith(">"):
                            bq_lines.append("")
                            i += 1
                        else:
                            break
                    else:
                        break
                bq_html = self._render_blocks(bq_lines, allow_toc=False)
                out.append(f'<blockquote class="md-blockquote">{bq_html}</blockquote>')
                continue

            # Unordered or ordered list
            if re.match(r"^(\s*)(?:[-*+]|\d+\.)\s+", line):
                list_html, i = self._parse_list(lines, i)
                out.append(list_html)
                continue

            # Standalone image line
            m_img = re.match(r"^!\[([^\]]*)\]\(([^)]+)\)\s*$", stripped)
            if m_img:
                alt = html.escape(m_img.group(1))
                src = resolve_asset_url(m_img.group(2), self.category)
                out.append(
                    f'<figure class="md-figure">'
                    f'<img src="{html.escape(src)}" alt="{alt}" loading="lazy" data-lightbox-img />'
                    f'{f"<figcaption>{alt}</figcaption>" if alt else ""}'
                    f'</figure>'
                )
                i += 1
                continue

            # Paragraph (collect consecutive text lines)
            para_lines = []
            while i < n:
                cur = lines[i]
                cs = cur.strip()
                if (
                    not cs
                    or re.match(r"^(#{1,6})\s+", cs)
                    or re.match(r"^<details(?:\s+[^>]*)?>$", cs, re.I)
                    or re.match(r"^\s*```", cur)
                    or re.match(r"^(?:---+|___+|\*\*\*+)\s*$", cs)
                    or cs.startswith(">")
                    or re.match(r"^(\s*)(?:[-*+]|\d+\.)\s+", cur)
                    or ("|" in cs and i + 1 < n and self._is_table_sep(lines[i + 1]))
                ):
                    break
                para_lines.append(cs)
                i += 1
            para_text = " ".join(para_lines)
            out.append(f"<p>{self._render_inline(para_text)}</p>")

        return "\n".join(out)

    def _parse_list(self, lines, start_idx):
        """Parse nested ul/ol lists, supporting indented tables, code blocks, and continuation paragraphs inside list items."""
        n = len(lines)
        m_first = re.match(r"^(\s*)([-*+]|\d+\.)\s+(.*)$", lines[start_idx])
        base_indent = len(m_first.group(1))
        is_ordered = bool(re.match(r"^\d+\.$", m_first.group(2)))
        tag = "ol" if is_ordered else "ul"
        items_html = []
        i = start_idx

        while i < n:
            line = lines[i]
            if not line.strip():
                # Look ahead to see if list continues at same or deeper indent
                j = i + 1
                while j < n and not lines[j].strip():
                    j += 1
                if j < n:
                    nxt = lines[j]
                    nxt_indent = len(nxt) - len(nxt.lstrip(" "))
                    m_same = re.match(r"^(\s*)([-*+]|\d+\.)\s+", nxt)
                    if m_same and len(m_same.group(1)) == base_indent:
                        nxt_ordered = bool(re.match(r"^\d+\.$", m_same.group(2)))
                        if nxt_ordered == is_ordered:
                            i = j
                            continue
                break

            m_item = re.match(r"^(\s*)([-*+]|\d+\.)\s+(.*)$", line)
            if not m_item or len(m_item.group(1)) != base_indent:
                break
            item_ordered = bool(re.match(r"^\d+\.$", m_item.group(2)))
            if item_ordered != is_ordered:
                break

            first_text = m_item.group(3)
            i += 1
            sub_lines = []

            # Gather indented continuation lines belonging to this list item
            while i < n:
                cur = lines[i]
                if not cur.strip():
                    # Check if next non-empty line is indented deeper than base_indent
                    j = i + 1
                    while j < n and not lines[j].strip():
                        j += 1
                    if j < n:
                        nxt = lines[j]
                        nxt_indent = len(nxt) - len(nxt.lstrip(" "))
                        if nxt_indent > base_indent:
                            sub_lines.append("")
                            i += 1
                            continue
                    break
                cur_indent = len(cur) - len(cur.lstrip(" "))
                if cur_indent > base_indent:
                    # Dedent by min(cur_indent, base_indent + 2)
                    strip_n = min(cur_indent, base_indent + 2)
                    sub_lines.append(cur[strip_n:])
                    i += 1
                else:
                    break

            item_parts = [f'<div class="li-main">{self._render_inline(first_text)}</div>']
            if sub_lines:
                sub_html = self._render_blocks(sub_lines, allow_toc=False)
                if sub_html:
                    item_parts.append(sub_html)
            items_html.append(f"<li>{''.join(item_parts)}</li>")

        return f'<{tag} class="md-list md-{tag}">{"".join(items_html)}</{tag}>', i

    def _render_inline(self, text: str) -> str:
        """Render inline Markdown: code spans, images, links, autolinks, bold, italic, strikethrough."""
        tokens = []

        def stash(raw_html: str) -> str:
            idx = len(tokens)
            tokens.append(raw_html)
            return f"\x00T{idx}\x00"

        # 1. Inline code spans
        def repl_code(m):
            return stash(f'<code class="md-code">{html.escape(m.group(1))}</code>')

        text = re.sub(r"`([^`]+)`", repl_code, text)

        # 2. Inline images
        def repl_img(m):
            alt = html.escape(m.group(1))
            src = resolve_asset_url(m.group(2), self.category)
            return stash(
                f'<img class="md-inline-img" src="{html.escape(src)}" alt="{alt}" loading="lazy" data-lightbox-img />'
            )

        text = re.sub(r"!\[([^\]]*)\]\(([^)]+)\)", repl_img, text)

        # 3. Markdown links [text](url)
        def repl_link(m):
            label = m.group(1)
            href = m.group(2).strip()
            if href.startswith("./assets/") or href.startswith("assets/"):
                resolved = resolve_asset_url(href, self.category)
                is_pdf = resolved.lower().endswith(".pdf")
                cls = "md-link md-pdf-link" if is_pdf else "md-link"
                icon = "📄 " if is_pdf else ""
                return stash(
                    f'<a class="{cls}" href="{html.escape(resolved)}" target="_blank" rel="noopener noreferrer">{icon}{html.escape(label)}</a>'
                )
            if href.startswith("http://") or href.startswith("https://"):
                return stash(
                    f'<a class="md-link" href="{html.escape(href)}" target="_blank" rel="noopener noreferrer">{html.escape(label)}</a>'
                )
            return stash(f'<a class="md-link" href="{html.escape(href)}">{html.escape(label)}</a>')

        text = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", repl_link, text)

        # 4. Autolinks <https://...>
        def repl_autolink(m):
            url = m.group(1)
            return stash(
                f'<a class="md-link" href="{html.escape(url)}" target="_blank" rel="noopener noreferrer">{html.escape(url)}</a>'
            )

        text = re.sub(r"<(https?://[^>]+)>", repl_autolink, text)

        # Escape remaining HTML safely
        text = html.escape(text)

        # 5. Bare URLs (not already inside links)
        def repl_bare_url(m):
            url = m.group(0)
            trail = ""
            while url and url[-1] in ".,;:!?)。，；：！？）":
                trail = url[-1] + trail
                url = url[:-1]
            return (
                stash(
                    f'<a class="md-link" href="{url}" target="_blank" rel="noopener noreferrer">{url}</a>'
                )
                + trail
            )

        text = re.sub(r"https?://[^\s<>\x00]+", repl_bare_url, text)

        # 6. Bold **...** and __...__
        text = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", text)
        text = re.sub(r"__([^_]+)__", r"<strong>\1</strong>", text)

        # 7. Strikethrough ~~...~~
        text = re.sub(r"~~([^~]+)~~", r"<del>\1</del>", text)

        # 8. Italic *...* and _..._ (avoid breaking snake_case words)
        text = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<em>\1</em>", text)
        text = re.sub(r"(?<![A-Za-z0-9_])_([^_]+)_(?![A-Za-z0-9_])", r"<em>\1</em>", text)

        # Restore stashed tokens
        for idx, tok in enumerate(tokens):
            text = text.replace(f"\x00T{idx}\x00", tok)

        return text


def make_slug(category: str, filename: str) -> str:
    """Stable URL-friendly ID based on relative path."""
    stem = Path(filename).stem
    raw = f"{category}/{stem}"
    short_hash = hashlib.md5(raw.encode("utf-8")).hexdigest()[:8]
    # Keep ASCII + date prefix readable if available
    m_date = re.match(r"^(\d{4}-\d{2}-\d{2})_", stem)
    date_part = m_date.group(1) if m_date else "doc"
    return f"{date_part}-{short_hash}"


def build_site(repo_root: Path, out_dir: Path, template_dir: Path):
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "data" / "posts").mkdir(parents=True, exist_ok=True)
    (out_dir / "assets").mkdir(parents=True, exist_ok=True)

    # Copy static template files
    for item in template_dir.iterdir():
        if item.is_file():
            shutil.copy2(item, out_dir / item.name)

    # Create .nojekyll so GitHub Pages serves everything directly
    (out_dir / ".nojekyll").write_text("", encoding="utf-8")

    # Discover categories
    discovered_cats = []
    for entry in sorted(repo_root.iterdir()):
        if not entry.is_dir():
            continue
        if entry.name in IGNORE_DIRS or entry.name.startswith("."):
            continue
        if any(entry.glob("*.md")):
            discovered_cats.append(entry.name)

    categories = [c for c in CATEGORY_ORDER if c in discovered_cats]
    for c in discovered_cats:
        if c not in categories:
            categories.append(c)

    posts = []
    tag_counter = Counter()
    date_counter = Counter()

    for category in categories:
        cat_dir = repo_root / category
        # Copy assets directory if present
        assets_dir = cat_dir / "assets"
        if assets_dir.is_dir():
            dest_assets = out_dir / "assets" / category
            shutil.copytree(assets_dir, dest_assets, dirs_exist_ok=True)

        for md_path in sorted(cat_dir.glob("*.md")):
            raw = md_path.read_text(encoding="utf-8")
            meta, body = parse_frontmatter(raw)
            summary, clean_body = extract_summary(body)

            title = meta.get("title") or md_path.stem
            date_str = meta.get("date") or ""
            if not date_str:
                m_d = re.match(r"^(\d{4}-\d{2}-\d{2})_", md_path.name)
                date_str = m_d.group(1) if m_d else "1970-01-01"
            doc_type = meta.get("type") or "文字"
            source = meta.get("source") or ""
            tags = meta.get("tags") or []

            subtype = classify_subtype(doc_type, source, body)
            repo_slug, stars, language = extract_repo_meta(source, body)

            # Domain for web links
            domain = ""
            if source.startswith("http://") or source.startswith("https://"):
                domain = urlparse(source).netloc.replace("www.", "")

            # Thumbnail for image posts
            thumbnail = ""
            if subtype == "image":
                if source.startswith("./assets/") or source.startswith("assets/"):
                    thumbnail = resolve_asset_url(source, category)
                else:
                    m_img = re.search(r"!\[[^\]]*\]\(([^)]+)\)", body)
                    if m_img:
                        thumbnail = resolve_asset_url(m_img.group(1), category)

            # PDF path & extra info
            pdf_url = ""
            pdf_meta = ""
            if subtype == "pdf":
                if source.startswith("./assets/") or source.startswith("assets/"):
                    pdf_url = resolve_asset_url(source, category)
                else:
                    m_pdf = re.search(r"\[[^\]]+\]\((\./assets/[^)]+\.pdf)\)", body, re.I)
                    if m_pdf:
                        pdf_url = resolve_asset_url(m_pdf.group(1), category)
                m_meta = re.search(r"\.pdf\)\s*（([^）]+)）", body)
                if m_meta:
                    pdf_meta = m_meta.group(1).strip()

            # Check if source in body has external link for pdf/image posts
            external_url = source if source.startswith("http") else ""
            if not external_url:
                m_orig = re.search(r"原(?:文链接|网址|出处)[：:]\s*<?(https?://[^\s>）)]+)", body)
                if m_orig:
                    external_url = m_orig.group(1)

            # Render Markdown to HTML
            renderer = MarkdownRenderer(category)
            content_html = renderer.render(clean_body)

            # Plain text for full-text search & read time
            plain_text = strip_markdown_plain(clean_body)
            char_count = len(plain_text)
            read_minutes = max(1, round(char_count / 450))

            slug = make_slug(category, md_path.name)
            rel_md_path = f"{category}/{md_path.name}"
            github_file_url = f"{REPO_URL}/blob/main/{quote(category)}/{quote(md_path.name)}"

            for t in tags:
                tag_counter[t] += 1
            date_counter[date_str] += 1

            post_index_entry = {
                "id": slug,
                "title": title,
                "date": date_str,
                "category": category,
                "type": doc_type,
                "subtype": subtype,
                "source": source,
                "externalUrl": external_url,
                "domain": domain,
                "repo": repo_slug,
                "stars": stars,
                "language": language,
                "tags": tags,
                "summary": summary,
                "thumbnail": thumbnail,
                "pdfUrl": pdf_url,
                "pdfMeta": pdf_meta,
                "readMinutes": read_minutes,
                "relPath": rel_md_path,
                "githubUrl": github_file_url,
                "searchText": plain_text[:3000],
            }
            posts.append(post_index_entry)

            post_detail = {
                **{k: v for k, v in post_index_entry.items() if k != "searchText"},
                "toc": renderer.toc,
                "html": content_html,
            }
            (out_dir / "data" / "posts" / f"{slug}.json").write_text(
                json.dumps(post_detail, ensure_ascii=False), encoding="utf-8"
            )

    # Sort posts newest first, then by category order and title
    cat_rank = {c: idx for idx, c in enumerate(categories)}
    posts.sort(key=lambda p: (p["date"], -cat_rank.get(p["category"], 99), p["title"]), reverse=True)

    # Category counts
    cat_counts = Counter(p["category"] for p in posts)
    subtype_counts = Counter(p["subtype"] for p in posts)

    latest_date = max((p["date"] for p in posts), default="")
    earliest_date = min((p["date"] for p in posts), default="")

    index_payload = {
        "site": {
            "title": "OpenHub",
            "subtitle": "个人知识库 · 智能内容归档与分析",
            "repoUrl": REPO_URL,
            "builtAt": datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC"),
            "totalPosts": len(posts),
            "totalTags": len(tag_counter),
            "latestDate": latest_date,
            "earliestDate": earliest_date,
        },
        "categories": [
            {"name": c, "count": cat_counts.get(c, 0)} for c in categories
        ],
        "subtypes": dict(subtype_counts),
        "tags": [
            {"name": name, "count": count}
            for name, count in tag_counter.most_common()
        ],
        "activity": dict(sorted(date_counter.items())),
        "posts": posts,
    }

    (out_dir / "data" / "index.json").write_text(
        json.dumps(index_payload, ensure_ascii=False), encoding="utf-8"
    )

    print(
        f"[OpenHub Pages] Built {len(posts)} posts across {len(categories)} categories "
        f"({len(tag_counter)} unique tags) -> {out_dir}"
    )


def main():
    parser = argparse.ArgumentParser(description="Build OpenHub GitHub Pages site")
    parser.add_argument(
        "--root",
        default=str(Path(__file__).resolve().parents[2]),
        help="Repository root directory",
    )
    parser.add_argument(
        "--out",
        default="_site",
        help="Output directory for generated static site",
    )
    args = parser.parse_args()

    repo_root = Path(args.root).resolve()
    out_dir = Path(args.out)
    if not out_dir.is_absolute():
        out_dir = repo_root / out_dir
    template_dir = Path(__file__).resolve().parent / "template"

    build_site(repo_root, out_dir, template_dir)


if __name__ == "__main__":
    main()
