from __future__ import annotations

import json
import shutil
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.config import (
    BOOKS_DIR,
    CHECKPOINTS_DIR,
    EXPORTS_DIR,
    SETTINGS_FILE,
    VAULT_DIR,
    sanitize_id,
)

_LOCK = threading.RLock()


def _now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def ensure_vault_dirs() -> None:
    """Create vault directory structure if missing."""
    for d in (VAULT_DIR, BOOKS_DIR, CHECKPOINTS_DIR, EXPORTS_DIR):
        d.mkdir(parents=True, exist_ok=True)
    if not SETTINGS_FILE.exists():
        _write_json(SETTINGS_FILE, {"sync_folder": "", "updated_at": _now_iso()})


def _read_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def _write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


def get_book_dir(book_id: str) -> Path:
    safe = sanitize_id(book_id, "book_id")
    return BOOKS_DIR / safe


def get_audio_dir(book_id: str) -> Path:
    audio_dir = get_book_dir(book_id) / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)
    return audio_dir


def get_settings() -> dict[str, Any]:
    ensure_vault_dirs()
    with _LOCK:
        data = _read_json(SETTINGS_FILE, {"sync_folder": ""})
        sync_folder = str(data.get("sync_folder") or "").strip()
        sync_active = bool(sync_folder and Path(sync_folder).is_dir())
        return {
            "sync_folder": sync_folder,
            "sync_active": sync_active,
            "updated_at": data.get("updated_at", ""),
        }


def save_settings(updates: dict[str, Any]) -> dict[str, Any]:
    ensure_vault_dirs()
    with _LOCK:
        current = _read_json(SETTINGS_FILE, {"sync_folder": ""})
        if "sync_folder" in updates:
            current["sync_folder"] = str(updates["sync_folder"] or "").strip()
        current["updated_at"] = _now_iso()
        _write_json(SETTINGS_FILE, current)
    return get_settings()


def _mirror_file_to_sync(book_id: str, filename: str, src_path: Path) -> bool:
    settings = get_settings()
    if not settings["sync_active"] or not src_path.exists():
        return False
    try:
        dest_dir = Path(settings["sync_folder"]) / "books" / sanitize_id(book_id, "book_id")
        dest_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src_path, dest_dir / filename)
        return True
    except Exception:
        return False


def _mirror_book_metadata(book_id: str) -> bool:
    book_dir = get_book_dir(book_id)
    mirrored = False
    for fname in ("book.json", "progress.json", "favorites.json", "summaries.json"):
        p = book_dir / fname
        if p.exists():
            if _mirror_file_to_sync(book_id, fname, p):
                mirrored = True
    return mirrored


def count_book_segments(book: dict[str, Any]) -> int:
    return sum(len(ch.get("segments", [])) for ch in book.get("chapters", []))


def save_book(book_data: dict[str, Any]) -> dict[str, Any]:
    ensure_vault_dirs()
    book_id = sanitize_id(book_data["book_id"], "book_id")
    book_dir = get_book_dir(book_id)
    book_dir.mkdir(parents=True, exist_ok=True)
    (book_dir / "audio").mkdir(exist_ok=True)
    if not book_data.get("created_at"):
        book_data["created_at"] = _now_iso()
    with _LOCK:
        _write_json(book_dir / "book.json", book_data)
        if not (book_dir / "progress.json").exists():
            _write_json(
                book_dir / "progress.json",
                {"segments": {}, "last_segment_id": "", "last_position_sec": 0.0, "updated_at": _now_iso()},
            )
        if not (book_dir / "favorites.json").exists():
            _write_json(book_dir / "favorites.json", [])
        if not (book_dir / "summaries.json").exists():
            _write_json(book_dir / "summaries.json", {})
    _mirror_book_metadata(book_id)
    return book_data


