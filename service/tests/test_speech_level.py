import numpy as np
import pytest

from meetingnotes.core.speech_level import MAX_GAIN, TARGET_LEVEL, quiet_gain


def tone(level, seconds=2):
    return (level * np.sin(np.arange(seconds * 16_000) / 7)).astype(np.float32)


def test_an_ordinary_track_is_left_alone():
    assert quiet_gain(tone(0.3)) == 1.0


def test_a_quiet_track_is_raised_to_the_target():
    audio = tone(0.005)
    assert quiet_gain(audio) == pytest.approx(TARGET_LEVEL / 0.005, rel=0.01)


def test_a_single_knock_does_not_hide_quiet_speech():
    audio = tone(0.005, seconds=20)
    audio[100:400] = 0.9
    assert quiet_gain(audio) > 5


def test_the_gain_has_a_limit():
    assert quiet_gain(tone(0.0002)) == MAX_GAIN


@pytest.mark.parametrize("audio", [np.zeros(0, np.float32), np.zeros(16_000, np.float32)])
def test_nothing_to_raise(audio):
    assert quiet_gain(audio) == 1.0
