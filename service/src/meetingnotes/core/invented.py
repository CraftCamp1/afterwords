"""Lines the speech model is known to invent. It learned from subtitled films, so in silence or at the end
of a recording it can write a subtitler's credit that nobody said."""

import re

_NAME = r"[A-ZÆØÅ][\w.'-]+"
_CREDITS = (
    # A whole line with a full name, as in "Teksting av Nicolai Winther": "Teksting av møtet" is speech.
    re.compile(rf"(?:Teksting|Undertekster|Undertekstet|Undertekst|Tekstet) av (?:{_NAME}\s?){{2,4}}"),
    re.compile(r"(?:undertekster|teksting|subtitles) (?:av|af|by) (?:the )?amara\.org\b.*", re.IGNORECASE),
)


def is_invented_credit(text: str) -> bool:
    line = text.strip().rstrip(".!")
    return any(pattern.fullmatch(line) for pattern in _CREDITS)
