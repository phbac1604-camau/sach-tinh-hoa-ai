from __future__ import annotations

import html
import io
import json
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Any

import fitz  # PyMuPDF
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt, RGBColor

from backend.config import BOOKS_DIR, EXPORTS_DIR, ascii_slug, sanitize_id
from backend.storage import ensure_vault_dirs, get_audio_dir


def _pick_unicode_font() -> tuple[str, str]:
    """Return (font_dir, font_filename) for Vietnamese Unicode PDF rendering."""
    fonts_dir = Path(r"C:\Windows\Fonts")
    for candidate in ("segoeui.ttf", "arial.ttf", "tahoma.ttf"):
        if (fonts_dir / candidate).exists():
            return str(fonts_dir), candidate
    return str(fonts_dir), "arial.ttf"


def export_word(book: dict[str, Any], bilingual: bool = False) -> bytes:
    """Export the book to a clean styled .docx file."""
    doc = Document()

    # Title block
    title_p = doc.add_paragraph()
    title_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run_t = title_p.add_run(book.get("title", "Sách Tinh Hoa"))
    run_t.bold = True
    run_t.font.size = Pt(22)
    run_t.font.name = "Segoe UI"
    run_t.font.color.rgb = RGBColor(0x9A, 0x34, 0x12)

    subtitle = doc.add_paragraph()
    subtitle.alignment = WD_ALIGN_PARAGRAPH.CENTER
    mode_lbl = "Bản Song Ngữ (Gốc + Tiếng Việt)" if bilingual else "Bản Tiếng Việt Tinh Hoa"
    author_txt = f"Tác giả: {book['author']} • " if book.get("author") else ""
    r_sub = subtitle.add_run(f"{author_txt}{mode_lbl}")
    r_sub.italic = True
    r_sub.font.size = Pt(11)
    r_sub.font.name = "Segoe UI"
    r_sub.font.color.rgb = RGBColor(0x5C, 0x64, 0x70)

    doc.add_paragraph("")

    for ch in book.get("chapters", []):
        h = doc.add_heading(ch.get("title", "Chương"), level=1)
        for run in h.runs:
            run.font.name = "Segoe UI"
            run.font.color.rgb = RGBColor(0x7C, 0x2D, 0x12)

        for seg in ch.get("segments", []):
            h2 = doc.add_heading(seg.get("title", seg.get("short_label", "Phần")), level=2)
            for run in h2.runs:
                run.font.name = "Segoe UI"
                run.font.color.rgb = RGBColor(0xD9, 0x77, 0x06)

            sents_vi = seg.get("sentences_vi", [])
            sents_orig = seg.get("sentences_orig", [])
            for idx, s_vi in enumerate(sents_vi):
                s_orig = sents_orig[idx] if bilingual and idx < len(sents_orig) else ""
                if s_orig:
                    p_orig = doc.add_paragraph()
                    p_orig.paragraph_format.space_after = Pt(1)
                    ro = p_orig.add_run(s_orig)
                    ro.italic = True
                    ro.font.size = Pt(10.5)
                    ro.font.name = "Segoe UI"
                    ro.font.color.rgb = RGBColor(0x5C, 0x64, 0x70)

                p_vi = doc.add_paragraph()
                p_vi.paragraph_format.space_after = Pt(7 if bilingual else 5)
                rv = p_vi.add_run(s_vi)
                rv.font.size = Pt(11.5)
                rv.font.name = "Segoe UI"
                rv.font.color.rgb = RGBColor(0x1F, 0x24, 0x2D)

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def export_favorites_docx(book: dict[str, Any], favorites: list[dict[str, Any]]) -> bytes:
    """Export the book's saved favorite quotes notebook to .docx."""
    doc = Document()

    title_p = doc.add_paragraph()
    title_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    rt = title_p.add_run("Sổ Tay Tâm Đắc")
    rt.bold = True
    rt.font.size = Pt(22)
    rt.font.name = "Segoe UI"
    rt.font.color.rgb = RGBColor(0x9A, 0x34, 0x12)

    sub = doc.add_paragraph()
    sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
    rs = sub.add_run(f"Trích lọc từ cuốn: {book.get('title', 'Sách Tinh Hoa')} ({len(favorites)} câu lưu giữ)")
    rs.italic = True
    rs.font.size = Pt(11)
    rs.font.name = "Segoe UI"
    rs.font.color.rgb = RGBColor(0x5C, 0x64, 0x70)

    doc.add_paragraph("")

    if not favorites:
        p = doc.add_paragraph("Chưa có câu tâm đắc nào được lưu cho cuốn sách này.")
        for r in p.runs:
            r.font.name = "Segoe UI"
    else:
        for i, fav in enumerate(favorites, start=1):
            meta = doc.add_paragraph()
            meta.paragraph_format.space_after = Pt(2)
            rm = meta.add_run(f"{i}. {fav.get('segment_title') or fav.get('chapter_title') or 'Trích dẫn'}")
            rm.bold = True
            rm.font.size = Pt(10.5)
            rm.font.name = "Segoe UI"
            rm.font.color.rgb = RGBColor(0xD9, 0x77, 0x06)

            if fav.get("text_orig"):
                po = doc.add_paragraph()
                po.paragraph_format.left_indent = Pt(18)
                po.paragraph_format.space_after = Pt(2)
                ro = po.add_run(fav["text_orig"])
                ro.italic = True
                ro.font.size = Pt(10.5)
                ro.font.name = "Segoe UI"
                ro.font.color.rgb = RGBColor(0x5C, 0x64, 0x70)

            pq = doc.add_paragraph()
            pq.paragraph_format.left_indent = Pt(18)
            pq.paragraph_format.space_after = Pt(10)
            rq = pq.add_run(f"“{fav.get('text_vi', '')}”")
            rq.font.size = Pt(12)
            rq.font.name = "Segoe UI"
            rq.font.color.rgb = RGBColor(0x1F, 0x24, 0x2D)

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def export_pdf(book: dict[str, Any]) -> bytes:
    """Export the book to a clean multi-page A4 PDF with full Vietnamese font support."""
    font_dir, font_file = _pick_unicode_font()
    parts: list[str] = [
        f"<div class='cover'>",
        f"<h1>{html.escape(book.get('title', 'Sách Tinh Hoa'))}</h1>",
    ]
    if book.get("author"):
        parts.append(f"<p class='author'>Tác giả: {html.escape(book['author'])}</p>")
    parts.append("<p class='tagline'>Tủ Sách Tinh Hoa AI — Bản Đọc PDF</p></div>")

    for ch in book.get("chapters", []):
        parts.append(f"<h2>{html.escape(ch.get('title', 'Chương'))}</h2>")
        for seg in ch.get("segments", []):
            parts.append(f"<h3>{html.escape(seg.get('title', seg.get('short_label', 'Phần')))}</h3>")
            for s_vi in seg.get("sentences_vi", []):
                parts.append(f"<p class='body'>{html.escape(s_vi)}</p>")

    html_content = "\n".join(parts)
    css = f"""
    @font-face {{
        font-family: "VnBook";
        src: url("{font_file}");
    }}
    body {{
        font-family: "VnBook", sans-serif;
        color: #1F242D;
        line-height: 1.55;
        font-size: 11pt;
    }}
    .cover {{
        text-align: center;
        margin-bottom: 18pt;
        padding-bottom: 10pt;
        border-bottom: 1.5pt solid #D97706;
    }}
    h1 {{
        color: #9A3412;
        font-size: 20pt;
        margin-bottom: 6pt;
    }}
    .author {{
        color: #5C6470;
        font-size: 11pt;
        margin: 2pt 0;
    }}
    .tagline {{
        color: #868E9B;
        font-size: 9.5pt;
        margin: 2pt 0;
    }}
    h2 {{
        color: #7C2D12;
        font-size: 14pt;
        margin-top: 16pt;
        margin-bottom: 6pt;
    }}
    h3 {{
        color: #B45309;
        font-size: 11.5pt;
        margin-top: 10pt;
        margin-bottom: 4pt;
    }}
    p.body {{
        margin-top: 0;
        margin-bottom: 6pt;
        text-align: left;
    }}
    """

    archive = fitz.Archive(font_dir)
    story = fitz.Story(html=html_content, user_css=css, archive=archive)
    mediabox = fitz.paper_rect("a4")
    where = mediabox + (48, 52, -48, -52)

    out_buf = io.BytesIO()
    writer = fitz.DocumentWriter(out_buf)
    more = 1
    while more:
        dev = writer.begin_page(mediabox)
        more, _ = story.place(where)
        story.draw(dev)
        writer.end_page()
    writer.close()
    return out_buf.getvalue()


