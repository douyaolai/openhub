#!/usr/bin/env python3
"""
Zero-dependency static site generator for OpenHub Knowledge Base.
Scans industry category folders, parses Markdown + YAML frontmatter,
separates primary original content from legacy AI analysis sections,
converts .docx attachments to high-fidelity HTML previews (including merged tables & media),
copies assets, and outputs a static site ready for GitHub Pages.
"""

import argparse
import hashlib
import html
import json
import math
import os
import re
import shutil
import zipfile
import xml.etree.ElementTree as ET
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
PAGES_BASE_URL = "https://douyaolai.github.io/openhub"

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"


def fmt_file_size(num_bytes: int) -> str:
    if num_bytes < 1024:
        return f"{num_bytes} B"
    if num_bytes < 1024 * 1024:
        return f"{num_bytes / 1024:.1f} KB"
    return f"{num_bytes / (1024 * 1024):.1f} MB"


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


def split_sections(body: str):
    """
    Split document body into:
      - summary: plain text extracted from '## 一句话摘要'
      - original_md: primary content from '## 原文 / 原始资料' (or fallback body)
      - analysis_md: legacy content from '## 核心分析与要点' (collapsed in UI)
    """
    lines = body.replace("\r\n", "\n").replace("\r", "\n").splitlines()
    i = 0
    while i < len(lines) and not lines[i].strip():
        i += 1
    # Drop leading H1 (title is rendered in page header)
    if i < len(lines) and re.match(r"^#\s+", lines[i]):
        i += 1

    sections = []
    cur_heading = "__preamble__"
    cur_lines = []

    while i < len(lines):
        line = lines[i]
        m_h2 = re.match(r"^##\s+(.+?)\s*$", line.strip())
        if m_h2:
            sections.append((cur_heading, "\n".join(cur_lines).strip()))
            cur_heading = m_h2.group(1).strip()
            cur_lines = []
        else:
            cur_lines.append(line)
        i += 1
    sections.append((cur_heading, "\n".join(cur_lines).strip()))

    summary_raw = ""
    analysis_parts = []
    original_parts = []

    for heading, content in sections:
        if not content:
            continue
        if heading == "一句话摘要":
            s_lines = []
            for ln in content.splitlines():
                s = ln.strip()
                if s.startswith(">"):
                    s = re.sub(r"^>\s?", "", s)
                if s:
                    s_lines.append(s)
            summary_raw = " ".join(s_lines).strip()
        elif heading in ("核心分析与要点", "核心分析", "分析与要点"):
            analysis_parts.append(content)
        elif heading in ("原文 / 原始资料", "原文/原始资料", "原文", "原始资料", "内容", "__preamble__"):
            original_parts.append(content)
        else:
            # Preserve any custom H2 headings in original content
            original_parts.append(f"## {heading}\n\n{content}")

    # Strip inline markdown syntax from plain summary for clean card/list/callout display
    summary = summary_raw
    summary = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", summary)
    summary = re.sub(r"`([^`]+)`", r"\1", summary)
    summary = re.sub(r"\*\*([^*]+)\*\*", r"\1", summary)
    summary = re.sub(r"__([^_]+)__", r"\1", summary)
    summary = re.sub(r"~~([^~]+)~~", r"\1", summary)

    original_md = "\n\n".join(original_parts).strip()
    analysis_md = "\n\n".join(analysis_parts).strip()
    return summary, original_md, analysis_md


def clean_text_preamble(original_md: str) -> str:
    """Remove boilerplate '以下为用户提供的原始文字...' lead-in and divider for clean display."""
    cleaned = re.sub(
        r"^\s*(?:>\s*)?以下为用户(?:提供的|发送的)?原始文字[^\n]*\n+(?:---+\s*\n+)?",
        "",
        original_md,
        count=1,
    )
    return cleaned.strip()


def extract_hero_images(original_md: str, category: str):
    """
    Pull standalone Markdown images ![alt](./assets/...) out of original_md
    so image posts can render them in a dedicated Hero Media Stage without duplication.
    """
    images = []
    remaining_lines = []
    in_details = 0

    for line in original_md.splitlines():
        stripped = line.strip()
        if re.match(r"^<details(?:\s+[^>]*)?>$", stripped, re.I):
            in_details += 1
            remaining_lines.append(line)
            continue
        if re.match(r"^</details>$", stripped, re.I):
            in_details = max(0, in_details - 1)
            remaining_lines.append(line)
            continue

        if in_details == 0:
            m_img = re.match(r"^!\[([^\]]*)\]\(([^)]+)\)\s*$", stripped)
            if m_img:
                alt = m_img.group(1).strip()
                src = resolve_asset_url(m_img.group(2), category)
                images.append({"src": src, "alt": alt})
                continue
        remaining_lines.append(line)

    return images, "\n".join(remaining_lines).strip()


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

    m = re.search(r"\|\s*Star\s*/\s*Fork\s*\|\s*([0-9,]+(?:\.[0-9]+)?\s*[kKmM万]?)", body, re.I)
    if m:
        stars = m.group(1).strip()
    if not stars:
        m = re.search(r"\|\s*热度\s*\|\s*([0-9,]+(?:\.[0-9]+)?\s*[kKmM万]?)\s*[Ss]tar", body)
        if m:
            stars = m.group(1).strip()
    if not stars:
        m = re.search(r"\|\s*Stars?\s*\|\s*([0-9,]+(?:\.[0-9]+)?\s*[kKmM万]?)", body, re.I)
        if m:
            stars = m.group(1).strip()
    if not stars and repo:
        m = re.search(r"([0-9,]+(?:\.[0-9]+)?\s*[kK万])\s*[Ss]tar", body)
        if m:
            stars = m.group(1).strip()

    stars = format_stars(stars)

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
        if n >= 1000:
            return f"{n / 1000:.1f}k"
        return str(n)
    return raw


