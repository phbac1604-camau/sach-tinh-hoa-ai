from __future__ import annotations

import asyncio
import json
import re
from pathlib import Path
from typing import Any

import edge_tts
from gtts import gTTS

from backend.config import DEFAULT_VOICE_ID, VOICE_CATALOG, sanitize_id
from backend.storage import get_audio_dir


def _normalize_text(text: str) -> str:
    return re.sub(r"[\s\W_]+", "", (text or "").lower())


def _estimate_mp3_duration_sec(mp3_path: Path, fallback_text: str) -> float:
    """Estimate MP3 duration cleanly from file size/frames or character count."""
    try:
        # Rough bitrate detection from file bytes using MPEG frame headers or average 48kbps for edge-tts
        size = mp3_path.stat().st_size
        if size > 0:
            # edge-tts outputs 48kbps CBR MP3 (~6000 bytes/sec), gTTS outputs 32-64kbps
            return max(1.0, round(size / 6000.0, 2))
    except Exception:
        pass
    return max(2.0, round(len(fallback_text or "") / 13.5, 2))


def _proportional_timings(sentences: list[str], total_duration: float) -> list[dict[str, Any]]:
    """Build smooth sequential sentence timings proportional to sentence length."""
    if not sentences:
        return []
    weights = [max(4, len(s.strip())) for s in sentences]
    total_w = float(sum(weights))
    dur = max(total_duration, len(sentences) * 0.6)
    cursor = 0.0
    timings: list[dict[str, Any]] = []
    for idx, w in enumerate(weights):
        span = dur * (w / total_w)
        start = round(cursor, 2)
        end = round(dur if idx == len(weights) - 1 else cursor + span, 2)
        timings.append({"index": idx, "start": start, "end": max(start + 0.1, end)})
        cursor = end
    return timings


def _align_sentence_boundaries(
    sentences: list[str],
    boundaries: list[dict[str, Any]],
    total_duration: float,
) -> list[dict[str, Any]]:
    """Map edge-tts SentenceBoundary events cleanly to our sentence array."""
    if not sentences:
        return []
    if not boundaries:
        return _proportional_timings(sentences, total_duration)

    # Fast exact-count match (common when joining sentences with newline/punctuation)
    if len(boundaries) == len(sentences):
        timings: list[dict[str, Any]] = []
        for idx, b in enumerate(boundaries):
            start = max(0.0, round(b["start"], 2))
            end = max(start + 0.15, round(b["end"], 2))
            timings.append({"index": idx, "start": start, "end": end})
        # Ensure final end aligns cleanly
        if timings and total_duration > timings[-1]["end"]:
            timings[-1]["end"] = round(total_duration, 2)
        return timings

    # Otherwise map sequentially by cumulative normalized character position
    b_spans: list[tuple[int, int, float, float]] = []
    b_cursor = 0
    for b in boundaries:
        nlen = max(1, len(_normalize_text(b.get("text", ""))))
        b_spans.append((b_cursor, b_cursor + nlen, b["start"], b["end"]))
        b_cursor += nlen
    total_b_chars = max(1, b_cursor)

    s_lengths = [max(1, len(_normalize_text(s))) for s in sentences]
    total_s_chars = max(1, sum(s_lengths))

    timings = []
    s_cursor = 0
    for idx, slen in enumerate(s_lengths):
        frac_start = s_cursor / total_s_chars
        frac_end = (s_cursor + slen) / total_s_chars
        target_start = frac_start * total_b_chars
        target_end = frac_end * total_b_chars

        start_sec = 0.0
        end_sec = total_duration
        for cs, ce, bs, be in b_spans:
            if cs <= target_start <= ce:
                ratio = (target_start - cs) / max(1, ce - cs)
                start_sec = bs + ratio * (be - bs)
                break
        for cs, ce, bs, be in b_spans:
            if cs <= target_end <= ce:
                ratio = (target_end - cs) / max(1, ce - cs)
                end_sec = bs + ratio * (be - bs)
                break

        if idx > 0 and start_sec < timings[-1]["end"]:
            start_sec = timings[-1]["end"]
        end_sec = max(start_sec + 0.15, end_sec)
        timings.append({"index": idx, "start": round(start_sec, 2), "end": round(end_sec, 2)})
        s_cursor += slen

    if timings:
        timings[-1]["end"] = round(max(timings[-1]["end"], total_duration), 2)
    return timings


async def _run_edge_tts(
    text: str,
    voice_cfg: dict[str, str],
    mp3_path: Path,
) -> tuple[list[dict[str, Any]], float]:
    """Stream edge-tts audio to mp3_path and collect SentenceBoundary timings."""
    communicate = edge_tts.Communicate(
        text=text,
        voice=voice_cfg["edge_voice"],
        rate=voice_cfg["rate"],
        pitch=voice_cfg["pitch"],
        boundary="SentenceBoundary",
    )
    boundaries: list[dict[str, Any]] = []
    audio_chunks = bytearray()
    max_end = 0.0

    async for chunk in communicate.stream():
        ctype = chunk.get("type")
        if ctype == "audio":
            audio_chunks.extend(chunk.get("data", b""))
        elif ctype == "SentenceBoundary":
            offset_sec = float(chunk.get("offset", 0)) / 10_000_000.0
            dur_sec = float(chunk.get("duration", 0)) / 10_000_000.0
            end_sec = offset_sec + dur_sec
            if end_sec > max_end:
                max_end = end_sec
            boundaries.append(
                {
                    "text": chunk.get("text", ""),
                    "start": offset_sec,
                    "end": end_sec,
                }
            )

    if not audio_chunks:
        raise RuntimeError("Edge TTS không trả về dữ liệu âm thanh.")

    tmp_path = mp3_path.with_suffix(".mp3.tmp")
    tmp_path.write_bytes(bytes(audio_chunks))
    tmp_path.replace(mp3_path)

    total_duration = max_end if max_end > 0.5 else _estimate_mp3_duration_sec(mp3_path, text)
    return boundaries, round(total_duration, 2)


