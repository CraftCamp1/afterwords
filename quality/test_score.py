import score
from score import Line, Word, compare


def said(text, speaker="A", start=0.0):
    return [Word(w, start + i, start + i + 0.9, speaker) for i, w in enumerate(text.split())]


def test_a_right_transcript_has_no_errors():
    result = compare(said("We start on Monday."), [Line(0, 4, "we start on monday")])
    assert (result.said, result.wrong, result.mistakes) == (4, 0, [])


def test_fillers_and_punctuation_do_not_count():
    result = compare(said("um we uh start"), [Line(0, 4, "We start!")])
    assert (result.said, result.wrong) == (2, 0)


def test_misheard_words_are_one_place_with_the_words_before_it():
    result = compare(said("numbers are in Grafana now"), [Line(0, 5, "numbers are in graph Anna now")])
    assert result.wrong == 2
    [mistake] = result.mistakes
    assert (mistake.said, mistake.written, mistake.before) == ("grafana", "graph anna", "numbers are in")
    assert mistake.at == 3


def test_a_word_outside_the_windows_was_cut_away():
    result = compare(said("yes we do"), [Line(1, 3, "we do")], windows=[(1.0, 3.0)])
    assert result.reasons == {score.CUT: 1}


def test_words_said_at_the_same_time_are_overlap():
    reference = sorted(said("we ship it") + said("no wait", "B", 1.2), key=lambda w: w.start)
    result = compare(reference, [Line(0, 3, "we ship it")], windows=[(0, 5)])
    assert set(result.reasons) == {score.OVERLAP}
    assert result.wrong == 2


def test_one_speaker_never_overlaps_themselves():
    words = [Word("a", 0, 2, "A"), Word("b", 1, 3, "A")]
    assert score.overlapped(words) == [False, False]


def test_speech_without_any_line_is_empty_and_inside_a_line_is_left_out():
    reference = said("one two three four")
    result = compare(reference, [Line(0, 2.95, "one three")], windows=[(0, 5)])
    assert result.reasons == {score.MISSED: 1, score.EMPTY: 1}


def test_added_words_get_a_time():
    result = compare(said("okay"), [Line(0, 1, "okay"), Line(9, 11, "thank you")])
    assert result.reasons == {score.INVENTED: 2}
    assert result.mistakes[0].at == 9


def test_a_reference_without_times_still_scores():
    result = compare([Word("hello there")], [Line(0, 1, "hello")], windows=[(5, 6)])
    assert result.reasons == {score.MISSED: 1}


def test_listed_words_count_each_time_they_were_said():
    result = compare(
        said("Grafana Grafana and Logseq"),
        [Line(0, 4, "grafana grafana and log seq")],
        terms=["Grafana", "Logseq"],
    )
    assert (result.terms_said, result.terms_written) == (3, 2)


def test_nothing_said_is_not_a_division_by_zero():
    assert compare([], []).error_rate == 0