def classify_subtype(doc_type: str, source: str) -> str:
    src_l = (source or "").lower()
    if doc_type == "图片" or src_l.endswith((".png", ".jpg", ".jpeg", ".webp", ".gif")):
        return "image"
    if doc_type == "文件" or src_l.endswith((".pdf", ".docx", ".doc", ".xlsx", ".pptx")):
        return "file"
    if doc_type == "文字":
        return "text"
    if "github.com" in src_l:
        return "github"
    if doc_type == "网址" or src_l.startswith("http"):
        return "web"
    return "text"


def resolve_asset_url(rel_path: str, category: str) -> str:
    cleaned = rel_path.strip()
    if cleaned.startswith("./assets/"):
        fname = cleaned[len("./assets/"):]
        return f"./assets/{quote(category)}/{quote(fname)}"
    if cleaned.startswith("assets/"):
        fname = cleaned[len("assets/"):]
        return f"./assets/{quote(category)}/{quote(fname)}"
    return cleaned


def strip_markdown_plain(md: str) -> str:
    text = re.sub(r"```.*?```", " ", md, flags=re.S)
    text = re.sub(r"</?(?:details|summary)[^>]*>", " ", text, flags=re.I)
    text = re.sub(r"!\[([^\]]*)\]\([^)]+\)", r" \1 ", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r" \1 ", text)
    text = re.sub(r"<https?://[^>]+>", " ", text)
    text = re.sub(r"[#>*`~|_\\-]+", " ", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip()


# ============================================================================
# Zero-Dependency .docx -> High-Fidelity HTML Converter
# ============================================================================

def convert_docx_to_html(docx_path: Path, category: str, slug: str, out_dir: Path):
    """
    Parse a .docx archive using Python stdlib (zipfile + ElementTree) and render
    headings, formatted paragraphs, lists, hyperlinks, embedded images, and
    tables (with full colspan/gridSpan + rowspan/vMerge support) into clean HTML.
    Returns (html_str, plain_text_str).
    """
    if not docx_path.is_file():
        return "", ""

    try:
        zf = zipfile.ZipFile(docx_path, "r")
    except Exception:
        return "", ""

    with zf:
        if "word/document.xml" not in zf.namelist():
            return "", ""

        # Map relationships (hyperlinks & embedded images)
        rels = {}
        if "word/_rels/document.xml.rels" in zf.namelist():
            rel_root = ET.fromstring(zf.read("word/_rels/document.xml.rels"))
            for rel in rel_root:
                rid = rel.attrib.get("Id", "")
                target = rel.attrib.get("Target", "")
                rtype = rel.attrib.get("Type", "")
                if rid:
                    rels[rid] = (rtype, target)

        media_dir = out_dir / "assets" / category / "docx_media" / slug

        def export_media(target: str) -> str:
            zip_member = target if target.startswith("word/") else f"word/{target.lstrip('/')}"
            if zip_member not in zf.namelist():
                return ""
            fname = Path(zip_member).name
            media_dir.mkdir(parents=True, exist_ok=True)
            (media_dir / fname).write_bytes(zf.read(zip_member))
            return f"./assets/{quote(category)}/docx_media/{quote(slug)}/{quote(fname)}"

        def render_run(run_el) -> str:
            parts = []
            rpr = run_el.find(f"{{{W_NS}}}rPr")
            is_bold = False
            is_italic = False
            is_under = False
            if rpr is not None:
                b_el = rpr.find(f"{{{W_NS}}}b")
                if b_el is not None and b_el.attrib.get(f"{{{W_NS}}}val", "true") not in ("0", "false"):
                    is_bold = True
                i_el = rpr.find(f"{{{W_NS}}}i")
                if i_el is not None and i_el.attrib.get(f"{{{W_NS}}}val", "true") not in ("0", "false"):
                    is_italic = True
                u_el = rpr.find(f"{{{W_NS}}}u")
                if u_el is not None and u_el.attrib.get(f"{{{W_NS}}}val", "") not in ("none", "0", "false"):
                    is_under = True

            for child in run_el:
                tag = child.tag.split("}")[-1]
                if tag == "t":
                    parts.append(html.escape(child.text or ""))
                elif tag == "tab":
                    parts.append("&emsp;")
                elif tag in ("br", "cr"):
                    parts.append("<br/>")
                elif tag == "drawing":
                    for blip in child.iter(f"{{{A_NS}}}blip"):
                        embed_id = blip.attrib.get(f"{{{R_NS}}}embed", "")
                        if embed_id in rels:
                            _, target = rels[embed_id]
                            img_url = export_media(target)
                            if img_url:
                                parts.append(
                                    f'<img class="docx-img" src="{html.escape(img_url)}" alt="" loading="lazy" data-lightbox-img />'
                                )

            inner = "".join(parts)
            if not inner:
                return ""
            if is_bold:
                inner = f"<strong>{inner}</strong>"
            if is_italic:
                inner = f"<em>{inner}</em>"
            if is_under:
                inner = f"<u>{inner}</u>"
            return inner

        def render_paragraph(p_el, first_non_empty=False, inside_cell=False):
            ppr = p_el.find(f"{{{W_NS}}}pPr")
            style_val = ""
            jc_val = ""
            is_list = False
            if ppr is not None:
                ps = ppr.find(f"{{{W_NS}}}pStyle")
                if ps is not None:
                    style_val = ps.attrib.get(f"{{{W_NS}}}val", "")
                jc = ppr.find(f"{{{W_NS}}}jc")
                if jc is not None:
                    jc_val = jc.attrib.get(f"{{{W_NS}}}val", "")
                if ppr.find(f"{{{W_NS}}}numPr") is not None:
                    is_list = True

            segs = []
            for child in p_el:
                tag = child.tag.split("}")[-1]
                if tag == "r":
                    segs.append(render_run(child))
                elif tag == "hyperlink":
                    rid = child.attrib.get(f"{{{R_NS}}}id", "")
                    href = rels[rid][1] if rid in rels else ""
                    inner = "".join(render_run(r) for r in child.findall(f"{{{W_NS}}}r"))
                    if href and href.startswith(("http://", "https://")):
                        segs.append(
                            f'<a class="md-link" href="{html.escape(href)}" target="_blank" rel="noopener noreferrer">{inner}</a>'
                        )
                    else:
                        segs.append(inner)

            content = "".join(segs).strip()
            if not content:
                return ""

            align_style = ""
            if jc_val in ("center", "right") and not inside_cell:
                align_style = f' style="text-align:{jc_val}"'

            if inside_cell:
                return f"<p>{content}</p>"

            sl = style_val.lower()
            if "heading1" in sl or sl == "1" or (first_non_empty and len(re.sub(r"<[^>]+>", "", content)) <= 45):
                return f'<h2 class="docx-h1"{align_style}>{content}</h2>'
            if "heading2" in sl or sl == "2":
                return f'<h3 class="docx-h2"{align_style}>{content}</h3>'
            if "heading3" in sl or sl == "3":
                return f'<h4 class="docx-h3"{align_style}>{content}</h4>'
            if is_list:
                return f'<p class="docx-li"{align_style}>• {content}</p>'
            return f'<p class="docx-p"{align_style}>{content}</p>'

        def render_table(tbl_el) -> str:
            tr_els = tbl_el.findall(f"{{{W_NS}}}tr")
            if not tr_els:
                return ""

            # Build normalized grid handling gridSpan (colspan) and vMerge (rowspan)
            grid = []
            for tr in tr_els:
                row_cells = []
                col_idx = 0
                for tc in tr.findall(f"{{{W_NS}}}tc"):
                    tcpr = tc.find(f"{{{W_NS}}}tcPr")
                    colspan = 1
                    vmerge = None  # None | 'restart' | 'continue'
                    if tcpr is not None:
                        gs = tcpr.find(f"{{{W_NS}}}gridSpan")
                        if gs is not None:
                            try:
                                colspan = max(1, int(gs.attrib.get(f"{{{W_NS}}}val", "1")))
                            except ValueError:
                                colspan = 1
                        vm = tcpr.find(f"{{{W_NS}}}vMerge")
                        if vm is not None:
                            v_val = vm.attrib.get(f"{{{W_NS}}}val", "continue")
                            vmerge = "restart" if v_val == "restart" else "continue"

                    p_htmls = [
                        render_paragraph(p, inside_cell=True)
                        for p in tc.findall(f"{{{W_NS}}}p")
                    ]
                    cell_html = "".join(x for x in p_htmls if x)
                    cell_obj = {
                        "col": col_idx,
                        "colspan": colspan,
                        "rowspan": 1,
                        "vmerge": vmerge,
                        "skip": vmerge == "continue",
                        "html": cell_html,
                    }
                    row_cells.append(cell_obj)
                    col_idx += colspan
                grid.append(row_cells)

            # Resolve vertical merges (rowspan) by tracking active anchor cell per column index
            active_anchor = {}
            for row_cells in grid:
                for cell in row_cells:
                    c_start = cell["col"]
                    if cell["vmerge"] == "continue":
                        anchor = active_anchor.get(c_start)
                        if anchor is not None:
                            anchor["rowspan"] += 1
                            if cell["html"]:
                                anchor["html"] += cell["html"]
                        else:
                            # Orphan continue without restart; render as normal cell
                            cell["skip"] = False
                    elif cell["vmerge"] == "restart":
                        for c in range(c_start, c_start + cell["colspan"]):
                            active_anchor[c] = cell
                    else:
                        for c in range(c_start, c_start + cell["colspan"]):
                            active_anchor.pop(c, None)

            # Emit HTML table
            out = ['<div class="docx-table-wrap"><table class="docx-table">']
            for r_idx, row_cells in enumerate(grid):
                tag = "th" if r_idx == 0 else "td"
                if r_idx == 0:
                    out.append("<thead><tr>")
                elif r_idx == 1:
                    out.append("<tbody><tr>")
                else:
                    out.append("<tr>")

                for cell in row_cells:
                    if cell["skip"]:
                        continue
                    attrs = []
                    if cell["colspan"] > 1:
                        attrs.append(f'colspan="{cell["colspan"]}"')
                    if cell["rowspan"] > 1:
                        attrs.append(f'rowspan="{cell["rowspan"]}"')
                    if cell["rowspan"] > 1 and r_idx > 0:
                        attrs.append('class="docx-merged-cell"')
                    attr_str = (" " + " ".join(attrs)) if attrs else ""
                    out.append(f"<{tag}{attr_str}>{cell['html']}</{tag}>")

                if r_idx == 0:
                    out.append("</tr></thead>")
                else:
                    out.append("</tr>")

            if len(grid) > 1:
                out.append("</tbody>")
            out.append("</table></div>")
            return "".join(out)

        root = ET.fromstring(zf.read("word/document.xml"))
        body = root.find(f"{{{W_NS}}}body")
        if body is None:
            return "", ""

        blocks = []
        seen_first_p = False
        for el in body:
            tag = el.tag.split("}")[-1]
            if tag == "p":
                p_html = render_paragraph(el, first_non_empty=(not seen_first_p))
                if p_html:
                    seen_first_p = True
                    blocks.append(p_html)
            elif tag == "tbl":
                t_html = render_table(el)
                if t_html:
                    blocks.append(t_html)

        full_html = "\n".join(blocks)
        plain = re.sub(r"<[^>]+>", " ", full_html)
        plain = html.unescape(re.sub(r"\s+", " ", plain)).strip()
        return full_html, plain


# ============================================================================
# Zero-Dependency Markdown -> HTML Renderer
# ============================================================================

class MarkdownRenderer:
    def __init__(self, category: str):
        self.category = category
        self.toc = []
        self.heading_counter = 0

    def render(self, md: str, collect_toc=True) -> str:
        if not md:
            return ""
        md = md.replace("\r\n", "\n").replace("\r", "\n")
        return self._render_blocks(md.splitlines(), allow_toc=collect_toc)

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

            if not stripped:
                i += 1
                continue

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

            m_fence = re.match(r"^(\s*)```(.*)$", line)
            if m_fence:
                lang = m_fence.group(2).strip()
                i += 1
                code_lines = []
                while i < n and not re.match(r"^\s*```\s*$", lines[i]):
                    code_lines.append(lines[i])
                    i += 1
                if i < n:
                    i += 1
                out.append(self._render_code_block(lang, code_lines))
                continue

            if re.match(r"^(?:---+|___+|\*\*\*+)\s*$", stripped):
                out.append('<hr class="md-hr" />')
                i += 1
                continue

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

            if stripped.startswith(">"):
                bq_lines = []
                while i < n:
                    s = lines[i].strip()
                    if s.startswith(">"):
                        bq_lines.append(re.sub(r"^>\s?", "", s))
                        i += 1
                    elif not s:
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

            if re.match(r"^(\s*)(?:[-*+]|\d+\.)\s+", line):
                list_html, i = self._parse_list(lines, i)
                out.append(list_html)
                continue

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
            para_text = "<br/>".join(self._render_inline(p) for p in para_lines)
            out.append(f"<p>{para_text}</p>")

        return "\n".join(out)

    def _parse_list(self, lines, start_idx):
        n = len(lines)
        m_first = re.match(r"^(\s*)([-*+]|\d+\.)\s+(.*)$", lines[start_idx])
        base_indent = len(m_first.group(1))
        is_ordered = bool(re.match(r"^\d+\.$", m_first.group(2)))
        start_num = int(m_first.group(2).rstrip(".")) if is_ordered else 1
        tag = "ol" if is_ordered else "ul"
        start_attr = f' start="{start_num}"' if (is_ordered and start_num != 1) else ""
        items_html = []
        i = start_idx

        while i < n:
            line = lines[i]
            if not line.strip():
                j = i + 1
                while j < n and not lines[j].strip():
                    j += 1
                if j < n:
                    nxt = lines[j]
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

            while i < n:
                cur = lines[i]
                if not cur.strip():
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

        return f'<{tag}{start_attr} class="md-list md-{tag}">{"".join(items_html)}</{tag}>', i

    def _render_inline(self, text: str) -> str:
        tokens = []

        def stash(raw_html: str) -> str:
            idx = len(tokens)
            tokens.append(raw_html)
            return f"\x00T{idx}\x00"

        def repl_code(m):
            return stash(f'<code class="md-code">{html.escape(m.group(1))}</code>')

        text = re.sub(r"`([^`]+)`", repl_code, text)

        def repl_img(m):
            alt = html.escape(m.group(1))
            src = resolve_asset_url(m.group(2), self.category)
            return stash(
                f'<img class="md-inline-img" src="{html.escape(src)}" alt="{alt}" loading="lazy" data-lightbox-img />'
            )

        text = re.sub(r"!\[([^\]]*)\]\(([^)]+)\)", repl_img, text)

        def repl_link(m):
            label = m.group(1)
            href = m.group(2).strip()
            if href.startswith("./assets/") or href.startswith("assets/"):
                resolved = resolve_asset_url(href, self.category)
                is_doc = resolved.lower().endswith((".pdf", ".docx", ".doc", ".xlsx", ".pptx"))
                cls = "md-link md-doc-link" if is_doc else "md-link"
                icon = "📄 " if is_doc else ""
                return stash(
                    f'<a class="{cls}" href="{html.escape(resolved)}" target="_blank" rel="noopener noreferrer">{icon}{html.escape(label)}</a>'
                )
            if href.startswith("http://") or href.startswith("https://"):
                return stash(
                    f'<a class="md-link" href="{html.escape(href)}" target="_blank" rel="noopener noreferrer">{html.escape(label)}</a>'
                )
            return stash(f'<a class="md-link" href="{html.escape(href)}">{html.escape(label)}</a>')

        text = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", repl_link, text)

        def repl_autolink(m):
            url = m.group(1)
            return stash(
                f'<a class="md-link" href="{html.escape(url)}" target="_blank" rel="noopener noreferrer">{html.escape(url)}</a>'
            )

        text = re.sub(r"<(https?://[^>]+)>", repl_autolink, text)

        text = html.escape(text)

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

        text = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", text)
        text = re.sub(r"__([^_]+)__", r"<strong>\1</strong>", text)
        text = re.sub(r"~~([^~]+)~~", r"<del>\1</del>", text)
        text = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<em>\1</em>", text)
        text = re.sub(r"(?<![A-Za-z0-9_])_([^_]+)_(?![A-Za-z0-9_])", r"<em>\1</em>", text)

        for idx, tok in enumerate(tokens):
            text = text.replace(f"\x00T{idx}\x00", tok)

        return text


KW_STOPWORDS = {
    "开源", "开源项目", "工具", "平台", "系统", "应用", "服务", "方案", "指南", "教程",
    "手册", "清单", "汇总", "合集", "介绍", "分享", "观点", "思考", "方法", "框架",
    "模式", "机制", "结构", "内容", "信息", "产品", "商业", "技术", "开发", "学习",
    "教育", "管理", "运营", "成本", "节奏", "量化", "本地", "在线", "免费", "自动",
    "效率", "实用", "体验", "效果", "数据", "文件", "文档", "文章", "笔记", "总结",
    "知识库", "原件", "截图", "原文", "摘要", "记录", "项目",
    "the", "and", "for", "with", "from", "that", "this", "are", "you", "your",
    "can", "all", "not", "but", "use", "using", "http", "https", "github", "com",
    "www", "org", "net", "html", "json", "readme", "open", "source", "tool",
    "tools", "app", "web", "new", "one", "pro", "max", "mini", "plus", "google",
    "star", "fork", "mit", "apache", "license", "code", "key", "pdf", "docx",
    "root", "file", "line", "text", "link", "page", "pages", "site", "info",
    "version", "release", "issue", "repo", "main", "tree", "blob",
}

DOMAIN_SEEDS = [
    "美区", "美国卡", "跨境支付", "防封号", "账号风控", "代理", "组网",
    "微信", "英语学习", "儿童英语", "绘本", "数学", "间隔重复", "提示词",
    "自媒体", "短视频", "AI视频", "数字人", "声音克隆", "字幕", "剪辑", "动效",
    "自托管", "多智能体", "工作流", "爬虫", "量化交易", "加密资产", "创业", "合规",
    "智能家居", "远程桌面", "家庭教育", "小生意",
]


def normalize_kw(raw: str) -> str:
    s = re.sub(r"\s+", " ", (raw or "").strip())
    if not s:
        return ""
    low = s.lower()
    if low.endswith("s") and len(low) > 4 and not low.endswith(("ss", "us", "is", "js", "ts", "os", "as", "cs")):
        low = low[:-1]
    return low


def build_keyword_graph(posts: list, details_by_id: dict):
    """
    Build high-signal per-post keywords and cross-category related-post links
    with explicit shared keyword reasons to aid memory recall.
    """
    n = len(posts)
    if n == 0:
        return []

    # 1. Build canonical vocabulary from domain seeds + existing tags
    vocab = {}
    tag_freq = Counter()
    for seed in DOMAIN_SEEDS:
        nk = normalize_kw(seed)
        if nk:
            vocab[nk] = seed
    for p in posts:
        for t in p.get("tags") or []:
            nk = normalize_kw(t)
            if not nk or nk in KW_STOPWORDS or len(nk) < 2:
                continue
            tag_freq[nk] += 1
            if nk not in vocab or len(t) < len(vocab[nk]):
                vocab[nk] = t.strip()

    # 2. Score candidate keywords per post (tags + title/summary/body concept matches)
    doc_terms = []
    doc_raw_tags = []
    df = Counter()

    for p in posts:
        text_hi = f"{p['title']} {p['summary']}".lower()
        text_body = (p.get("searchText") or "")[:1800].lower()
        scores = Counter()
        own_tags = set()

        # Frontmatter tags (highest weight)
        for t in p.get("tags") or []:
            nk = normalize_kw(t)
            if not nk or len(nk) < 2:
                continue
            own_tags.add(nk)
            if nk not in KW_STOPWORDS:
                scores[nk] += 5

        # Known domain vocabulary matched in title/summary/body (enables cross-post linking even when tags differ)
        for nk in vocab:
            if nk in own_tags:
                continue
            is_ascii = bool(re.match(r"^[a-z0-9.+# -]+$", nk))
            if is_ascii:
                if len(nk) < 3:
                    continue
                pat = r"(?<![a-z0-9])" + re.escape(nk) + r"(?![a-z0-9])"
                if re.search(pat, text_hi):
                    scores[nk] += 3
                elif re.search(pat, text_body):
                    scores[nk] += 1
            else:
                if nk in text_hi:
                    scores[nk] += 3
                elif len(nk) >= 3 and nk in text_body:
                    scores[nk] += 1

        # Distinct English technical tokens from title/summary
        for tok in re.findall(r"[A-Za-z][A-Za-z0-9+#.-]{2,20}", f"{p['title']} {p['summary']}"):
            nk = normalize_kw(tok)
            if nk and nk not in KW_STOPWORDS and not nk.isdigit():
                scores[nk] += 2
                if nk not in vocab:
                    vocab[nk] = tok

        doc_terms.append(scores)
        doc_raw_tags.append(own_tags)
        for k in scores:
            df[k] += 1

    # 3. Assign refined keywords per post (deduplicating substring overlaps like 'Codex CLI' + 'codex')
    def dedup_keys(keys, limit=6):
        chosen = []
        for k in keys:
            disp = vocab.get(k, k)
            dl = disp.lower()
            if any(dl in c_disp.lower() or c_disp.lower() in dl for _, c_disp in chosen):
                continue
            chosen.append((k, disp))
            if len(chosen) >= limit:
                break
        return chosen

    kw_post_counts = Counter()
    post_kw_lists = []

    for i, p in enumerate(posts):
        sc = doc_terms[i]
        # Prefer terms that link across >= 2 posts OR are explicit tags on this post
        ranked = sorted(
            sc.keys(),
            key=lambda k: (
                1 if df[k] >= 2 else 0,
                1 if k in doc_raw_tags[i] else 0,
                sc[k],
                min(df[k], 12),
            ),
            reverse=True,
        )
        chosen = dedup_keys(ranked, limit=6)
        post_kw_lists.append(chosen)
        for k, _ in chosen:
            kw_post_counts[k] += 1

    # Compute exact matched post counts (keywords U tags) so chip counts == filtered result counts
    exact_kw_counts = Counter()
    for i, p in enumerate(posts):
        matched_norms = set(k for k, _ in post_kw_lists[i])
        for t in p.get("tags") or []:
            nt = normalize_kw(t)
            if nt:
                matched_norms.add(nt)
        for nk in matched_norms:
            exact_kw_counts[nk] += 1

    # Attach keywords to both index entries and detail payloads
    for i, p in enumerate(posts):
        kw_objs = [
            {"name": disp, "norm": k, "count": exact_kw_counts[k]}
            for k, disp in post_kw_lists[i]
        ]
        p["keywords"] = [x["name"] for x in kw_objs]
        p["keywordItems"] = kw_objs
        detail = details_by_id[p["id"]]
        detail["keywords"] = p["keywords"]
        detail["keywordItems"] = kw_objs

    # 4. Compute top related posts with shared keyword explanations
    max_df = max(28, int(n * 0.3))
    for i, pa in enumerate(posts):
        ta = doc_terms[i]
        scored = []
        for j, pb in enumerate(posts):
            if j == i:
                continue
            tb = doc_terms[j]
            shared = [
                k for k in (set(ta.keys()) & set(tb.keys()))
                if 2 <= df[k] <= max_df
            ]
            if not shared:
                continue

            sim = 0.0
            strong_hits = 0
            for k in shared:
                wa = min(ta[k], 5)
                wb = min(tb[k], 5)
                if wa >= 2 and wb >= 2:
                    strong_hits += 1
                idf = math.log((n + 1) / (df[k] + 0.5)) + 1.0
                sim += (wa * wb * idf) / 10.0

            # Filter out weak accidental single-word body matches
            if strong_hits == 0 and sim < 3.5:
                continue

            if pa["category"] == pb["category"]:
                sim += 0.8

            shared_ranked = sorted(
                shared,
                key=lambda k: (-(min(ta[k], tb[k])), -(ta[k] + tb[k]), df[k]),
            )
            shared_disp = [disp for _, disp in dedup_keys(shared_ranked, limit=3)]
            if not shared_disp:
                continue

            scored.append((sim, pb["date"], pb, shared_disp))

        scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
        related_list = [
            {
                "id": pb["id"],
                "title": pb["title"],
                "category": pb["category"],
                "date": pb["date"],
                "subtype": pb["subtype"],
                "docExt": pb["docExt"],
                "summary": pb["summary"],
                "shared": shared_disp,
            }
            for _, _, pb, shared_disp in scored[:5]
        ]
        details_by_id[pa["id"]]["related"] = related_list

    # Return aggregated keyword directory (count >= 2, using exact matched counts)
    agg = [
        {"name": vocab.get(k, k), "norm": k, "count": c}
        for k, c in exact_kw_counts.most_common()
        if c >= 2 and k in vocab and k not in KW_STOPWORDS
    ]
    return agg


def build_series_index(posts: list, details_by_id: dict):
    """
    Group posts sharing the same `series` frontmatter field into chronological timelines
    (earliest -> latest) so viewing any entry shows its full evolution thread.
    Also removes same-series entries from bottom `related` to avoid duplication.
    """
    grouped = {}
    for p in posts:
        sname = (p.get("series") or "").strip()
        if not sname:
            continue
        grouped.setdefault(sname, []).append(p)

    series_catalog = []
    for sname, members in grouped.items():
        # Sort chronologically ascending (e.g., v6.2 -> v6.3 -> v6.4)
        members.sort(key=lambda x: (x["date"], x["title"]))
        member_ids = {m["id"] for m in members}
        compact_items = [
            {
                "id": m["id"],
                "title": m["title"],
                "date": m["date"],
                "category": m["category"],
                "subtype": m["subtype"],
                "docExt": m["docExt"],
                "summary": m["summary"],
            }
            for m in members
        ]
        for idx, m in enumerate(members):
            detail = details_by_id[m["id"]]
            detail["seriesInfo"] = {
                "name": sname,
                "count": len(members),
                "index": idx,
                "items": compact_items,
            }
            # Avoid repeating exact same-series items in bottom loose keyword recall
            if detail.get("related"):
                detail["related"] = [r for r in detail["related"] if r["id"] not in member_ids]

        series_catalog.append(
            {
                "name": sname,
                "count": len(members),
                "firstDate": members[0]["date"],
                "latestDate": members[-1]["date"],
                "categories": sorted({m["category"] for m in members}),
                "items": compact_items,
            }
        )

    # Sort series catalog by most recently updated first
    series_catalog.sort(key=lambda s: (s["latestDate"], s["count"], s["name"]), reverse=True)
    return series_catalog


def make_slug(category: str, filename: str) -> str:
    stem = Path(filename).stem
    raw = f"{category}/{stem}"
    short_hash = hashlib.md5(raw.encode("utf-8")).hexdigest()[:8]
    m_date = re.match(r"^(\d{4}-\d{2}-\d{2})_", stem)
    date_part = m_date.group(1) if m_date else "doc"
    return f"{date_part}-{short_hash}"


def bundle_pdfjs(pdfjs_dir: Path, out_dir: Path) -> bool:
    """
    Copy same-origin PDF.js assets (pdf.min.js, pdf.worker.min.js, cmaps/, standard_fonts/)
    from an unpacked pdfjs-dist directory into _site/vendor/pdfjs/.
    """
    if not pdfjs_dir or not pdfjs_dir.is_dir():
        return False

    # Accept either the pdfjs-dist root or a dir containing build/pdf.min.js or pdf.min.js directly
    pdf_js = pdfjs_dir / "build" / "pdf.min.js"
    worker_js = pdfjs_dir / "build" / "pdf.worker.min.js"
    if not pdf_js.is_file():
        pdf_js = pdfjs_dir / "pdf.min.js"
        worker_js = pdfjs_dir / "pdf.worker.min.js"

    if not (pdf_js.is_file() and worker_js.is_file()):
        return False

    dest = out_dir / "vendor" / "pdfjs"
    dest.mkdir(parents=True, exist_ok=True)
    shutil.copy2(pdf_js, dest / "pdf.min.js")
    shutil.copy2(worker_js, dest / "pdf.worker.min.js")

    for sub in ("cmaps", "standard_fonts"):
        src_sub = pdfjs_dir / sub
        if src_sub.is_dir():
            shutil.copytree(src_sub, dest / sub, dirs_exist_ok=True)

    print(f"[OpenHub Pages] Bundled same-origin PDF.js -> {dest}")
    return True


def build_site(repo_root: Path, out_dir: Path, template_dir: Path, pdfjs_dir: Path = None):
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "data" / "posts").mkdir(parents=True, exist_ok=True)
    (out_dir / "assets").mkdir(parents=True, exist_ok=True)

    for item in template_dir.iterdir():
        if item.is_file():
            shutil.copy2(item, out_dir / item.name)

    (out_dir / ".nojekyll").write_text("", encoding="utf-8")

    # Auto-detect cached pdfjs-dist if --pdfjs-dir wasn't passed explicitly
    if pdfjs_dir is None:
        for cand in (
            repo_root / ".cache" / "pdfjs" / "node_modules" / "pdfjs-dist",
            repo_root / ".cache" / "pdfjs",
        ):
            if cand.is_dir():
                pdfjs_dir = cand
                break
    has_pdfjs = bundle_pdfjs(pdfjs_dir, out_dir)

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
    details_by_id = {}
    tag_counter = Counter()
    date_counter = Counter()

    for category in categories:
        cat_dir = repo_root / category
        assets_dir = cat_dir / "assets"
        if assets_dir.is_dir():
            dest_assets = out_dir / "assets" / category
            shutil.copytree(assets_dir, dest_assets, dirs_exist_ok=True)

        for md_path in sorted(cat_dir.glob("*.md")):
            raw = md_path.read_text(encoding="utf-8")
            meta, body = parse_frontmatter(raw)
            summary, original_md, analysis_md = split_sections(body)

            title = meta.get("title") or md_path.stem
            date_str = meta.get("date") or ""
            if not date_str:
                m_d = re.match(r"^(\d{4}-\d{2}-\d{2})_", md_path.name)
                date_str = m_d.group(1) if m_d else "1970-01-01"
            doc_type = meta.get("type") or "文字"
            source = meta.get("source") or ""
            series_name = (meta.get("series") or "").strip()
            tags = meta.get("tags") or []

            subtype = classify_subtype(doc_type, source)
            repo_slug, stars, language = extract_repo_meta(source, body)
            slug = make_slug(category, md_path.name)

            domain = ""
            if source.startswith(("http://", "https://")):
                domain = urlparse(source).netloc.replace("www.", "")

            # External URL fallback (for file/image posts referencing an X/web source)
            external_url = source if source.startswith(("http://", "https://")) else ""
            if not external_url:
                m_orig = re.search(r"原(?:文链接|网址|出处)[：:]\s*<?(https?://[^\s>）)]+)", body)
                if m_orig:
                    external_url = m_orig.group(1)

            # Image handling
            thumbnail = ""
            hero_images = []
            if subtype == "image":
                hero_images, original_md = extract_hero_images(original_md, category)
                if source.startswith(("./assets/", "assets/")):
                    src_url = resolve_asset_url(source, category)
                    thumbnail = src_url
                    if not any(im["src"] == src_url for im in hero_images):
                        hero_images.insert(0, {"src": src_url, "alt": title})
                elif hero_images:
                    thumbnail = hero_images[0]["src"]

            # Document attachment handling (.pdf, .docx, .md, .txt, etc.)
            doc_url = ""
            doc_ext = ""
            doc_name = ""
            doc_size = ""
            doc_meta = ""
            docx_html = ""
            doc_preview_html = ""
            doc_raw_text = ""
            doc_plain = ""
            doc_public_url = ""

            if subtype == "file":
                rel_asset = ""
                if source.startswith(("./assets/", "assets/")):
                    rel_asset = source
                else:
                    m_doc = re.search(r"\[[^\]]+\]\((\./assets/[^)]+)\)", body)
                    if m_doc:
                        rel_asset = m_doc.group(1)

                if rel_asset:
                    fname = rel_asset.replace("./assets/", "").replace("assets/", "")
                    disk_file = cat_dir / "assets" / fname
                    doc_url = resolve_asset_url(rel_asset, category)
                    doc_public_url = f"{PAGES_BASE_URL}/assets/{quote(category)}/{quote(fname)}"
                    doc_name = fname
                    doc_ext = Path(fname).suffix.lstrip(".").lower()
                    if disk_file.is_file():
                        doc_size = fmt_file_size(disk_file.stat().st_size)
                    m_meta = re.search(r"\.[a-zA-Z0-9]+\)\s*（([^）]+)）", body)
                    if m_meta:
                        doc_meta = m_meta.group(1).strip()
                    if doc_ext == "docx" and disk_file.is_file():
                        docx_html, doc_plain = convert_docx_to_html(disk_file, category, slug, out_dir)
                        doc_preview_html = docx_html
                    elif doc_ext in ("md", "markdown") and disk_file.is_file():
                        att_raw = disk_file.read_text(encoding="utf-8", errors="replace")
                        _, att_body = parse_frontmatter(att_raw)
                        doc_raw_text = att_raw.strip()
                        att_renderer = MarkdownRenderer(category)
                        doc_preview_html = att_renderer.render(att_body, collect_toc=False)
                        doc_plain = strip_markdown_plain(att_body)
                    elif doc_ext == "txt" and disk_file.is_file():
                        att_raw = disk_file.read_text(encoding="utf-8", errors="replace")
                        doc_raw_text = att_raw.strip()
                        doc_preview_html = f'<pre class="txt-preview-pre">{html.escape(doc_raw_text)}</pre>'
                        doc_plain = re.sub(r"\s+", " ", doc_raw_text).strip()

            # Text handling: strip boilerplate preamble & keep raw copyable text
            raw_text = ""
            if subtype == "text":
                original_md = clean_text_preamble(original_md)
                raw_text = original_md

            # Render primary original content & optional legacy analysis
            orig_renderer = MarkdownRenderer(category)
            original_html = orig_renderer.render(original_md, collect_toc=True)

            analysis_renderer = MarkdownRenderer(category)
            analysis_html = analysis_renderer.render(analysis_md, collect_toc=False) if analysis_md else ""

            # Search plain text covers original content + attachment content + legacy analysis
            plain_parts = [
                strip_markdown_plain(original_md),
                doc_plain,
                strip_markdown_plain(analysis_md),
            ]
            plain_text = " ".join(p for p in plain_parts if p).strip()
            read_minutes = max(1, round(len(plain_text) / 450))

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
                "series": series_name,
                "tags": tags,
                "summary": summary,
                "thumbnail": thumbnail,
                "docUrl": doc_url,
                "docPublicUrl": doc_public_url,
                "docExt": doc_ext,
                "docName": doc_name,
                "docSize": doc_size,
                "docMeta": doc_meta,
                "readMinutes": read_minutes,
                "relPath": rel_md_path,
                "githubUrl": github_file_url,
                "searchText": plain_text[:4500],
            }
            posts.append(post_index_entry)

            post_detail = {
                **{k: v for k, v in post_index_entry.items() if k != "searchText"},
                "rawText": raw_text,
                "images": hero_images,
                "docxHtml": docx_html,
                "docPreviewHtml": doc_preview_html,
                "docRawText": doc_raw_text,
                "originalHtml": original_html,
                "analysisHtml": analysis_html,
                "toc": orig_renderer.toc,
            }
            details_by_id[slug] = post_detail

    cat_rank = {c: idx for idx, c in enumerate(categories)}
    posts.sort(key=lambda p: (p["date"], -cat_rank.get(p["category"], 99), p["title"]), reverse=True)

    # Compute cross-post keywords & similarity graph, then chronological series timelines
    aggregated_keywords = build_keyword_graph(posts, details_by_id)
    series_catalog = build_series_index(posts, details_by_id)

    for slug, post_detail in details_by_id.items():
        (out_dir / "data" / "posts" / f"{slug}.json").write_text(
            json.dumps(post_detail, ensure_ascii=False), encoding="utf-8"
        )

    cat_counts = Counter(p["category"] for p in posts)
    subtype_counts = Counter(p["subtype"] for p in posts)

    latest_date = max((p["date"] for p in posts), default="")
    earliest_date = min((p["date"] for p in posts), default="")

    index_payload = {
        "site": {
            "title": "OpenHub",
            "subtitle": "个人知识库 · 智能内容归档",
            "repoUrl": REPO_URL,
            "builtAt": datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC"),
            "totalPosts": len(posts),
            "totalTags": len(tag_counter),
            "totalSeries": len(series_catalog),
            "latestDate": latest_date,
            "earliestDate": earliest_date,
            "hasPdfjs": has_pdfjs,
        },
        "categories": [
            {"name": c, "count": cat_counts.get(c, 0)} for c in categories
        ],
        "subtypes": dict(subtype_counts),
        "series": series_catalog,
        "keywords": aggregated_keywords,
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
    parser.add_argument(
        "--pdfjs-dir",
        default="",
        help="Optional path to unpacked pdfjs-dist package to bundle same-origin PDF.js",
    )
    args = parser.parse_args()

    repo_root = Path(args.root).resolve()
    out_dir = Path(args.out)
    if not out_dir.is_absolute():
        out_dir = repo_root / out_dir
    template_dir = Path(__file__).resolve().parent / "template"
    pdfjs_dir = Path(args.pdfjs_dir).resolve() if args.pdfjs_dir else None

    build_site(repo_root, out_dir, template_dir, pdfjs_dir=pdfjs_dir)


if __name__ == "__main__":
    main()
