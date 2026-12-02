# Whisper calls Norwegian "no"; NB-Whisper and Nynorsk detection can answer "nb" or "nn".
_ALIASES = {"nb": "no", "nn": "no"}


def normalize_language(code: str) -> str:
    code = code.strip().lower()
    return _ALIASES.get(code, code)
