"""The languages of meetings, by the codes that the speech model gives them."""

import re
import unicodedata

# Whisper calls Norwegian "no"; NB-Whisper and Nynorsk detection can answer "nb" or "nn".
_ALIASES = {"nb": "no", "nn": "no"}
# The code, the name in English, and how the name starts in the languages next to it, for finding it in the
# instructions that people write themselves. Bokmål and Nynorsk can be asked for too. Without accents.
_LANGUAGES = """
af Afrikaans | am Amharic | ar Arabic arabisk arabe | as Assamese | az Azerbaijani | ba Bashkir
be Belarusian | bg Bulgarian bulgarsk | bn Bengali | bo Tibetan | br Breton | bs Bosnian bosnisk
ca Catalan katalansk | cs Czech tsjekkisk tjeckisk tjekkisk tschechisch cesky | cy Welsh
da Danish dansk danisch danois deens danes | de German tysk deutsch allemand duits aleman tedesco niemieck
el Greek gresk grekisk graesk griechisch grec grieks | es Spanish spansk spanisch espagnol spaans espanol
en English engelsk englisch anglais engels ingles angielsk englan anglick engleski ingiliz
et Estonian estisk estlandsk estnisch eesti | eu Basque baskisk | fa Persian persisk farsi
fi Finnish finsk finnisch finnois suome suomi | fo Faroese færøysk færøsk faroysk
fr French fransk franzosisch francais frans frances francuski | gl Galician | gu Gujarati | ha Hausa
haw Hawaiian | he Hebrew hebraisk | hi Hindi | hr Croatian kroatisk kroatisch hrvatsk | ht Haitian haitisk
hu Hungarian ungarsk ungersk ungarisch magyar | hy Armenian armensk | id Indonesian indonesisk
is Icelandic islandsk islandisch islensk | it Italian italien | ja Japanese japansk japanisch japonais
jw Javanese | ka Georgian georgisk | kk Kazakh | km Khmer | kn Kannada | ko Korean koreansk koreanisch
la Latin | lb Luxembourgish luxemburg | ln Lingala | lo Lao | lt Lithuanian litauisk litauisch lietuvi
lv Latvian latvisk lettisk lettisch latvie | mg Malagasy | mi Maori | mk Macedonian makedonsk
ml Malayalam | mn Mongolian | mr Marathi | ms Malay | mt Maltese maltesisk | my Burmese burmesisk
ne Nepali | nl Dutch nederland niederlandisch neerlandais hollandsk hollandisch olandese holandes
no Norwegian norsk norwegisch norvegien noors noruego norvegese norwesk | nb Bokmål | nn Nynorsk
oc Occitan | pa Punjabi | pl Polish polsk polnisch polonais pools polaco polacco | ps Pashto
pt Portuguese portugisisk portugiesisch portugues portugais | ro Romanian rumensk rumænsk rumansk rumanisch
ru Russian russisk rysk russisch russe | sa Sanskrit | sd Sindhi | si Sinhala
sk Slovak slovakisk slowakisch | sl Slovenian slovensk slowenisch | sn Shona | so Somali
sq Albanian albansk albanisch shqip | sr Serbian serbisk serbisch srpski | su Sundanese
sv Swedish svensk schwedisch suedois zweeds sueco svedese szwedzk ruotsi | sw Swahili | ta Tamil
te Telugu | tg Tajik | th Thai | tk Turkmen | tl Tagalog filipino
tr Turkish tyrkisk turkisk turkisch turc turks turkce | tt Tatar | uk Ukrainian ukrainsk ukrainisch
ur Urdu | uz Uzbek | vi Vietnamese vietnames | yi Yiddish | yo Yoruba | yue Cantonese kantonesisk
zh Chinese kinesisk chinesisch chinois mandarin | ku Kurdish kurdisk kurmanji sorani | se Sami samisk
ti Tigrinya
"""


def _plain(text: str) -> str:
    """The text in small letters and without accents, which people leave out: "Francais"."""
    return "".join(c for c in unicodedata.normalize("NFKD", text.casefold()) if not unicodedata.combining(c))


_WORDS = {code: words for code, *words in (line.split() for line in re.split(r"[|\n]", _LANGUAGES) if line)}
_NAMED = {code: re.compile(rf"\b(?:{'|'.join(map(_plain, words))})") for code, words in _WORDS.items()}


def normalize_language(code: str) -> str:
    code = code.strip().lower()
    return _ALIASES.get(code, code)


def language_name(code: str) -> str:
    """The language's name in English, for a request to an engine."""
    code = normalize_language(code)
    return _WORDS[code][0] if code in _WORDS else f'the language with the code "{code}"'


def names_another_language(instructions: str, code: str) -> bool:
    """Whether the instructions name a language that is not this one, as in "Write in English"."""
    text, own = _plain(instructions), normalize_language(code)
    return any(named.search(text) for other, named in _NAMED.items() if other != own)