def get_book(book_id: str) -> dict[str, Any] | None:
    book_dir = get_book_dir(book_id)
    book_path = book_dir / "book.json"
    if not book_path.exists():
        return None
    with _LOCK:
        book = _read_json(book_path, None)
        if not book:
            return None
        progress = _read_json(
            book_dir / "progress.json",
            {"segments": {}, "last_segment_id": "", "last_position_sec": 0.0},
        )
        favorites = _read_json(book_dir / "favorites.json", [])
        summaries = _read_json(book_dir / "summaries.json", {})
    book["progress"] = progress
    book["favorites"] = favorites
    book["summaries"] = summaries
    return book


def list_books() -> list[dict[str, Any]]:
    ensure_vault_dirs()
    results: list[dict[str, Any]] = []
    with _LOCK:
        for child in sorted(BOOKS_DIR.iterdir()):
            if not child.is_dir():
                continue
            book_path = child / "book.json"
            if not book_path.exists():
                continue
            book = _read_json(book_path, None)
            if not book:
                continue
            progress = _read_json(child / "progress.json", {"segments": {}})
            favorites = _read_json(child / "favorites.json", [])
            seg_map = progress.get("segments", {})
            completed = sum(1 for v in seg_map.values() if isinstance(v, dict) and v.get("status") == "done")
            total_segments = count_book_segments(book)
            results.append(
                {
                    "book_id": book["book_id"],
                    "title": book.get("title", "Sách chưa đặt tên"),
                    "author": book.get("author", ""),
                    "chapters_count": len(book.get("chapters", [])),
                    "total_segments": total_segments,
                    "completed_segments": completed,
                    "favorites_count": len(favorites) if isinstance(favorites, list) else 0,
                    "last_segment_id": progress.get("last_segment_id", ""),
                    "last_position_sec": float(progress.get("last_position_sec", 0.0) or 0.0),
                    "has_bilingual": bool(book.get("has_bilingual", False)),
                    "created_at": book.get("created_at", ""),
                }
            )
    results.sort(key=lambda b: b.get("created_at", ""), reverse=True)
    return results


def delete_book(book_id: str) -> bool:
    book_dir = get_book_dir(book_id)
    if not book_dir.exists():
        return False
    with _LOCK:
        shutil.rmtree(book_dir, ignore_errors=True)
    return True


def get_progress(book_id: str) -> dict[str, Any]:
    book_dir = get_book_dir(book_id)
    with _LOCK:
        return _read_json(
            book_dir / "progress.json",
            {"segments": {}, "last_segment_id": "", "last_position_sec": 0.0, "updated_at": ""},
        )


def update_progress(
    book_id: str,
    segment_id: str,
    position_sec: float,
    status: str | None = None,
    duration_sec: float | None = None,
) -> tuple[dict[str, Any], bool]:
    book_dir = get_book_dir(book_id)
    if not (book_dir / "book.json").exists():
        raise FileNotFoundError(f"Không tìm thấy sách {book_id}")
    with _LOCK:
        progress = _read_json(
            book_dir / "progress.json",
            {"segments": {}, "last_segment_id": "", "last_position_sec": 0.0, "updated_at": ""},
        )
        segments = progress.setdefault("segments", {})
        prev = segments.get(segment_id, {})
        prev_status = prev.get("status", "unheard")
        pos = max(0.0, round(float(position_sec or 0.0), 2))

        if status == "done":
            new_status = "done"
        elif status == "in_progress":
            new_status = "done" if prev_status == "done" and pos < 1.0 else "in_progress"
        elif status == "unheard":
            new_status = "unheard"
        else:
            new_status = prev_status if prev_status == "done" else ("in_progress" if pos > 0 else "unheard")

        segments[segment_id] = {
            "status": new_status,
            "position_sec": pos,
            "duration_sec": round(float(duration_sec), 2) if duration_sec else prev.get("duration_sec", 0.0),
            "updated_at": _now_iso(),
        }
        progress["last_segment_id"] = segment_id
        progress["last_position_sec"] = pos
        progress["updated_at"] = _now_iso()
        _write_json(book_dir / "progress.json", progress)

    synced = _mirror_file_to_sync(book_id, "progress.json", book_dir / "progress.json")
    return progress, synced


def get_favorites(book_id: str) -> list[dict[str, Any]]:
    book_dir = get_book_dir(book_id)
    with _LOCK:
        data = _read_json(book_dir / "favorites.json", [])
        return data if isinstance(data, list) else []


