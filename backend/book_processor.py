from __future__ import annotations

import io
import mimetypes
import re
import threading
import uuid
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import fitz  # PyMuPDF
import requests
from bs4 import BeautifulSoup
from docx import Document

from backend.ai_service import ocr_image_bytes, translate_sentences
from backend.storage import (
    delete_checkpoint,
    get_checkpoint,
    save_book,
    save_checkpoint,
)

JOBS: dict[str, dict[str, Any]] = {}
_JOBS_LOCK = threading.Lock()


def _now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def get_job_status(job_id: str) -> dict[str, Any] | None:
    with _JOBS_LOCK:
        if job_id in JOBS:
            return dict(JOBS[job_id])
    cp = get_checkpoint(job_id)
    if cp:
        return {
            "job_id": job_id,
            "status": cp.get("status", "interrupted"),
            "progress_pct": int((cp.get("done_units", 0) / max(1, cp.get("total_units", 1))) * 100),
            "message": cp.get("message", "Sẵn sàng tiếp tục"),
            "book_id": cp.get("book_id", ""),
            "title": cp.get("title", ""),
        }
    return None


def _update_job(job_id: str, **updates: Any) -> None:
    with _JOBS_LOCK:
        entry = JOBS.setdefault(
            job_id,
            {
                "job_id": job_id,
                "status": "running",
                "progress_pct": 5,
                "message": "Đang khởi tạo...",
                "book_id": "",
                "title": "",
                "error": "",
                "updated_at": _now_iso(),
            },
        )
        entry.update(updates)
        entry["updated_at"] = _now_iso()


_ABBREV_RE = re.compile(r"\b(Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|Tp|TP|ThS|TS|PGS|GS|Tr)\.$", re.I)


def split_into_sentences(text: str) -> list[str]:
    """Split Vietnamese/English prose into clean readable sentences."""
    if not text:
        return []
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    paragraphs = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n{1,}", text)]
    sentences: list[str] = []
    for para in paragraphs:
        if not para or len(para) < 2:
            continue
        # Skip pure page numbers
        if re.fullmatch(r"[\d\-\s/]+", para):
            continue
        parts = re.split(r"(?<=[.!?…])\s+(?=[A-ZÀ-Ỹ\"'“‘(\d])", para)
        buffer = ""
        for part in parts:
            part = part.strip()
            if not part:
                continue
            if buffer:
                buffer = f"{buffer} {part}"
            else:
                buffer = part
            if _ABBREV_RE.search(buffer):
                continue
            if len(buffer) >= 24 or part.endswith((".", "!", "?", "…")):
                sentences.append(buffer)
                buffer = ""
        if buffer:
            if sentences and len(buffer) < 18:
                sentences[-1] = f"{sentences[-1]} {buffer}"
            else:
                sentences.append(buffer)
    return [s.strip() for s in sentences if len(s.strip()) >= 2]


def _group_sentences_into_segments(
    chapter_id: str,
    chapter_title: str,
    sentences_orig: list[str],
    sentences_vi: list[str],
    segment_minutes: int = 5,
) -> list[dict[str, Any]]:
    words_per_seg = max(250, int(segment_minutes) * 145)
    segments: list[dict[str, Any]] = []
    buf_orig: list[str] = []
    buf_vi: list[str] = []
    word_count = 0
    seg_idx = 1

    def flush() -> None:
        nonlocal seg_idx, buf_orig, buf_vi, word_count
        if not buf_vi:
            return
        est_min = max(1, round(word_count / 145.0))
        seg_id = f"{chapter_id}_seg_{seg_idx:02d}"
        short_label = f"Phần {seg_idx}"
        seg_title = f"{chapter_title} — {short_label}" if len(chapter_title) <= 55 else f"{chapter_title[:52]}... — {short_label}"
        segments.append(
            {
                "segment_id": seg_id,
                "short_label": short_label,
                "title": seg_title,
                "est_minutes": est_min,
                "sentences_orig": buf_orig if any(buf_orig) else [],
                "sentences_vi": buf_vi,
            }
        )
        seg_idx += 1
        buf_orig = []
        buf_vi = []
        word_count = 0

    for idx, s_vi in enumerate(sentences_vi):
        s_orig = sentences_orig[idx] if idx < len(sentences_orig) else ""
        buf_vi.append(s_vi)
        buf_orig.append(s_orig)
        word_count += len(s_vi.split())
        if word_count >= words_per_seg:
            flush()
    flush()
    return segments


