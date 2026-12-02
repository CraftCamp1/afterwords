from meetingnotes.core.merge import format_transcript, merge_tracks
from meetingnotes.models import ME_LABEL, OTHERS_LABEL, Segment
from meetingnotes.ports import TrackTranscript


def mic(start, end, text, speaker=None):
    return Segment(start, end, text, "mic", speaker)


def sys_(start, end, text, speaker=None):
    return Segment(start, end, text, "system", speaker)


def tracks(mic_segments, system_segments, system_first=False):
    result = [TrackTranscript("mic", "en", mic_segments), TrackTranscript("system", "en", system_segments)]
    return result[::-1] if system_first else result


def test_merge_orders_by_start_time_across_tracks():
    merged = merge_tracks(tracks([mic(5000, 6000, "b"), mic(0, 1000, "a")], [sys_(2000, 3000, "x")]))
    assert [s.text for s in merged] == ["a", "x", "b"]


def test_merge_ties_put_mic_before_system_even_when_system_is_given_first():
    merged = merge_tracks(tracks([mic(1000, 2000, "me")], [sys_(1000, 2000, "them")], system_first=True))
    assert [s.text for s in merged] == ["me", "them"]


def test_merge_ties_on_same_track_keep_input_order():
    merged = merge_tracks(tracks([mic(1000, 1500, "first"), mic(1000, 1200, "second")], []))
    assert [s.text for s in merged] == ["first", "second"]


def test_merge_sets_default_labels_per_track():
    merged = merge_tracks(tracks([mic(0, 1, "a")], [sys_(5, 6, "b")]))
    assert [s.speaker for s in merged] == [ME_LABEL, OTHERS_LABEL]


def test_merge_keeps_existing_speaker_labels():
    merged = merge_tracks(tracks([], [sys_(0, 1, "a", "S1"), sys_(2, 3, "b", "S2"), sys_(4, 5, "c")]))
    assert [s.speaker for s in merged] == ["S1", "S2", OTHERS_LABEL]


def test_merge_drops_empty_and_whitespace_segments_and_strips_text():
    merged = merge_tracks(tracks([mic(0, 1, ""), mic(2, 3, "  \n\t "), mic(4, 5, "  hei  ")], []))
    assert [s.text for s in merged] == ["hei"]


def test_merge_of_no_tracks_is_empty():
    assert merge_tracks([]) == []


def test_merge_keeps_norwegian_text():
    merged = merge_tracks(tracks([mic(0, 1, " Blåbærsyltetøy på brødskiva ")], []))
    assert merged[0].text == "Blåbærsyltetøy på brødskiva"


def test_format_writes_timestamp_speaker_and_text():
    text = format_transcript([mic(61_500, 62_000, "hello", ME_LABEL)])
    assert text == "[00:01:01] me: hello"


def test_format_timestamps_past_one_hour():
    text = format_transcript([sys_(3_723_000, 3_724_000, "late", "S1")])
    assert text == "[01:02:03] S1: late"


def test_format_joins_same_speaker_when_gap_is_under_two_seconds():
    segments = [mic(0, 1000, "one", ME_LABEL), mic(2999, 4000, "two", ME_LABEL)]
    assert format_transcript(segments) == "[00:00:00] me: one two"


def test_format_does_not_join_at_exactly_two_seconds():
    segments = [mic(0, 1000, "one", ME_LABEL), mic(3000, 4000, "two", ME_LABEL)]
    assert format_transcript(segments) == "[00:00:00] me: one\n[00:00:03] me: two"


def test_format_measures_gap_from_end_of_last_joined_segment():
    segments = [
        mic(0, 1000, "a", ME_LABEL),
        mic(2500, 5000, "b", ME_LABEL),
        mic(6500, 7000, "c", ME_LABEL),
    ]
    assert format_transcript(segments) == "[00:00:00] me: a b c"


def test_format_does_not_join_different_speakers():
    segments = [
        mic(0, 1000, "a", ME_LABEL),
        sys_(1100, 2000, "b", OTHERS_LABEL),
        mic(2100, 3000, "c", ME_LABEL),
    ]
    assert format_transcript(segments).splitlines() == [
        "[00:00:00] me: a",
        "[00:00:01] others: b",
        "[00:00:02] me: c",
    ]


def test_format_joins_overlapping_segments_of_same_speaker():
    segments = [sys_(0, 5000, "a", "S1"), sys_(4000, 6000, "b", "S1")]
    assert format_transcript(segments) == "[00:00:00] S1: a b"


def test_format_keeps_norwegian_text():
    segments = merge_tracks(tracks([mic(0, 1000, "Vi må øve på æ, ø og å")], []))
    assert format_transcript(segments) == "[00:00:00] me: Vi må øve på æ, ø og å"


def test_format_of_no_segments_is_empty():
    assert format_transcript([]) == ""


def test_format_starts_a_new_line_when_one_speaker_goes_on(monkeypatch):
    monkeypatch.setattr("meetingnotes.core.merge.MAX_LINE_CHARS", 9)
    segments = [mic(i * 1000, i * 1000 + 900, "word", ME_LABEL) for i in range(3)]
    assert format_transcript(segments).splitlines() == ["[00:00:00] me: word word", "[00:00:02] me: word"]
