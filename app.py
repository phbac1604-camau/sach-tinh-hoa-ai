from __future__ import annotations

import json
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from urllib.parse import quote

import uvicorn
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from backend.ai_service import generate_one_minute_summary
from backend.book_processor import (
    get_job_status,
    resume_checkpoint_job,
    start_gdrive_job,
    start_upload_job,
)
from backend.config import (
    BASE_DIR,
    DEFAULT_PORT,
    DEFAULT_VOICE_ID,
    EXPORTS_DIR,
    STATIC_DIR,
    VAULT_DIR,
    VOICE_CATALOG,
    ascii_slug,
    sanitize_id,
)
from backend.export_service import (
    build_full_backup_zip,
    build_gift_package,
    export_favorites_docx,
    export_pdf,
    export_word,
)
from backend.network_utils import generate_qr_data_url, get_lan_ip
from backend.seed_books import seed_initial_books_if_empty
from backend.storage import (
    add_favorite,
    delete_book,
    delete_favorite,
    ensure_vault_dirs,
    get_audio_dir,
    get_book,
    get_favorites,
    get_settings,
    get_summary,
    list_books,
    list_unfinished_checkpoints,
    save_settings,
    save_summary,
    update_progress,
)
from backend.tts_service import synthesize_segment_audio, synthesize_text_audio


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_vault_dirs()
    seed_initial_books_if_empty()
    yield


