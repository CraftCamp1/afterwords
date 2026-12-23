"""Temporary: 4 minutes of AMI (English meeting) and FLEURS nb_no (Norwegian), with references. Public data."""
import csv, html, re, tarfile, urllib.request, zipfile
import numpy as np, soundfile as sf
from huggingface_hub import hf_hub_download
S = 240
get = lambda f: hf_hub_download("google/fleurs", f, repo_type="dataset")
rows = {r[1]: r[2] for r in csv.reader(open(get("data/nb_no/test.tsv"), encoding="utf-8"), delimiter="\t", quoting=csv.QUOTE_NONE)}
chunks, refs, total = [], [], 0
with tarfile.open(get("data/nb_no/audio/test.tar.gz")) as t:
    for m in t:
        name = m.name.split("/")[-1]
        if name not in rows or total >= S: continue
        x, r = sf.read(t.extractfile(m), dtype="float32"); assert r == 16000
        chunks += [x, np.zeros(8000, "float32")]; refs.append(rows[name]); total += len(x) / r + .5
sf.write("no.wav", np.concatenate(chunks), 16000); open("no.txt", "w", encoding="utf-8").write(" ".join(refs))
print(len(refs), "no clips", total)
