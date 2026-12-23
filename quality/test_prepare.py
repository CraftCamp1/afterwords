import pytest

from prepare_npsc import MAX_PAUSE_S, SECONDS, names_in, place, timed_words


def sentence(path, start_ms, end_ms):
    return {"path": path, "start_time": start_ms, "end_time": end_ms}


def test_sentences_keep_their_pause_up_to_a_limit():
    rows = [sentence("a", 0, 2000), sentence("b", 2500, 4000), sentence("c", 60_000, 61_000)]
    placed = place(rows, {"a": 2.0, "b": 1.5, "c": 1.0})
    assert [at for _, at in placed] == [0.0, 2.5, 4.0 + MAX_PAUSE_S]


def test_a_sentence_that_does_not_fit_ends_the_sample():
    rows = [sentence("a", 0, 1000), sentence("b", 1000, 2000)]
    assert len(place(rows, {"a": 1.0, "b": SECONDS})) == 1


def test_words_share_the_time_of_their_sentence():
    words = timed_words("ja vi gjør", 10.0, 3.0, "A")
    assert [w["start"] for w in words] == pytest.approx([10, 11, 12])


def test_names_leave_out_the_first_word_and_repeats():
    assert names_in(["Vi møtte Trond Giske.", "Så sa Giske nei"]) == ["Trond", "Giske"]