_CHAPTER_HEADING_RE = re.compile(
    r"^(chương|chuong|phần|phan|lời nói đầu|lời mở đầu|chapter|part|prologue|epilogue)\b[^\n]{0,80}$",
    re.I,
)


def _split_raw_text_into_chapters(text: str, default_title: str) -> list[tuple[str, str]]:
    lines = [ln.strip() for ln in text.replace("\r\n", "\n").split("\n")]
    chapters: list[tuple[str, list[str]]] = []
    current_title = "Nội dung chính"
    current_lines: list[str] = []

    for ln in lines:
        if not ln:
            if current_lines and current_lines[-1] != "":
                current_lines.append("")
            continue
        if len(ln) <= 85 and _CHAPTER_HEADING_RE.match(ln):
            body = "\n".join(current_lines).strip()
            if body:
                chapters.append((current_title, current_lines))
            current_title = ln
            current_lines = []
        else:
            current_lines.append(ln)

    body = "\n".join(current_lines).strip()
    if body:
        chapters.append((current_title, current_lines))

    if not chapters:
        return [(default_title or "Nội dung chính", text.strip())]
    return [(t, "\n".join(lns).strip()) for t, lns in chapters if "\n".join(lns).strip()]


def extract_chapters_from_txt(data: bytes, fallback_title: str) -> list[tuple[str, str]]:
    text = ""
    for enc in ("utf-8-sig", "utf-8", "utf-16", "cp1258", "latin-1"):
        try:
            text = data.decode(enc)
            break
        except Exception:
            continue
    return _split_raw_text_into_chapters(text, fallback_title)


def extract_chapters_from_pdf(data: bytes, fallback_title: str) -> list[tuple[str, str]]:
    doc = fitz.open(stream=data, filetype="pdf")
    pages_text: list[str] = []
    for page in doc:
        txt = page.get_text("text") or ""
        # Remove isolated numeric page lines
        cleaned_lines = [ln for ln in txt.splitlines() if not re.fullmatch(r"\s*\d{1,4}\s*", ln)]
        pages_text.append("\n".join(cleaned_lines).strip())
    doc.close()
    full_text = "\n\n".join(p for p in pages_text if p)
    if not full_text.strip():
        raise ValueError(
            "Tệp PDF này không chứa lớp chữ (có thể là PDF scan dạng ảnh). "
            "Bạn hãy chụp/xuất ảnh trang sách rồi tải lên cùng Gemini API Key để quét chữ OCR."
        )
    return _split_raw_text_into_chapters(full_text, fallback_title)


def extract_chapters_from_docx(data: bytes, fallback_title: str) -> list[tuple[str, str]]:
    doc = Document(io.BytesIO(data))
    chapters: list[tuple[str, list[str]]] = []
    current_title = "Lời mở đầu"
    current_lines: list[str] = []
    saw_heading = False

    for para in doc.paragraphs:
        txt = (para.text or "").strip()
        if not txt:
            continue
        style_name = (para.style.name or "").lower() if para.style else ""
        if "heading 1" in style_name or "heading 2" in style_name or (len(txt) <= 85 and _CHAPTER_HEADING_RE.match(txt)):
            saw_heading = True
            if current_lines:
                chapters.append((current_title, current_lines))
            current_title = txt
            current_lines = []
        else:
            current_lines.append(txt)

    if current_lines:
        chapters.append((current_title, current_lines))
    if not saw_heading and chapters:
        full_text = "\n".join(chapters[0][1])
        return _split_raw_text_into_chapters(full_text, fallback_title)
    return [(t, "\n".join(lns)) for t, lns in chapters if lns]


