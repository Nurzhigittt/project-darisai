import pytest
from app.materials.sniff import Sniffed, sanitize_filename, sniff


def test_pdf_detected_with_leading_junk_inside_1024_bytes() -> None:
    assert sniff(b"\x00junk" * 100 + b"%PDF-1.7\n") == Sniffed("pdf", "application/pdf")
    assert sniff(b"%PDF-1.4") == Sniffed("pdf", "application/pdf")


def test_pdf_marker_after_1024_bytes_is_not_a_pdf() -> None:
    assert sniff(b"a" * 1024 + b"%PDF-1.7") is None


def test_text_png_empty_and_zip_are_none() -> None:
    for head in (b"hello world", b"\x89PNG\r\n\x1a\n", b"", b"PK\x03\x04rest"):
        assert sniff(head) is None


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("../../etc/passwd.pdf", "passwd.pdf"),
        ("C:\\fakepath\\lec 1.pdf", "lec 1.pdf"),
        ("a\x00b\u202etxt.pdf", "abtxt.pdf"),
        ("  spaced   name .pdf ", "spaced name .pdf"),
        ("n" * 300, "n" * 200),
        (None, "file"),
        ("", "file"),
        ("///", "file"),
        ("И\u0306.pdf", "Й.pdf"),
    ],
)
def test_sanitize_filename(raw: str | None, expected: str) -> None:
    assert sanitize_filename(raw) == expected
