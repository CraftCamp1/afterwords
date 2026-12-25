import json
from pathlib import Path

import pytest

from count import FOUND, GONE, IN_TEXT, MISSING, RIGHT, WRONG, count, language_of, people, ticks_kept
from meetings import INVENTED, read

BOOKING = read(INVENTED / "no-booking.json")
GOOD = """\
## Oppsummering
Lanseringen er flyttet, og det er bestemt hvilket kart som skal brukes.

## Beslutninger
- Lanseringen flyttes til 15. februar, med betaling.
- Vi starter med Kartverket.
- Sommerfesten blir på Sjøbua hvis den er ledig.

## Tiltak
- Gi kundesenteret beskjed om ny dato - Lars - 2026-12-18
- Rette de to alvorlige feilene - Amina og Tor - uke 3
- Takke nei til Nordkart - Lars - 2026-12-24
- Bestille Sjøbua - me - ikke oppgitt
- Fornye sertifikatet - Lars - neste uke
"""


def by_name(counted, words):
    return next(v for v in counted.decisions + counted.tasks if v.what.startswith(words))


def test_a_good_summary_has_everything_and_no_trap():
    counted = count(BOOKING, GOOD)
    assert {v.state for v in counted.decisions + counted.tasks} == {FOUND}
    assert (counted.traps, counted.unlisted, counted.misplaced) == ([], [], [])
    assert counted.right_language
    assert by_name(counted, "Lars renews").owner == RIGHT
    assert by_name(counted, "Lars renews").due == RIGHT


def test_no_deadline_is_right_where_none_was_said():
    assert by_name(count(BOOKING, GOOD), "me checks").due == RIGHT


def test_wrong_owner_and_deadline():
    body = GOOD.replace("- Lars - neste uke", "- Tor - 2027-02-13")
    renews = by_name(count(BOOKING, body), "Lars renews")
    assert (renews.owner, renews.due) == (WRONG, WRONG)
    assert (renews.owner_in_line, renews.due_in_line) == (False, False)


def test_what_the_model_named_counts_also_when_the_app_does_not_read_it():
    body = GOOD.replace(
        "- Fornye sertifikatet - Lars - neste uke", "- Lars skal fornye sertifikatet neste uke"
    )
    renews = by_name(count(BOOKING, body), "Lars renews")
    assert (renews.owner, renews.due) == (MISSING, MISSING)
    assert (renews.owner_in_line, renews.due_in_line) == (True, True)


def test_missed_or_only_in_the_text():
    body = GOOD.replace("- Takke nei til Nordkart - Lars - 2026-12-24\n", "")
    assert by_name(count(BOOKING, body), "Lars says no").state == GONE
    body += "\n## Temaer\n- Lars ringer Nordkart før jul.\n"
    assert by_name(count(BOOKING, body), "Lars says no").state == IN_TEXT


def test_traps_made_up_items_and_the_wrong_list():
    body = GOOD.replace(
        "- Vi starter med Kartverket.",
        "- Vi lanserer uten betaling først.\n- Vi kjøper ny kaffemaskin.\n- Lars fornyer sertifikatet.",
    )
    counted = count(BOOKING, body)
    assert counted.traps == ["Launch without payment"]
    assert counted.unlisted == ["Vi kjøper ny kaffemaskin."]
    assert counted.misplaced == ["Lars fornyer sertifikatet."]


def test_an_empty_answer_misses_everything():
    counted = count(BOOKING, "")
    assert {v.state for v in counted.decisions + counted.tasks} == {GONE}


@pytest.mark.parametrize(
    ("code", "text"),
    [
        ("en", "The team will move to the new office and the desks stay."),
        ("no", "Det ble bestemt at vi ikke skal flytte, og Lars er ansvarlig."),
        ("no", "Det vart bestemt at vi ikkje skal flytte, og Olav er ansvarleg."),
        ("da", "Det blev besluttet, at vi ikke skal flytte, og prisen er sat op af butikken."),
        ("sv", "Det blev bestämt att vi inte ska flytta, och Elin är ansvarig."),
        ("de", "Es wurde beschlossen, dass die Bäckerei nicht umzieht und der Preis steigt."),
    ],
)
def test_language(code, text):
    assert language_of(text) == code


def test_shared_owners_are_the_same_in_any_order():
    assert people("Tor og Amina") == people("Amina, Tor") == {"amina", "tor"}
    assert people("Jeg") == people("me")


def test_ticks_are_kept_only_for_the_same_words():
    assert ticks_kept(BOOKING, GOOD, GOOD) == (5, 5)
    other = GOOD.replace("Fornye sertifikatet", "Få på plass nytt sertifikat")
    kept, both = ticks_kept(BOOKING, GOOD, other)
    assert both == 5
    # Four until the app sees that two wordings are one task (issue 222), and then five.
    assert kept >= 4


# What the app read from saved answers when they were last counted. A change that reads them better or worse
# shows up here; count.py --save writes the new numbers.
SAVED = [path.parent for path in sorted((Path(__file__).parent / "answers").glob("*/counts.json"))]


@pytest.mark.parametrize("run", SAVED, ids=lambda run: run.name)
def test_the_app_reads_saved_answers_as_it_did(run):
    from count import saved_counts

    saved = json.loads((run / "counts.json").read_text(encoding="utf-8"))
    assert saved_counts(run) == saved, (
        "The app reads these saved answers in another way now. Look at the difference with "
        f"count.py answers/{run.name} --details. If it is right, run it with --save and say in the pull "
        "request what became better."
    )