def _run_gtts_sync(text: str, mp3_path: Path) -> float:
    tmp_path = mp3_path.with_suffix(".mp3.tmp")
    tts = gTTS(text=text, lang="vi", slow=False)
    tts.save(str(tmp_path))
    tmp_path.replace(mp3_path)
    return _estimate_mp3_duration_sec(mp3_path, text)


async def synthesize_segment_audio(
    book_id: str,
    segment_id: str,
    sentences_vi: list[str],
    voice_id: str = DEFAULT_VOICE_ID,
) -> dict[str, Any]:
    """Synthesize or serve cached MP3 + karaoke sentence timings for a book segment."""
    safe_book = sanitize_id(book_id, "book_id")
    safe_seg = sanitize_id(segment_id, "segment_id")
    vid = voice_id if voice_id in VOICE_CATALOG else DEFAULT_VOICE_ID
    voice_cfg = VOICE_CATALOG[vid]

    audio_dir = get_audio_dir(safe_book)
    filename = f"{safe_seg}_{vid}.mp3"
    mp3_path = audio_dir / filename
    timings_path = audio_dir / f"{safe_seg}_{vid}.timings.json"

    if mp3_path.exists() and mp3_path.stat().st_size > 1000 and timings_path.exists():
        try:
            meta = json.loads(timings_path.read_text(encoding="utf-8"))
            return {
                "ok": True,
                "audio_url": f"/api/audio/{safe_book}/{filename}",
                "cached": True,
                "duration_sec": float(meta.get("duration_sec", 0.0)),
                "timings": meta.get("timings", []),
                "voice_engine": meta.get("voice_engine", voice_cfg["engine_label"]),
                "voice_id": vid,
            }
        except Exception:
            pass

    clean_sentences = [s.strip() for s in sentences_vi if s and s.strip()]
    if not clean_sentences:
        raise ValueError("Đoạn này chưa có nội dung câu văn để đọc.")

    full_text = "\n".join(clean_sentences)
    engine_label = voice_cfg["engine_label"]

    try:
        boundaries, total_dur = await _run_edge_tts(full_text, voice_cfg, mp3_path)
        timings = _align_sentence_boundaries(clean_sentences, boundaries, total_dur)
    except Exception:
        # Fallback to gTTS
        try:
            total_dur = await asyncio.to_thread(_run_gtts_sync, " ".join(clean_sentences), mp3_path)
            timings = _proportional_timings(clean_sentences, total_dur)
            engine_label = "Google TTS (gTTS Dự phòng)"
        except Exception as exc:
            raise RuntimeError(f"Không thể tạo giọng đọc lúc này (Edge TTS & gTTS đều lỗi): {exc}") from exc

    meta = {
        "duration_sec": round(float(total_dur), 2),
        "timings": timings,
        "voice_engine": engine_label,
        "voice_id": vid,
    }
    timings_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    return {
        "ok": True,
        "audio_url": f"/api/audio/{safe_book}/{filename}",
        "cached": False,
        "duration_sec": meta["duration_sec"],
        "timings": meta["timings"],
        "voice_engine": engine_label,
        "voice_id": vid,
    }


async def synthesize_text_audio(
    book_id: str,
    cache_key: str,
    text: str,
    voice_id: str = DEFAULT_VOICE_ID,
) -> dict[str, Any]:
    """Synthesize or serve cached MP3 for a 1-minute summary or arbitrary Vietnamese text."""
    safe_book = sanitize_id(book_id, "book_id")
    safe_key = sanitize_id(cache_key, "cache_key")
    vid = voice_id if voice_id in VOICE_CATALOG else DEFAULT_VOICE_ID
    voice_cfg = VOICE_CATALOG[vid]

    audio_dir = get_audio_dir(safe_book)
    filename = f"{safe_key}_{vid}.mp3"
    mp3_path = audio_dir / filename

    if mp3_path.exists() and mp3_path.stat().st_size > 1000:
        return {
            "audio_url": f"/api/audio/{safe_book}/{filename}",
            "cached": True,
            "voice_engine": voice_cfg["engine_label"],
        }

    engine_label = voice_cfg["engine_label"]
    try:
        await _run_edge_tts(text, voice_cfg, mp3_path)
    except Exception:
        await asyncio.to_thread(_run_gtts_sync, text, mp3_path)
        engine_label = "Google TTS (gTTS Dự phòng)"

    return {
        "audio_url": f"/api/audio/{safe_book}/{filename}",
        "cached": False,
        "voice_engine": engine_label,
    }