def extract_chapters_from_epub(data: bytes, fallback_title: str) -> list[tuple[str, str]]:
    chapters: list[tuple[str, str]] = []
    with zipfile.ZipFile(io.BytesIO(data), "r") as zf:
        container_xml = zf.read("META-INF/container.xml")
        c_root = ET.fromstring(container_xml)
        ns = {"c": "urn:oasis:names:tc:opendocument:xmlns:container"}
        rf = c_root.find(".//c:rootfile", ns)
        if rf is None:
            raise ValueError("Tệp EPUB không hợp lệ (thiếu rootfile).")
        opf_path = rf.attrib["full-path"]
        opf_dir = Path(opf_path).parent
        opf_root = ET.fromstring(zf.read(opf_path))

        manifest: dict[str, str] = {}
        spine_ids: list[str] = []
        for elem in opf_root.iter():
            tag = elem.tag.split("}")[-1]
            if tag == "item" and "id" in elem.attrib and "href" in elem.attrib:
                manifest[elem.attrib["id"]] = elem.attrib["href"]
            elif tag == "itemref" and "idref" in elem.attrib:
                spine_ids.append(elem.attrib["idref"])

        for idx, idref in enumerate(spine_ids, start=1):
            href = manifest.get(idref)
            if not href:
                continue
            full_member = (opf_dir / href).as_posix() if str(opf_dir) != "." else href
            if full_member not in zf.namelist():
                continue
            html_bytes = zf.read(full_member)
            soup = BeautifulSoup(html_bytes, "html.parser")
            heading = soup.find(["h1", "h2", "h3"])
            title = heading.get_text(" ", strip=True) if heading else f"Phần {idx}"
            paragraphs = [p.get_text(" ", strip=True) for p in soup.find_all(["p", "li"]) if p.get_text(strip=True)]
            if not paragraphs:
                body_text = soup.get_text("\n", strip=True)
                paragraphs = [ln.strip() for ln in body_text.splitlines() if len(ln.strip()) > 3]
            text = "\n".join(paragraphs).strip()
            if len(text) >= 40:
                chapters.append((title[:90], text))

    if not chapters:
        raise ValueError("Không trích xuất được văn bản từ tệp EPUB này.")
    return chapters


def _download_gdrive_file(url: str) -> tuple[bytes, str]:
    match = re.search(r"/d/([a-zA-Z0-9_-]{10,})", url) or re.search(r"[?&]id=([a-zA-Z0-9_-]{10,})", url)
    if not match:
        raise ValueError("Liên kết Google Drive không hợp lệ. Vui lòng dán liên kết có dạng drive.google.com/file/d/...")
    file_id = match.group(1)
    session = requests.Session()
    dl_url = f"https://drive.google.com/uc?export=download&id={file_id}"
    resp = session.get(dl_url, timeout=60)
    resp.raise_for_status()

    # Check confirm token for large files
    if "text/html" in (resp.headers.get("Content-Type") or ""):
        confirm_match = re.search(r"confirm=([0-9A-Za-z_]+)", resp.text)
        if confirm_match:
            resp = session.get(f"{dl_url}&confirm={confirm_match.group(1)}", timeout=120)
            resp.raise_for_status()
        else:
            raise ValueError("Không tải được tệp từ Google Drive. Hãy chắc chắn tệp đã bật quyền 'Bất kỳ ai có đường liên kết đều xem được'.")

    filename = f"gdrive_{file_id}.pdf"
    cd = resp.headers.get("Content-Disposition") or ""
    fn_match = re.search(r'filename="?([^";]+)"?', cd)
    if fn_match:
        filename = fn_match.group(1)
    elif resp.content[:4] == b"%PDF":
        filename = f"gdrive_{file_id}.pdf"
    elif resp.content[:2] == b"PK":
        filename = f"gdrive_{file_id}.docx"
    else:
        filename = f"gdrive_{file_id}.txt"
    return resp.content, filename


