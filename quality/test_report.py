from types import SimpleNamespace

from prepare_ami import read_words
from report import render
from score import Line, Word, compare


def test_the_report_shows_the_places_and_escapes_what_was_said():
    score = compare([Word("fish", 61, 62), Word("chips", 62, 63)], [Line(61, 63, "fish <b>ships</b>")])
    result = SimpleNamespace(
        sample="en_x", device="CPU", audio_s=120.0, run_s=10.0, speech_s=60.0, score=score
    )
    page = render("a <run>", [result])
    assert "a &lt;run&gt;" in page and "1:02" in page and "12.0 x" in page
    assert "<b>ships" not in page


def test_a_run_without_mistakes_renders():
    score = compare([Word("yes")], [Line(0, 1, "yes")])
    result = SimpleNamespace(sample="s", device="CPU", audio_s=1.0, run_s=1.0, speech_s=1.0, score=score)
    assert "0 of 1 words" in render("clean", [result])


def test_ami_words_skip_punctuation_and_words_without_times():
    xml = (
        '<w nite:id="a" starttime="1.5" endtime="1.9">It&#39;s</w>'
        '<w nite:id="b" starttime="1.9" endtime="1.9" punc="true">.</w><w nite:id="c">lost</w>'
    )
    assert read_words(xml, "A") == [{"text": "It's", "start": 1.5, "end": 1.9, "speaker": "A"}]