def _build_portable_html(book: dict[str, Any], available_audio: dict[str, str]) -> str:
    """Create a self-contained offline HTML player with zero personal data."""
    safe_book = {
        "title": book.get("title", "Sách Tinh Hoa"),
        "author": book.get("author", ""),
        "chapters": book.get("chapters", []),
    }
    data_json = json.dumps(safe_book, ensure_ascii=False).replace("</", "<\\/")
    audio_json = json.dumps(available_audio, ensure_ascii=False)
    esc_title = html.escape(safe_book["title"])

    return f"""<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>{esc_title} — Nghe Sách Di Động</title>
<style>
  :root {{
    --bg: #FAF5EC; --surface: #FFFFFF; --soft: #F5EDE0; --text: #1F242D;
    --muted: #5C6470; --brand: #9A3412; --gold: #D97706; --hl: #FEF08A; --border: #E4DBC9;
  }}
  body.night {{
    --bg: #111622; --surface: #1A2131; --soft: #232C40; --text: #EAEFF7;
    --muted: #A9B4C7; --brand: #F59E0B; --gold: #FBBF24; --hl: #3A2E14; --border: #2D374D;
  }}
  * {{ box-sizing: border-box; }}
  body {{ margin: 0; font-family: "Segoe UI", system-ui, sans-serif; background: var(--bg); color: var(--text); padding-bottom: 110px; }}
  header {{ position: sticky; top: 0; background: var(--surface); border-bottom: 1px solid var(--border); padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; gap: 10px; z-index: 20; }}
  h1 {{ font-size: 1rem; margin: 0; color: var(--brand); }}
  .btn {{ background: var(--soft); color: var(--text); border: 1px solid var(--border); padding: 7px 12px; border-radius: 10px; cursor: pointer; font-weight: 600; }}
  .wrap {{ max-width: 820px; margin: 16px auto; padding: 0 14px; }}
  .seg-btn {{ display: block; width: 100%; text-align: left; margin-bottom: 8px; padding: 10px 12px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; cursor: pointer; color: var(--text); font-weight: 600; }}
  .seg-btn.active {{ border-color: var(--gold); background: var(--hl); }}
  .card {{ background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 18px; margin-top: 12px; }}
  .sent {{ padding: 9px 12px; border-radius: 10px; margin-bottom: 8px; line-height: 1.78; font-size: 1.15rem; }}
  .orig {{ display: block; font-size: 0.92rem; color: var(--muted); font-style: italic; margin-bottom: 4px; }}
  .dock {{ position: fixed; left: 0; right: 0; bottom: 0; background: var(--surface); border-top: 1px solid var(--border); padding: 10px 16px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }}
  audio {{ flex: 1; min-width: 220px; }}
</style>
</head>
<body>
<header>
  <h1>📖 {esc_title}</h1>
  <button class="btn" id="themeBtn">🌙 Nền tối</button>
</header>
<div class="wrap">
  <div id="toc"></div>
  <div class="card">
    <h2 id="segTitle" style="margin-top:0;color:var(--brand);font-size:1.15rem;"></h2>
    <div id="content"></div>
  </div>
</div>
<div class="dock">
  <strong id="nowLabel" style="font-size:0.88rem;"></strong>
  <audio id="player" controls preload="none"></audio>
</div>
<script>
const BOOK = {data_json};
const AUDIO_MAP = {audio_json};
let currentSeg = null;
const toc = document.getElementById('toc');
const content = document.getElementById('content');
const segTitle = document.getElementById('segTitle');
const nowLabel = document.getElementById('nowLabel');
const player = document.getElementById('player');

document.getElementById('themeBtn').onclick = () => {{
  document.body.classList.toggle('night');
  document.getElementById('themeBtn').textContent = document.body.classList.contains('night') ? '☀️ Nền sáng' : '🌙 Nền tối';
}};

function renderSeg(seg) {{
  currentSeg = seg;
  segTitle.textContent = seg.title || seg.short_label;
  nowLabel.textContent = seg.short_label || '';
  document.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.id === seg.segment_id));
  content.innerHTML = '';
  (seg.sentences_vi || []).forEach((s, i) => {{
    const div = document.createElement('div');
    div.className = 'sent';
    const orig = (seg.sentences_orig || [])[i];
    if (orig) {{
      const o = document.createElement('span');
      o.className = 'orig';
      o.textContent = orig;
      div.appendChild(o);
    }}
    const v = document.createElement('span');
    v.textContent = s;
    div.appendChild(v);
    content.appendChild(div);
  }});
  const src = AUDIO_MAP[seg.segment_id];
  if (src) {{
    player.src = src;
    player.style.display = 'block';
  }} else {{
    player.removeAttribute('src');
    player.style.display = 'none';
  }}
}}

let first = null;
(BOOK.chapters || []).forEach(ch => {{
  const h = document.createElement('div');
  h.style.cssText = 'font-weight:700;margin:12px 0 6px;color:var(--brand);font-size:0.95rem;';
  h.textContent = ch.title;
  toc.appendChild(h);
  (ch.segments || []).forEach(seg => {{
    if (!first) first = seg;
    const btn = document.createElement('button');
    btn.className = 'seg-btn';
    btn.dataset.id = seg.segment_id;
    btn.textContent = (seg.title || seg.short_label) + (AUDIO_MAP[seg.segment_id] ? ' 🎧' : '');
    btn.onclick = () => renderSeg(seg);
    toc.appendChild(btn);
  }});
}});
if (first) renderSeg(first);
</script>
</body>
</html>"""


