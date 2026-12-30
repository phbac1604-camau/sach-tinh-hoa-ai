from __future__ import annotations

import json
import os
import re
from typing import Any

import requests


def _clean_keys(custom_keys: dict[str, Any] | None) -> dict[str, str]:
    raw = custom_keys or {}
    return {
        "gemini_key": str(raw.get("gemini_key") or os.getenv("GEMINI_API_KEY") or "").strip(),
        "deepseek_key": str(raw.get("deepseek_key") or os.getenv("DEEPSEEK_API_KEY") or "").strip(),
        "openai_key": str(raw.get("openai_key") or os.getenv("OPENAI_API_KEY") or "").strip(),
        "custom_endpoint": str(raw.get("custom_endpoint") or "").strip(),
        "custom_key": str(raw.get("custom_key") or "").strip(),
    }


def _call_gemini_text(prompt: str, api_key: str, model: str = "gemini-2.5-flash") -> str:
    from google import genai

    client = genai.Client(api_key=api_key)
    resp = client.models.generate_content(model=model, contents=prompt)
    return (getattr(resp, "text", None) or "").strip()


def _call_openai_compat(
    prompt: str,
    api_key: str,
    base_url: str,
    model: str,
    system_prompt: str = "Bạn là dịch giả và biên tập viên sách tinh hoa tiếng Việt xuất sắc.",
) -> str:
    url = base_url.rstrip("/") + "/chat/completions"
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.4,
    }
    resp = requests.post(url, headers=headers, json=payload, timeout=60)
    resp.raise_for_status()
    data = resp.json()
    return data["choices"][0]["message"]["content"].strip()


def call_available_llm(prompt: str, custom_keys: dict[str, Any] | None = None) -> tuple[str | None, str]:
    """Call the first configured LLM provider; return (text, provider_name)."""
    keys = _clean_keys(custom_keys)
    errors: list[str] = []

    if keys["gemini_key"]:
        try:
            text = _call_gemini_text(prompt, keys["gemini_key"])
            if text:
                return text, "Gemini"
        except Exception as exc:
            errors.append(f"Gemini: {exc}")

    if keys["deepseek_key"]:
        try:
            text = _call_openai_compat(
                prompt,
                keys["deepseek_key"],
                "https://api.deepseek.com/v1",
                "deepseek-chat",
            )
            if text:
                return text, "DeepSeek"
        except Exception as exc:
            errors.append(f"DeepSeek: {exc}")

    if keys["openai_key"]:
        try:
            text = _call_openai_compat(
                prompt,
                keys["openai_key"],
                "https://api.openai.com/v1",
                "gpt-4o-mini",
            )
            if text:
                return text, "OpenAI"
        except Exception as exc:
            errors.append(f"OpenAI: {exc}")

    if keys["custom_endpoint"] and keys["custom_key"]:
        try:
            text = _call_openai_compat(
                prompt,
                keys["custom_key"],
                keys["custom_endpoint"],
                "gpt-4o-mini",
            )
            if text:
                return text, "Custom AI"
        except Exception as exc:
            errors.append(f"Custom: {exc}")

    return None, ("; ".join(errors) if errors else "offline")


def _offline_extractive_summary(book_title: str, chapter_title: str, sentences_vi: list[str]) -> str:
    """Create a cohesive ~1-minute Vietnamese summary without requiring an API key."""
    clean = [s.strip() for s in sentences_vi if s and len(s.strip()) > 20]
    if not clean:
        return f"Tóm tắt tinh túy một phút của {chapter_title}: Chương này giới thiệu những góc nhìn cốt lõi trong cuốn {book_title}."

    # Score sentences by informative length and key insight words
    keywords = (
        "quan trọng", "bí quyết", "nguyên tắc", "thói quen", "thay đổi", "hệ thống",
        "mục tiêu", "thành công", "hạnh phúc", "chánh niệm", "hiện tại", "bước đầu",
        "cốt lõi", "phát hiện", "nhận ra", "bài học", "tập trung", "kiên trì",
        "mỗi ngày", "cuộc sống", "tâm trí", "bình an", "giá trị", "tư duy",
        "important", "habit", "system", "change", "mind", "focus", "peace",
    )

    def score(idx: int, s: str) -> float:
        low = s.lower()
        kw_hits = sum(1.5 for kw in keywords if kw in low)
        length_score = 1.0 if 55 <= len(s) <= 210 else 0.4
        lead_bonus = 2.0 if idx == 0 else (0.8 if idx == 1 else 0.0)
        return kw_hits + length_score + lead_bonus

    ranked = sorted(enumerate(clean), key=lambda pair: score(pair[0], pair[1]), reverse=True)
    selected_indices: list[int] = []
    word_budget = 0
    for idx, sent in ranked:
        wc = len(sent.split())
        if word_budget + wc > 145 and len(selected_indices) >= 3:
            continue
        selected_indices.append(idx)
        word_budget += wc
        if word_budget >= 115 or len(selected_indices) >= 5:
            break

    selected_indices.sort()
    chosen = [clean[i] for i in selected_indices]
    body = " ".join(chosen)
    return f"Tinh túy một phút của {chapter_title}. {body}"