app = FastAPI(title="Trợ Lý Dịch & Nghe Sách Tinh Hoa AI", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


def _find_segment(book: dict[str, Any], segment_id: str) -> tuple[dict[str, Any], dict[str, Any]] | tuple[None, None]:
    for ch in book.get("chapters", []):
        for seg in ch.get("segments", []):
            if seg.get("segment_id") == segment_id:
                return ch, seg
    return None, None


def _find_chapter(book: dict[str, Any], chapter_id: str) -> dict[str, Any] | None:
    for ch in book.get("chapters", []):
        if ch.get("chapter_id") == chapter_id:
            return ch
    return None


def _attachment_headers(utf8_filename: str, fallback_ascii: str) -> dict[str, str]:
    encoded = quote(utf8_filename, safe="")
    return {
        "Content-Disposition": f'attachment; filename="{fallback_ascii}"; filename*=UTF-8\'\'{encoded}'
    }


def _safe_keys_json(raw: str) -> dict[str, Any]:
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


class SegmentAudioRequest(BaseModel):
    segment_id: str
    voice_id: str = DEFAULT_VOICE_ID


class ProgressRequest(BaseModel):
    segment_id: str
    position_sec: float = 0.0
    duration_sec: float | None = None
    status: str | None = None


class SummaryRequest(BaseModel):
    chapter_id: str
    voice_id: str = DEFAULT_VOICE_ID
    custom_keys: dict[str, Any] | None = None


class FavoriteRequest(BaseModel):
    chapter_id: str = ""
    chapter_title: str = ""
    segment_id: str = ""
    segment_title: str = ""
    sentence_index: int = 0
    text_vi: str
    text_orig: str = ""
    note: str = ""


class GDriveRequest(BaseModel):
    drive_url: str
    title: str = ""
    segment_minutes: int = 5
    include_bilingual: bool = False
    custom_keys: dict[str, Any] | None = None


class ResumeCheckpointRequest(BaseModel):
    job_id: str
    custom_keys: dict[str, Any] | None = None


class SyncConfigRequest(BaseModel):
    sync_folder: str = ""


@app.get("/", response_class=HTMLResponse)
async def serve_index() -> HTMLResponse:
    index_path = BASE_DIR / "index.html"
    return HTMLResponse(index_path.read_text(encoding="utf-8"))


@app.get("/api/system-status")
async def api_system_status() -> dict[str, Any]:
    settings = get_settings()
    has_env_ai = bool(os.getenv("GEMINI_API_KEY") or os.getenv("OPENAI_API_KEY") or os.getenv("DEEPSEEK_API_KEY"))
    return {
        "ok": True,
        "engine_layer": "Lớp 1: Edge Neural TTS Tiếng Việt • Miễn phí & Siêu mượt",
        "vault_path": str(VAULT_DIR),
        "sync_folder": settings["sync_folder"],
        "sync_active": settings["sync_active"],
        "has_env_ai": has_env_ai,
        "voices": VOICE_CATALOG,
        "unfinished_checkpoints": list_unfinished_checkpoints(),
    }


@app.get("/api/books")
async def api_list_books() -> dict[str, Any]:
    return {"ok": True, "books": list_books()}


@app.get("/api/books/{book_id}")
async def api_get_book(book_id: str) -> dict[str, Any]:
    try:
        safe_id = sanitize_id(book_id, "book_id")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    book = get_book(safe_id)
    if not book:
        raise HTTPException(status_code=404, detail="Không tìm thấy cuốn sách này.")
    return {"ok": True, "book": book}


@app.delete("/api/books/{book_id}")
async def api_delete_book(book_id: str) -> dict[str, Any]:
    try:
        safe_id = sanitize_id(book_id, "book_id")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not delete_book(safe_id):
        raise HTTPException(status_code=404, detail="Không tìm thấy cuốn sách để xóa.")
    return {"ok": True}


@app.post("/api/books/{book_id}/segment-audio")
async def api_segment_audio(book_id: str, payload: SegmentAudioRequest) -> dict[str, Any]:
    try:
        safe_book = sanitize_id(book_id, "book_id")
        safe_seg = sanitize_id(payload.segment_id, "segment_id")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    book = get_book(safe_book)
    if not book:
        raise HTTPException(status_code=404, detail="Không tìm thấy cuốn sách.")
    _, seg = _find_segment(book, safe_seg)
    if not seg:
        raise HTTPException(status_code=404, detail="Không tìm thấy phần đọc này.")

    try:
        result = await synthesize_segment_audio(
            book_id=safe_book,
            segment_id=safe_seg,
            sentences_vi=seg.get("sentences_vi", []),
            voice_id=payload.voice_id,
        )
        return result
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/audio/{book_id}/{filename}")
async def api_get_audio(book_id: str, filename: str) -> FileResponse:
    try:
        safe_book = sanitize_id(book_id, "book_id")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    clean_name = Path(filename).name
    if not clean_name.endswith(".mp3") or clean_name != filename:
        raise HTTPException(status_code=400, detail="Tên tệp âm thanh không hợp lệ.")
    file_path = get_audio_dir(safe_book) / clean_name
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Chưa có tệp âm thanh này.")
    return FileResponse(str(file_path), media_type="audio/mpeg", filename=clean_name)


@app.post("/api/books/{book_id}/progress")
async def api_update_progress(book_id: str, payload: ProgressRequest) -> dict[str, Any]:
    try:
        safe_book = sanitize_id(book_id, "book_id")
        safe_seg = sanitize_id(payload.segment_id, "segment_id")
        progress, synced = update_progress(
            safe_book,
            safe_seg,
            position_sec=payload.position_sec,
            status=payload.status,
            duration_sec=payload.duration_sec,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    seg_map = progress.get("segments", {})
    completed = sum(1 for v in seg_map.values() if isinstance(v, dict) and v.get("status") == "done")
    return {
        "ok": True,
        "progress": progress,
        "completed_segments": completed,
        "synced_mirror": synced,
    }


@app.post("/api/books/{book_id}/summary-1min")
async def api_summary_1min(book_id: str, payload: SummaryRequest) -> dict[str, Any]:
    try:
        safe_book = sanitize_id(book_id, "book_id")
        safe_ch = sanitize_id(payload.chapter_id, "chapter_id")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    book = get_book(safe_book)
    if not book:
        raise HTTPException(status_code=404, detail="Không tìm thấy cuốn sách.")
    chapter = _find_chapter(book, safe_ch)
    if not chapter:
        raise HTTPException(status_code=404, detail="Không tìm thấy chương này.")

    cached_summary = get_summary(safe_book, safe_ch)
    if cached_summary and cached_summary.get("text"):
        summary_text = cached_summary["text"]
        engine_used = cached_summary.get("engine", "Bộ nhớ đệm")
    else:
        all_sents: list[str] = []
        for seg in chapter.get("segments", []):
            all_sents.extend(seg.get("sentences_vi", []))
        summary_text, engine_used = generate_one_minute_summary(
            book.get("title", "Sách Tinh Hoa"),
            chapter.get("title", "Chương"),
            all_sents,
            custom_keys=payload.custom_keys,
        )
        save_summary(safe_book, safe_ch, {"text": summary_text, "engine": engine_used})

    audio_url = ""
    voice_engine = ""
    try:
        audio_info = await synthesize_text_audio(
            book_id=safe_book,
            cache_key=f"summary_{safe_ch}",
            text=summary_text,
            voice_id=payload.voice_id,
        )
        audio_url = audio_info["audio_url"]
        voice_engine = audio_info["voice_engine"]
    except Exception:
        audio_url = ""

    return {
        "ok": True,
        "chapter_id": safe_ch,
        "chapter_title": chapter.get("title", ""),
        "summary_text": summary_text,
        "engine": engine_used,
        "audio_url": audio_url,
        "voice_engine": voice_engine,
    }


@app.post("/api/books/{book_id}/favorites")
async def api_add_favorite(book_id: str, payload: FavoriteRequest) -> dict[str, Any]:
    try:
        safe_book = sanitize_id(book_id, "book_id")
        if not payload.text_vi.strip():
            raise HTTPException(status_code=400, detail="Nội dung câu tâm đắc không được để trống.")
        favs = add_favorite(safe_book, payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"ok": True, "favorites": favs, "count": len(favs)}


@app.delete("/api/books/{book_id}/favorites/{fav_id}")
async def api_delete_favorite(book_id: str, fav_id: str) -> dict[str, Any]:
    try:
        safe_book = sanitize_id(book_id, "book_id")
        safe_fav = sanitize_id(fav_id, "fav_id")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    favs = delete_favorite(safe_book, safe_fav)
    return {"ok": True, "favorites": favs, "count": len(favs)}


@app.get("/api/books/{book_id}/download-doc/{kind}")
async def api_download_doc(book_id: str, kind: str) -> Response:
    try:
        safe_book = sanitize_id(book_id, "book_id")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    book = get_book(safe_book)
    if not book:
        raise HTTPException(status_code=404, detail="Không tìm thấy cuốn sách.")

    slug = ascii_slug(book.get("title", "sach_tinh_hoa"))
    title = book.get("title", "Sach Tinh Hoa")

    if kind == "word":
        data = export_word(book, bilingual=False)
        headers = _attachment_headers(f"{title}.docx", f"{slug}.docx")
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers=headers,
        )
    if kind == "bilingual":
        data = export_word(book, bilingual=True)
        headers = _attachment_headers(f"{title} (Song ngu).docx", f"{slug}_song_ngu.docx")
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers=headers,
        )
    if kind == "favorites_docx":
        favs = get_favorites(safe_book)
        data = export_favorites_docx(book, favs)
        headers = _attachment_headers(f"So Tay Tam Dac - {title}.docx", f"so_tay_{slug}.docx")
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers=headers,
        )
    if kind == "pdf":
        data = export_pdf(book)
        headers = _attachment_headers(f"{title}.pdf", f"{slug}.pdf")
        return Response(content=data, media_type="application/pdf", headers=headers)

    raise HTTPException(status_code=400, detail=f"Loại tệp không hỗ trợ: {kind}")


