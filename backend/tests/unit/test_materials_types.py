import pytest
from app.materials.types import DraftFragment, MaterialWarning, Page, TimeRange


def test_time_range_rejects_reversed_or_negative() -> None:
    assert TimeRange(0, 0).end_ms == 0
    assert TimeRange(5, 10).start_ms == 5
    with pytest.raises(ValueError):
        TimeRange(10, 5)
    with pytest.raises(ValueError):
        TimeRange(-1, 5)


def test_page_must_be_positive() -> None:
    assert Page(1).page == 1
    with pytest.raises(ValueError):
        Page(0)
    with pytest.raises(ValueError):
        Page(-3)


def test_draft_fragment_rejects_blank_overlong_and_nul_text() -> None:
    assert DraftFragment("ok", Page(1)).text == "ok"
    assert DraftFragment("x" * 8000, TimeRange(0, 1)).locator == TimeRange(0, 1)
    for bad in ("", "   \n", "x" * 8001, "a\x00b"):
        with pytest.raises(ValueError):
            DraftFragment(bad, Page(1))


def test_warning_to_json_shape() -> None:
    assert MaterialWarning("PDF_EMPTY_PAGES", (3, 7)).to_json() == {
        "code": "PDF_EMPTY_PAGES",
        "pages": [3, 7],
    }