def _build_and_save_book(
    job_id: str,
    book_id: str,
    title: str,
    raw_chapters: list[tuple[str, str]],
    segment_minutes: int,
    include_bilingual: bool,
    custom_keys: dict[str, Any] | None,
    start_index: int = 0,
    built_chapters: list[dict[str, Any]] | None = None,
    has_bilingual_flag: bool = False,
) -> dict[str, Any]:
    total = max(1, len(raw_chapters))
    chapters_out = list(built_chapters or [])
    has_bilingual = has_bilingual_flag

    for idx in range(start_index, len(raw_chapters)):
        ch_title, ch_text = raw_chapters[idx]
        ch_id = f"ch_{idx + 1:02d}"
        pct = 15 + int(((idx) / total) * 80)
        _update_job(
            job_id,
            status="running",
            progress_pct=pct,
            message=f"Đang xử lý ({idx + 1}/{total}): {ch_title[:45]}...",
        )

        sents = split_into_sentences(ch_text)
        if not sents:
            continue

        if include_bilingual:
            sents_vi, did_translate = translate_sentences(sents, custom_keys)
            sents_orig = sents if did_translate else []
            if did_translate:
                has_bilingual = True
        else:
            sents_vi = sents
            sents_orig = []

        segs = _group_sentences_into_segments(ch_id, ch_title, sents_orig, sents_vi, segment_minutes=segment_minutes)
        if segs:
            chapters_out.append({"chapter_id": ch_id, "title": ch_title, "segments": segs})

        # Save resumable checkpoint after each chapter
        save_checkpoint(
            job_id,
            {
                "job_id": job_id,
                "book_id": book_id,
                "title": title,
                "status": "running",
                "done_units": idx + 1,
                "total_units": total,
                "segment_minutes": segment_minutes,
                "include_bilingual": include_bilingual,
                "has_bilingual": has_bilingual,
                "raw_chapters": raw_chapters,
                "built_chapters": chapters_out,
                "message": f"Đã lưu tạm {idx + 1}/{total} chương.",
                "updated_at": _now_iso(),
            },
        )

    if not chapters_out:
        raise ValueError("Không tìm thấy nội dung câu văn hợp lệ nào trong tệp đã tải lên.")

    book_data = {
        "book_id": book_id,
        "title": title,
        "author": "",
        "has_bilingual": has_bilingual,
        "created_at": _now_iso(),
        "chapters": chapters_out,
    }
    save_book(book_data)
    delete_checkpoint(job_id)
    return book_data


def start_upload_job(
    files_payload: list[tuple[str, bytes]],
    custom_title: str = "",
    segment_minutes: int = 5,
    include_bilingual: bool = False,
    custom_keys: dict[str, Any] | None = None,
) -> str:
    job_id = f"job_{uuid.uuid4().hex[:10]}"
    book_id = f"book_{uuid.uuid4().hex[:10]}"
    first_name = Path(files_payload[0][0]).stem if files_payload else "Sach_Moi"
    title = (custom_title or "").strip() or first_name.replace("_", " ").strip()

    _update_job(job_id, status="running", progress_pct=5, message="Đang đọc tệp sách...", title=title, book_id=book_id)

    def worker() -> None:
        try:
            image_exts = {".jpg", ".jpeg", ".png", ".webp"}
            all_images = all(Path(fn).suffix.lower() in image_exts for fn, _ in files_payload)

            if all_images:
                sorted_imgs = sorted(files_payload, key=lambda pair: pair[0].lower())
                raw_chapters: list[tuple[str, str]] = []
                collected_pages: list[str] = []
                for i, (fn, content) in enumerate(sorted_imgs, start=1):
                    _update_job(
                        job_id,
                        progress_pct=10 + int((i / max(1, len(sorted_imgs))) * 40),
                        message=f"Đang quét chữ OCR ảnh trang {i}/{len(sorted_imgs)} ({fn})...",
                    )
                    mime, _ = mimetypes.guess_type(fn)
                    text = ocr_image_bytes(content, mime or "image/jpeg", custom_keys)
                    if text:
                        collected_pages.append(text)
                if not collected_pages:
                    raise ValueError("Không quét được chữ nào từ các ảnh đã chọn.")
                raw_chapters = _split_raw_text_into_chapters("\n\n".join(collected_pages), title)
            else:
                fn, content = files_payload[0]
                ext = Path(fn).suffix.lower()
                if ext == ".pdf":
                    raw_chapters = extract_chapters_from_pdf(content, title)
                elif ext == ".docx":
                    raw_chapters = extract_chapters_from_docx(content, title)
                elif ext == ".epub":
                    raw_chapters = extract_chapters_from_epub(content, title)
                elif ext in (".txt", ".md"):
                    raw_chapters = extract_chapters_from_txt(content, title)
                elif ext == ".doc":
                    raise ValueError("Định dạng .doc cũ chưa được hỗ trợ trực tiếp. Vui lòng lưu lại thành .docx hoặc .pdf.")
                else:
                    raise ValueError(f"Định dạng tệp {ext} chưa được hỗ trợ. Hỗ trợ: .pdf, .docx, .epub, .txt, .jpg, .png, .webp.")

            book_data = _build_and_save_book(
                job_id=job_id,
                book_id=book_id,
                title=title,
                raw_chapters=raw_chapters,
                segment_minutes=segment_minutes,
                include_bilingual=include_bilingual,
                custom_keys=custom_keys,
            )
            _update_job(
                job_id,
                status="completed",
                progress_pct=100,
                message=f"Hoàn tất! Đã thêm “{book_data['title']}” vào Kho Sách.",
                book_id=book_data["book_id"],
                title=book_data["title"],
            )
        except Exception as exc:
            _update_job(job_id, status="failed", progress_pct=0, message=str(exc), error=str(exc))

    threading.Thread(target=worker, daemon=True).start()
    return job_id