def add_favorite(book_id: str, item: dict[str, Any]) -> list[dict[str, Any]]:
    book_dir = get_book_dir(book_id)
    if not (book_dir / "book.json").exists():
        raise FileNotFoundError(f"Không tìm thấy sách {book_id}")
    with _LOCK:
        favs = _read_json(book_dir / "favorites.json", [])
        if not isinstance(favs, list):
            favs = []
        text_vi = str(item.get("text_vi", "")).strip()
        # Avoid exact duplicate quotes in same book
        for existing in favs:
            if existing.get("text_vi", "").strip() == text_vi and existing.get("segment_id") == item.get("segment_id"):
                return favs
        entry = {
            "fav_id": uuid.uuid4().hex[:10],
            "chapter_id": str(item.get("chapter_id", "")),
            "chapter_title": str(item.get("chapter_title", "")),
            "segment_id": str(item.get("segment_id", "")),
            "segment_title": str(item.get("segment_title", "")),
            "sentence_index": int(item.get("sentence_index", 0) or 0),
            "text_vi": text_vi,
            "text_orig": str(item.get("text_orig", "")).strip(),
            "note": str(item.get("note", "")).strip(),
            "created_at": _now_iso(),
        }
        favs.insert(0, entry)
        _write_json(book_dir / "favorites.json", favs)
    _mirror_file_to_sync(book_id, "favorites.json", book_dir / "favorites.json")
    return favs


def delete_favorite(book_id: str, fav_id: str) -> list[dict[str, Any]]:
    book_dir = get_book_dir(book_id)
    with _LOCK:
        favs = _read_json(book_dir / "favorites.json", [])
        if not isinstance(favs, list):
            favs = []
        favs = [f for f in favs if f.get("fav_id") != fav_id]
        _write_json(book_dir / "favorites.json", favs)
    _mirror_file_to_sync(book_id, "favorites.json", book_dir / "favorites.json")
    return favs


def get_summary(book_id: str, chapter_id: str) -> dict[str, Any] | None:
    book_dir = get_book_dir(book_id)
    with _LOCK:
        data = _read_json(book_dir / "summaries.json", {})
        return data.get(chapter_id)


def save_summary(book_id: str, chapter_id: str, summary_data: dict[str, Any]) -> None:
    book_dir = get_book_dir(book_id)
    with _LOCK:
        data = _read_json(book_dir / "summaries.json", {})
        data[chapter_id] = summary_data
        _write_json(book_dir / "summaries.json", data)
    _mirror_file_to_sync(book_id, "summaries.json", book_dir / "summaries.json")


def save_checkpoint(job_id: str, data: dict[str, Any]) -> None:
    ensure_vault_dirs()
    safe = sanitize_id(job_id, "job_id")
    with _LOCK:
        _write_json(CHECKPOINTS_DIR / f"{safe}.json", data)


def get_checkpoint(job_id: str) -> dict[str, Any] | None:
    safe = sanitize_id(job_id, "job_id")
    with _LOCK:
        return _read_json(CHECKPOINTS_DIR / f"{safe}.json", None)


def delete_checkpoint(job_id: str) -> None:
    safe = sanitize_id(job_id, "job_id")
    p = CHECKPOINTS_DIR / f"{safe}.json"
    with _LOCK:
        if p.exists():
            p.unlink(missing_ok=True)


def list_unfinished_checkpoints() -> list[dict[str, Any]]:
    ensure_vault_dirs()
    items: list[dict[str, Any]] = []
    with _LOCK:
        for p in sorted(CHECKPOINTS_DIR.glob("*.json")):
            data = _read_json(p, None)
            if not data:
                continue
            if data.get("status") not in ("completed",):
                items.append(
                    {
                        "job_id": data.get("job_id", p.stem),
                        "title": data.get("title", "Sách đang xử lý"),
                        "done_units": int(data.get("done_units", 0)),
                        "total_units": int(data.get("total_units", 0)),
                        "message": data.get("message", ""),
                        "updated_at": data.get("updated_at", ""),
                    }
                )
    return items