@app.post("/api/books/{book_id}/gift-package")
async def api_gift_package(book_id: str) -> dict[str, Any]:
    try:
        safe_book = sanitize_id(book_id, "book_id")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    book = get_book(safe_book)
    if not book:
        raise HTTPException(status_code=404, detail="Không tìm thấy cuốn sách.")
    try:
        return build_gift_package(book)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Lỗi đóng gói sách tặng bạn bè: {exc}") from exc


@app.get("/api/downloads/{filename}")
async def api_download_export(filename: str) -> FileResponse:
    clean_name = Path(filename).name
    if clean_name != filename or not clean_name.endswith(".zip"):
        raise HTTPException(status_code=400, detail="Tên tệp tải xuống không hợp lệ.")
    path = EXPORTS_DIR / clean_name
    if not path.exists():
        raise HTTPException(status_code=404, detail="Tệp không còn tồn tại.")
    return FileResponse(str(path), media_type="application/zip", filename=clean_name)


@app.post("/api/books/upload")
async def api_upload_book(
    files: list[UploadFile] = File(...),
    title: str = Form(""),
    segment_minutes: int = Form(5),
    include_bilingual: str = Form("false"),
    custom_keys: str = Form(""),
) -> dict[str, Any]:
    if not files:
        raise HTTPException(status_code=400, detail="Vui lòng chọn ít nhất một tệp sách hoặc ảnh trang sách.")
    payload: list[tuple[str, bytes]] = []
    for f in files:
        content = await f.read()
        if content:
            payload.append((f.filename or "upload.txt", content))
    if not payload:
        raise HTTPException(status_code=400, detail="Tệp tải lên đang trống.")
    inc_bi = include_bilingual.lower() in ("true", "1", "yes", "on")
    keys = _safe_keys_json(custom_keys)
    job_id = start_upload_job(
        files_payload=payload,
        custom_title=title,
        segment_minutes=segment_minutes,
        include_bilingual=inc_bi,
        custom_keys=keys,
    )
    return {"ok": True, "job_id": job_id}


