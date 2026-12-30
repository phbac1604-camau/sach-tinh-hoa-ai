from pathlib import Path
import re

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"
VAULT_DIR = BASE_DIR / "Kho_Sach_Tinh_Hoa_AI"
BOOKS_DIR = VAULT_DIR / "books"
CHECKPOINTS_DIR = VAULT_DIR / "_checkpoints"
EXPORTS_DIR = VAULT_DIR / "_exports"
SETTINGS_FILE = VAULT_DIR / "settings.json"

DEFAULT_PORT = 8688

VOICE_CATALOG: dict[str, dict[str, str]] = {
    "nu_bac": {
        "label": "Nữ miền Bắc nhẹ nhàng",
        "edge_voice": "vi-VN-HoaiMyNeural",
        "rate": "+0%",
        "pitch": "+0Hz",
        "engine_label": "Edge Neural vi-VN-HoaiMy",
    },
    "nu_nam": {
        "label": "Nữ miền Nam ấm áp",
        "edge_voice": "vi-VN-HoaiMyNeural",
        "rate": "-4%",
        "pitch": "-3Hz",
        "engine_label": "Edge Neural vi-VN-HoaiMy (Ấm)",
    },
    "nam_tram": {
        "label": "Nam trầm ấm",
        "edge_voice": "vi-VN-NamMinhNeural",
        "rate": "-3%",
        "pitch": "-2Hz",
        "engine_label": "Edge Neural vi-VN-NamMinh",
    },
}

DEFAULT_VOICE_ID = "nu_bac"

_SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,80}$")


def sanitize_id(value: str, label: str = "id") -> str:
    """Validate an identifier to prevent path traversal."""
    if not value or not _SAFE_ID_RE.match(value):
        raise ValueError(f"Mã {label} không hợp lệ: {value!r}")
    return value


def sanitize_filename(name: str, fallback: str = "sach_tinh_hoa") -> str:
    """Produce a safe filesystem filename while preserving Unicode letters."""
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', " ", name or "").strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    return (cleaned[:90].strip(" .") or fallback)


def ascii_slug(name: str, fallback: str = "sach_tinh_hoa") -> str:
    """Produce a pure ASCII fallback filename for Content-Disposition."""
    import unicodedata

    normalized = unicodedata.normalize("NFKD", name or fallback)
    stripped = normalized.replace("đ", "d").replace("Đ", "D")
    ascii_only = stripped.encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", ascii_only).strip("_")
    return (slug[:60] or fallback)
