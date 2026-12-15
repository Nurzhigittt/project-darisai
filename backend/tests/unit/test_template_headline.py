from __future__ import annotations

import pytest
from app.axiom.intelligence import _moments_headline


@pytest.mark.parametrize(
    ("count", "language", "expected"),
    [
        (1, "en", "1 moment worth revisiting"),
        (3, "en", "3 moments worth revisiting"),
        (1, "ru", "1 момент, к которым стоит вернуться"),
        (3, "ru", "3 момента, к которым стоит вернуться"),
        (5, "ru", "5 моментов, к которым стоит вернуться"),
        (11, "ru", "11 моментов, к которым стоит вернуться"),
        (22, "ru", "22 момента, к которым стоит вернуться"),
        (2, "kk", "Қайта оралуға тұрарлық 2 сәт бар"),
    ],
)
def test_template_headline_counts_moments_in_each_language(
    count: int, language: str, expected: str
) -> None:
    assert _moments_headline(count, language) == expected