@app.post("/api/books/from-gdrive")
async def api_gdrive_book(payload: GDriveRequest) -> dict[str, Any]:
    if not payload.drive_url.strip():
        raise HTTPException(status_code=400, detail="Vui lòng dán liên kết Google Drive.")
    job_id = start_gdrive_job(
        drive_url=payload.drive_url.strip(),
        custom_title=payload.title,
        segment_minutes=payload.segment_minutes,
        include_bilingual=payload.include_bilingual,
        custom_keys=payload.custom_keys,
    )
    return {"ok": True, "job_id": job_id}


@app.post("/api/books/resume-checkpoint")
async def api_resume_checkpoint(payload: ResumeCheckpointRequest) -> dict[str, Any]:
    try:
        job_id = resume_checkpoint_job(payload.job_id, custom_keys=payload.custom_keys)
        return {"ok": True, "job_id": job_id}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/jobs/{job_id}")
async def api_job_status(job_id: str) -> dict[str, Any]:
    status = get_job_status(job_id)
    if not status:
        raise HTTPException(status_code=404, detail="Không tìm thấy tiến trình này.")
    return {"ok": True, "job": status}


@app.get("/api/mobile-qr")
async def api_mobile_qr(book_id: str = Query("")) -> dict[str, Any]:
    ip = get_lan_ip()
    base_url = f"http://{ip}:{DEFAULT_PORT}/"
    target_url = f"{base_url}?book={quote(book_id)}" if book_id else base_url
    qr_data_url = generate_qr_data_url(target_url)
    return {
        "ok": True,
        "ip": ip,
        "port": DEFAULT_PORT,
        "url": target_url,
        "qr_data_url": qr_data_url,
    }


@app.post("/api/open-vault-folder")
async def api_open_vault_folder() -> JSONResponse:
    ensure_vault_dirs()
    try:
        if os.name == "nt":
            os.startfile(str(VAULT_DIR))  # type: ignore[attr-defined]
        return JSONResponse({"ok": True, "path": str(VAULT_DIR)})
    except Exception as exc:
        return JSONResponse({"ok": False, "path": str(VAULT_DIR), "message": str(exc)})


@app.post("/api/sync/config")
async def api_sync_config(payload: SyncConfigRequest) -> dict[str, Any]:
    folder = payload.sync_folder.strip()
    if folder and not Path(folder).is_dir():
        raise HTTPException(status_code=400, detail="Thư mục đồng bộ không tồn tại trên máy tính. Vui lòng kiểm tra lại đường dẫn.")
    updated = save_settings({"sync_folder": folder})
    return {"ok": True, "settings": updated}


@app.get("/api/backup-all")
async def api_backup_all() -> FileResponse:
    filename, path = build_full_backup_zip()
    return FileResponse(str(path), media_type="application/zip", filename=filename)


if __name__ == "__main__":
    uvicorn.run("app:app", host="0.0.0.0", port=DEFAULT_PORT, reload=False)
