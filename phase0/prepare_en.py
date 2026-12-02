"""Cut the first 10 minutes of the AMI meeting ES2004a and build its reference text."""
import html
import re
import zipfile
from pathlib import Path

import soundfile as sf

DATA = Path(__file__).parent / "data"
SECONDS = 600

audio, rate = sf.read(DATA / "ES2004a.Mix-Headset.wav", frames=SECONDS * 16000)
sf.write(DATA / "en_10min.wav", audio, rate)

words = []
with zipfile.ZipFile(DATA / "ami_public_manual_1.6.2.zip") as z:
    for name in z.namelist():
        if "words/ES2004a." not in name:
            continue
        xml = z.read(name).decode("iso-8859-1")
        for attrs, text in re.findall(r"<w ([^>]*)>([^<]*)</w>", xml):
            start = re.search(r'starttime="([\d.]+)"', attrs)
            if not start or 'punc="true"' in attrs:
                continue
            if float(start.group(1)) < SECONDS:
                words.append((float(start.group(1)), html.unescape(text)))

words.sort()
(DATA / "en_10min.ref.txt").write_text(" ".join(w for _, w in words), encoding="utf-8")
print(len(words), "reference words")
