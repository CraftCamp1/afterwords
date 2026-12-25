"""Whether the word list ends up in the text when nobody says its words, as under loud music (#110).

  uv run python music.py                 the English samples in data/, talk under invented music
  uv run python music.py --louder 20     music so many decibels louder than the talk, instead of 15
  uv run python music.py --alone         data/alone/<word>.wav, words that were really said alone

Each piece of sound goes to the app's own speech code past voice detection, which stops most of such sound
before the model. The music counts the pieces with a line of only listed words, the words how many are
written, once without the app's check of such lines and once with it. Nothing is sent anywhere.
"""

import argparse
from pathlib import Path
from unittest.mock import patch

import numpy as np
import soundfile as sf
from meetingnotes import transcribe_openvino
from meetingnotes.config import Settings
from meetingnotes.transcribe_openvino import OpenVinoTranscriber, only_listed_words, words_in

DATA = Path(__file__).parent / "data"
RATE = 16_000
PIECE_S = 12
WORDS = ["Kari Nordmann", "RINF", "KPI"]


def music(seconds: float, chance: np.random.Generator) -> np.ndarray:
    """Plucked notes of a five-tone scale with a beat under them, as loud as a sine of 1.4."""
    sound = np.zeros(round(seconds * RATE))
    for beat in range(int(seconds * 4)):
        start = beat * RATE // 4
        at = np.arange(min(RATE * 6 // 10, len(sound) - start)) / RATE
        for lowest in (110, 220):
            tone = lowest * 2 ** (chance.choice([0, 2, 4, 7, 9, 12]) / 12)
            overtones = sum(np.sin(2 * np.pi * tone * n * at) / n for n in (1, 2, 3))
            sound[start : start + len(at)] += np.exp(-4 * at) * overtones
        if beat % 2 == 0:
            sound[start : start + len(at)] += chance.normal(size=len(at)) * np.exp(-50 * at) / 2
    return sound / loudness(sound)


def loudness(sound: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(sound))))


def under_music(talk: np.ndarray, louder_db: float, chance: np.random.Generator) -> np.ndarray:
    mixed = talk / loudness(talk) * 10 ** (-louder_db / 20) + music(len(talk) / RATE, chance)[: len(talk)]
    return (mixed / np.abs(mixed).max() / 2).astype(np.float32)


def written(transcriber: OpenVinoTranscriber, sound: np.ndarray, words: list[str]) -> list[str]:
    window = (0.0, len(sound) / RATE)
    return [line.text.strip() for line in transcriber._run(sound, [window], "en", words)]


def both_ways(
    transcriber: OpenVinoTranscriber, sound: np.ndarray, words: list[str]
) -> tuple[list[str], list[str]]:
    """The lines without the check and as the app writes them."""
    with patch.object(transcribe_openvino, "only_listed_words", lambda line, hotwords: False):
        unchecked = written(transcriber, sound, words)
    if not only_words(unchecked, words):
        return unchecked, unchecked
    return unchecked, written(transcriber, sound, words)


def only_words(lines: list[str], words: list[str]) -> bool:
    return any(only_listed_words(line, ", ".join(words)) for line in lines)


def under_loud_music(transcriber: OpenVinoTranscriber, louder_db: float) -> None:
    chance = np.random.default_rng(1)
    tried = before = after = 0
    for path in sorted(DATA.glob("en_*.wav")):
        sound = sf.read(path, dtype="float32")[0]
        step = PIECE_S * RATE
        for at in range(0, len(sound) - step + 1, step):
            piece = under_music(sound[at : at + step], louder_db, chance)
            unchecked, checked = both_ways(transcriber, piece, WORDS)
            tried += 1
            before += only_words(unchecked, WORDS)
            after += only_words(checked, WORDS)
            if unchecked != checked:
                print(f"{path.stem} {at // RATE} s: {unchecked} > {checked}", flush=True)
    print(f"pieces with a line of only listed words: {before} > {after} of {tried}")


def said_alone(transcriber: OpenVinoTranscriber) -> None:
    tried = plain = before = after = 0
    for path in sorted((DATA / "alone").glob("*.wav")):
        sound, word = sf.read(path, dtype="float32")[0], path.stem
        ways = [written(transcriber, sound, []), *both_ways(transcriber, sound, [*WORDS, word])]
        without, unchecked, checked = (word in words_in(" ".join(lines)) for lines in ways)
        tried, plain, before, after = tried + 1, plain + without, before + unchecked, after + checked
        if not checked:
            print(f"{word}: {' | '.join(' '.join(lines) for lines in ways)}", flush=True)
    print(f"words written: {plain} without the list, with it {before} > {after}, of {tried}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("--louder", type=float, default=15)
    parser.add_argument("--alone", action="store_true")
    args = parser.parse_args()
    transcriber = OpenVinoTranscriber(Settings(openvino_device="CPU"))
    if args.alone:
        said_alone(transcriber)
    else:
        under_loud_music(transcriber, args.louder)


if __name__ == "__main__":
    main()