def build_gift_package(book: dict[str, Any]) -> dict[str, Any]:
    """Bundle a sanitized standalone gift .zip for sharing with friends."""
    ensure_vault_dirs()
    book_id = sanitize_id(book["book_id"], "book_id")
    slug = ascii_slug(book.get("title", "sach_tinh_hoa"))
    zip_filename = f"Qua_Tang_{slug}_{book_id[:6]}.zip"
    zip_path = EXPORTS_DIR / zip_filename

    audio_dir = get_audio_dir(book_id)
    included_audio: dict[str, str] = {}
    audio_files_to_pack: list[tuple[str, Path]] = []

    for ch in book.get("chapters", []):
        for seg in ch.get("segments", []):
            seg_id = seg["segment_id"]
            # Pick first cached mp3 for this segment (prefer nu_bac)
            for candidate in (f"{seg_id}_nu_bac.mp3", f"{seg_id}_nu_nam.mp3", f"{seg_id}_nam_tram.mp3"):
                p = audio_dir / candidate
                if p.exists() and p.stat().st_size > 1000:
                    arc = f"audio/{candidate}"
                    included_audio[seg_id] = arc
                    audio_files_to_pack.append((arc, p))
                    break

    portable_html = _build_portable_html(book, included_audio)
    docx_bytes = export_word(book, bilingual=bool(book.get("has_bilingual")))
    pdf_bytes = export_pdf(book)

    included_files = ["Nghe_Sach_Di_Dong.html", f"{slug}.docx", f"{slug}.pdf"]

    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("Nghe_Sach_Di_Dong.html", portable_html.encode("utf-8"))
        zf.writestr(f"{slug}.docx", docx_bytes)
        zf.writestr(f"{slug}.pdf", pdf_bytes)
        for arc, src in audio_files_to_pack:
            zf.write(src, arcname=arc)
            included_files.append(arc)

    return {
        "ok": True,
        "filename": zip_filename,
        "download_url": f"/api/downloads/{zip_filename}",
        "size_bytes": zip_path.stat().st_size,
        "audio_count": len(audio_files_to_pack),
        "included_files": included_files,
    }


def build_full_backup_zip() -> tuple[str, Path]:
    """Create a timestamped backup .zip of all books' text, progress, favorites & summaries."""
    ensure_vault_dirs()
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    zip_filename = f"Sao_Luu_Kho_Sach_{stamp}.zip"
    zip_path = EXPORTS_DIR / zip_filename

    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        if BOOKS_DIR.exists():
            for p in BOOKS_DIR.rglob("*"):
                if not p.is_file():
                    continue
                rel = p.relative_to(BOOKS_DIR)
                zf.write(p, arcname=f"books/{rel.as_posix()}")
    return zip_filename, zip_path
