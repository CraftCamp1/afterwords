import pytest

from meetingnotes.core.invented import is_invented_credit


@pytest.mark.parametrize(
    "line",
    [
        "Teksting av Nicolai Winther",
        " Teksting av Nicolai Winther.",
        "Undertekster av Amara.org-fællesskabet",
        "Subtitles by the Amara.org community",
    ],
)
def test_subtitle_credits_are_invented(line):
    assert is_invented_credit(line)


@pytest.mark.parametrize(
    "line",
    [
        "Teksting av møtet må være ferdig fredag",
        "Teksting av Stortinget",
        "Subtitles by Monday, please.",
        "Vi bruker teksting av Nicolai Winther på filmen",
        "Takk for meg",
        "",
    ],
)
def test_speech_is_kept(line):
    assert not is_invented_credit(line)
