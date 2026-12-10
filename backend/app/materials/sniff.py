"""Magic-byte sniffing and file-name sanitation for uploads."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

from app.materials.types import Kind

_SNIFF_WINDOW = 1024
_MAX_NAME_CHARS = 200
_DROPPED_CATEGORIES = frozenset({"Cc", "Cf", "Cs"})
_WHITESPACE = re.compile(r"\s+")


@dataclass(frozen=True)
class Sniffed:
    kind: Kind
    mime_type: str


def sniff(head: bytes) -> Sniffed | None:
    if b"%PDF-" in head[:_SNIFF_WINDOW]:
        return Sniffed("pdf", "application/pdf")
    return None


def sanitize_filename(raw: str | None) -> str:
    if not raw:
        return "file"
    parts = [part for part in re.split(r"[/\\]", raw) if part]
    if not parts:
        return "file"
    name = unicodedata.normalize("NFC", parts[-1])
    name = "".join(ch for ch in name if unicodedata.category(ch) not in _DROPPED_CATEGORIES)
    name = _WHITESPACE.sub(" ", name).strip()[:_MAX_NAME_CHARS].strip()
    return name or "file"
