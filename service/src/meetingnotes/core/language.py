import re

# Whisper calls Norwegian "no"; NB-Whisper and Nynorsk detection can answer "nb" or "nn".
_ALIASES = {"nb": "no", "nn": "no"}
_NAMES = {"da": "Danish", "de": "German", "en": "English", "no": "Norwegian", "sv": "Swedish"}
# How the languages that people may ask for start, in their own instructions: in English, the Scandinavian
# languages, German, French, Dutch and the language itself.
_STEMS = """
english engelsk englisch anglais engels norwegian norsk norwegisch norvégien noors bokmål nynorsk swedish
svensk schwedisch suédois zweeds danish dansk dänisch danois deens german tysk deutsch allemand duits
french fransk französisch français frans dutch nederland nederländsk niederländisch néerlandais hollandsk
holländsk spanish spansk spanisch espagnol spaans español italian italien polish polsk polnisch polski
portuguese portugisisk portugiesisch português finnish finsk finnisch suomi suomeksi icelandic islandsk
isländsk isländisch íslensk faroese færøysk sami samisk ukrainian ukrainsk ukrainisch russian russisk
rysk russisch lithuanian litauisk latvian latvisk estonian estisk romanian rumensk czech tsjekkisk
hungarian ungarsk greek gresk turkish tyrkisk arabic arabisk persian somali tigrinya chinese kinesisk
japanese japansk hindi urdu
"""
_NAMED = re.compile(rf"\b(?:{'|'.join(_STEMS.split())})", re.IGNORECASE)


def normalize_language(code: str) -> str:
    code = code.strip().lower()
    return _ALIASES.get(code, code)


def names_a_language(instructions: str) -> bool:
    """Whether the instructions mention a language by its name, as in "Write in English"."""
    return _NAMED.search(instructions) is not None


def language_name(code: str) -> str:
    """The language's name in English, for a request to an engine."""
    return _NAMES.get(code, f'the language with the code "{code}"')
