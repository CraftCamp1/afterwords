# Whisper calls Norwegian "no"; NB-Whisper and Nynorsk detection can answer "nb" or "nn".
_ALIASES = {"nb": "no", "nn": "no"}
_NAMES = {"da": "Danish", "de": "German", "en": "English", "no": "Norwegian", "sv": "Swedish"}


def normalize_language(code: str) -> str:
    code = code.strip().lower()
    return _ALIASES.get(code, code)


def language_name(code: str) -> str:
    """The language's name in English, for a request to an engine."""
    return _NAMES.get(code, f'the language with the code "{code}"')