def generate_one_minute_summary(
    book_title: str,
    chapter_title: str,
    sentences_vi: list[str],
    custom_keys: dict[str, Any] | None = None,
) -> tuple[str, str]:
    """Return (summary_text, engine_used)."""
    excerpt = "\n".join(sentences_vi[:80])
    prompt = (
        f"Bạn đang viết bản 'Tóm tắt tinh túy 1 phút' để đọc thành tiếng bằng giọng truyền cảm "
        f"cho chương '{chapter_title}' của cuốn sách '{book_title}'.\n"
        f"Yêu cầu:\n"
        f"- Khoảng 120 đến 160 từ tiếng Việt tự nhiên, ấm áp, dễ nghe khi nhắm mắt.\n"
        f"- Không dùng ký hiệu markdown, không dùng gạch đầu dòng, chỉ viết đoạn văn mạch lạc.\n"
        f"- Nêu bật thông điệp cốt lõi và 1 gợi ý ứng dụng thực tế.\n\n"
        f"Nội dung chương:\n{excerpt[:8000]}"
    )
    ai_text, provider = call_available_llm(prompt, custom_keys)
    if ai_text:
        cleaned = re.sub(r"[*#_`]+", "", ai_text).strip()
        return cleaned, f"AI ({provider})"

    return _offline_extractive_summary(book_title, chapter_title, sentences_vi), "Tóm tắt cục bộ"


def _looks_english(text: str) -> bool:
    if not text:
        return False
    vn_chars = sum(1 for ch in text if ord(ch) > 127)
    return vn_chars / max(1, len(text)) < 0.02 and bool(re.search(r"\b(the|and|is|of|to|in|that|you|with|for)\b", text.lower()))


def translate_sentences(
    sentences: list[str],
    custom_keys: dict[str, Any] | None = None,
    batch_size: int = 12,
) -> tuple[list[str], bool]:
    """Translate sentences 1-to-1 to Vietnamese if an AI key is configured and text looks foreign.
    Returns (sentences_vi, did_translate).
    """
    sample = " ".join(sentences[:10])
    if not _looks_english(sample):
        return list(sentences), False

    keys = _clean_keys(custom_keys)
    if not any((keys["gemini_key"], keys["deepseek_key"], keys["openai_key"], keys["custom_key"])):
        return list(sentences), False

    translated_all: list[str] = []
    did_translate = False
    for start in range(0, len(sentences), batch_size):
        batch = sentences[start : start + batch_size]
        payload = json.dumps(batch, ensure_ascii=False)
        prompt = (
            "Dịch mảng JSON các câu sau sang tiếng Việt văn học tự nhiên, ấm áp, giữ nguyên "
            "SỐ LƯỢNG PHẦN TỬ chính xác 1-đối-1. CHỈ trả về mảng JSON hợp lệ (ví dụ: [\"...\", \"...\"]), "
            "không giải thích thêm:\n"
            f"{payload}"
        )
        ai_text, _ = call_available_llm(prompt, custom_keys)
        parsed: list[str] | None = None
        if ai_text:
            match = re.search(r"\[.*\]", ai_text, flags=re.S)
            if match:
                try:
                    candidate = json.loads(match.group(0))
                    if isinstance(candidate, list) and len(candidate) == len(batch):
                        parsed = [str(x).strip() for x in candidate]
                except Exception:
                    parsed = None
        if parsed:
            translated_all.extend(parsed)
            did_translate = True
        else:
            translated_all.extend(batch)
    return translated_all, did_translate


def ocr_image_bytes(image_bytes: bytes, mime_type: str, custom_keys: dict[str, Any] | None = None) -> str:
    """Extract clean text from a book page image using Gemini Vision."""
    keys = _clean_keys(custom_keys)
    if not keys["gemini_key"]:
        raise RuntimeError(
            "Để quét chữ (OCR) từ ảnh trang sách, vui lòng nhập Gemini API Key trong nút “⚙️ Khóa AI dự phòng” ở góc trên bên phải."
        )
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=keys["gemini_key"])
    prompt = (
        "Trích xuất chính xác toàn bộ nội dung văn bản trang sách trong ảnh này. "
        "Giữ nguyên dấu tiếng Việt (nếu có), bỏ số trang và tiêu đề lặp lại ở đầu/chân trang. "
        "Chỉ trả về nội dung văn bản thuần túy, không bình luận."
    )
    part = types.Part.from_bytes(data=image_bytes, mime_type=mime_type or "image/jpeg")
    resp = client.models.generate_content(model="gemini-2.5-flash", contents=[prompt, part])
    return (getattr(resp, "text", None) or "").strip()
