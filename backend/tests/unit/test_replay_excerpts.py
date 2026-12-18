from app.axiom.replay import _clip_tail, _focus_segment

SEGMENTS = [(0, 9_000, "first"), (10_000, 19_000, "second"), (20_000, 29_000, "third")]


def test_focus_is_the_segment_being_spoken() -> None:
    assert _focus_segment(SEGMENTS, 12_000) == 1


def test_focus_between_segments_is_the_line_just_heard() -> None:
    assert _focus_segment(SEGMENTS, 9_500) == 0


def test_focus_is_none_long_after_the_last_line() -> None:
    assert _focus_segment(SEGMENTS, 120_000) is None


def test_clip_tail_keeps_whole_words_at_the_end() -> None:
    assert _clip_tail("alpha beta gamma delta", 11) == "gamma delta"
    assert _clip_tail("alpha beta gamma delta", 9) == "delta"
    assert _clip_tail("short", 20) == "short"