def start_gdrive_job(
    drive_url: str,
    custom_title: str = "",
    segment_minutes: int = 5,
    include_bilingual: bool = False,
    custom_keys: dict[str, Any] | None = None,
) -> str:
    job_id = f"job_{uuid.uuid4().hex[:10]}"
    _update_job(job_id, status="running", progress_pct=5, message="Đang tải tệp từ Google Drive...")

    def worker() -> None:
        try:
            content, filename = _download_gdrive_file(drive_url)
            title = (custom_title or "").strip() or Path(filename).stem.replace("_", " ").strip()
            ext = Path(filename).suffix.lower()
            if ext == ".pdf":
                raw_chapters = extract_chapters_from_pdf(content, title)
            elif ext == ".docx":
                raw_chapters = extract_chapters_from_docx(content, title)
            elif ext == ".epub":
                raw_chapters = extract_chapters_from_epub(content, title)
            else:
                raw_chapters = extract_chapters_from_txt(content, title)

            book_id = f"book_{uuid.uuid4().hex[:10]}"
            book_data = _build_and_save_book(
                job_id=job_id,
                book_id=book_id,
                title=title,
                raw_chapters=raw_chapters,
                segment_minutes=segment_minutes,
                include_bilingual=include_bilingual,
                custom_keys=custom_keys,
            )
            _update_job(
                job_id,
                status="completed",
                progress_pct=100,
                message=f"Hoàn tất tải từ Drive! Đã thêm “{book_data['title']}”.",
                book_id=book_data["book_id"],
                title=book_data["title"],
            )
        except Exception as exc:
            _update_job(job_id, status="failed", progress_pct=0, message=str(exc), error=str(exc))

    threading.Thread(target=worker, daemon=True).start()
    return job_id


def resume_checkpoint_job(job_id: str, custom_keys: dict[str, Any] | None = None) -> str:
    cp = get_checkpoint(job_id)
    if not cp:
        raise FileNotFoundError("Không tìm thấy điểm lưu tạm (checkpoint) để làm tiếp.")
    _update_job(job_id, status="running", progress_pct=20, message=f"Đang làm tiếp “{cp.get('title', '')}”...", title=cp.get("title", ""))

    def worker() -> None:
        try:
            book_data = _build_and_save_book(
                job_id=job_id,
                book_id=cp["book_id"],
                title=cp["title"],
                raw_chapters=[tuple(x) for x in cp["raw_chapters"]],
                segment_minutes=int(cp.get("segment_minutes", 5)),
                include_bilingual=bool(cp.get("include_bilingual", False)),
                custom_keys=custom_keys,
                start_index=int(cp.get("done_units", 0)),
                built_chapters=cp.get("built_chapters", []),
                has_bilingual_flag=bool(cp.get("has_bilingual", False)),
            )
            _update_job(
                job_id,
                status="completed",
                progress_pct=100,
                message=f"Đã hoàn tất cuốn “{book_data['title']}”!",
                book_id=book_data["book_id"],
                title=book_data["title"],
            )
        except Exception as exc:
            _update_job(job_id, status="failed", progress_pct=0, message=str(exc), error=str(exc))

    threading.Thread(target=worker, daemon=True).start()
    return job_id
