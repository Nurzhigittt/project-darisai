"""PDF text extraction: page-numbered fragments through pypdf."""

from __future__ import annotations

import asyncio
import logging
import re
import time
import unicodedata
from io import BytesIO
from typing import ClassVar

from pypdf import PdfReader

from app.config import Settings
from app.materials.types import (
    DraftFragment,
    Extraction,
    ExtractionContext,
    Kind,
    MaterialWarning,
    Page,
    PermanentError,
    Probe,
)

logger = logging.getLogger(__name__)

_MAX_WARNING_PAGES = 200
_MIN_GARBLED_CHARS = 20
_GARBLED_RATIO = 0.3
_DROPPED_CATEGORIES = frozenset({"Cf", "Cs"})
_SENTENCE_END = re.compile(r"(?<=[.!?…])\s+")


def normalize_page_text(raw: str) -> str:
    text = unicodedata.normalize("NFC", raw).replace("\r\n", "\n").replace("\r", "\n")
    text = "".join(
        " " if char != "\n" and char.isspace() and unicodedata.category(char) == "Cc" else char
        for char in text
    )
    kept = [
        char
        for char in text
        if char == "\n"
        or (
            unicodedata.category(char) != "Cc"
            and unicodedata.category(char) not in _DROPPED_CATEGORIES
        )
    ]
    cleaned = "".join(kept)
    cleaned = re.sub(r"[^\S\n]+", " ", cleaned)
    cleaned = re.sub(r" ?\n(?: ?\n)+ ?", "\n\n", cleaned)
    cleaned = re.sub(r" ?(?<!\n)\n(?!\n) ?", " ", cleaned)
    return cleaned.strip()


def looks_garbled(text: str) -> bool:
    visible = [char for char in text if not char.isspace()]
    if len(visible) < _MIN_GARBLED_CHARS:
        return False
    bad = sum(
        1 for char in visible if char == "�" or unicodedata.category(char) in {"Co", "Cn", "Cs"}
    )
    return bad / len(visible) > _GARBLED_RATIO


def _cut(sentence: str, *, target: int, ceiling: int) -> list[str]:
    parts: list[str] = []
    rest = sentence
    while len(rest) > ceiling:
        position = rest.rfind(" ", 0, target + 1)
        if position <= 0:
            parts.append(rest[:target])
            rest = rest[target:]
        else:
            parts.append(rest[:position])
            rest = rest[position + 1 :]
    if rest:
        parts.append(rest)
    return parts


def chunk_text(text: str, *, target: int) -> list[str]:
    ceiling = target + target // 3
    chunks: list[str] = []
    current = ""
    for paragraph in text.split("\n\n"):
        for sentence in _SENTENCE_END.split(paragraph.replace("\n", " ")):
            sentence = sentence.strip()
            if not sentence:
                continue
            for piece in _cut(sentence, target=target, ceiling=ceiling):
                if current and len(current) + 1 + len(piece) > target:
                    chunks.append(current)
                    current = piece
                else:
                    current = f"{current} {piece}" if current else piece
        if current and len(current) >= target:
            chunks.append(current)
            current = ""
    if current:
        if chunks and len(current) < target // 4 and len(chunks[-1]) + 1 + len(current) <= ceiling:
            chunks[-1] = f"{chunks[-1]} {current}"
        else:
            chunks.append(current)
    return chunks


class PdfExtractor:
    kind: ClassVar[Kind] = "pdf"

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self.max_bytes = settings.materials_pdf_max_bytes

    async def probe(self, ctx: ExtractionContext) -> Probe:
        reader = await asyncio.to_thread(self._open, ctx)
        return Probe(page_count=len(reader.pages))

    def _open(self, ctx: ExtractionContext) -> PdfReader:
        try:
            data = ctx.path.read_bytes()
            if b"%PDF-" not in data[:1024]:
                raise PermanentError("PDF_UNREADABLE")
            reader = PdfReader(BytesIO(data), strict=False)
            if reader.is_encrypted and reader.decrypt("") == 0:
                raise PermanentError("PDF_ENCRYPTED")
            pages = len(reader.pages)
        except PermanentError:
            raise
        except Exception as error:
            logger.warning("pdf_unreadable", extra={"error_type": type(error).__name__})
            raise PermanentError("PDF_UNREADABLE") from error
        if pages == 0:
            raise PermanentError("PDF_UNREADABLE")
        if pages > self._settings.materials_pdf_max_pages:
            raise PermanentError("PDF_TOO_MANY_PAGES")
        return reader

    async def extract(self, ctx: ExtractionContext) -> Extraction:
        reader = await asyncio.to_thread(self._open, ctx)
        total = len(reader.pages)
        fragments: list[DraftFragment] = []
        empty: list[int] = []
        unreadable: list[int] = []
        extracted_chars = 0
        deadline = time.monotonic() + self._settings.materials_pdf_max_extraction_seconds
        for number in range(1, total + 1):
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise PermanentError("PDF_EXTRACTION_TIMEOUT")
            try:
                raw = await asyncio.wait_for(
                    asyncio.to_thread(reader.pages[number - 1].extract_text),
                    timeout=remaining,
                )
            except TimeoutError as error:
                raise PermanentError("PDF_EXTRACTION_TIMEOUT") from error
            except Exception as error:
                logger.warning("pdf_page_failed", extra={"error_type": type(error).__name__})
                unreadable.append(number)
            else:
                text = normalize_page_text(raw)
                extracted_chars += len(text)
                if extracted_chars > self._settings.materials_pdf_max_extracted_chars:
                    raise PermanentError("PDF_TOO_LARGE_TEXT")
                if not text:
                    empty.append(number)
                elif looks_garbled(text):
                    unreadable.append(number)
                else:
                    chunks = chunk_text(text, target=self._settings.materials_pdf_chunk_chars)
                    fragments.extend(DraftFragment(chunk, Page(number)) for chunk in chunks)
            await ctx.progress(number, total, "pages")
            if ctx.cancelled.is_set():
                raise PermanentError("PROCESSING_STALLED")
        if not fragments:
            raise PermanentError("PDF_NO_TEXT")
        warnings: list[MaterialWarning] = []
        if empty:
            warnings.append(MaterialWarning("PDF_EMPTY_PAGES", tuple(empty[:_MAX_WARNING_PAGES])))
        if unreadable:
            warnings.append(
                MaterialWarning("PDF_UNREADABLE_PAGES", tuple(unreadable[:_MAX_WARNING_PAGES]))
            )
        return Extraction(tuple(fragments), tuple(warnings))
