"""Time one transcription setup on one audio file and append the result to results.jsonl.

  uv run python bench.py fw large-v3-turbo data/en_10min.wav --lang en
  uv run python bench.py fw large-v3-turbo data/en_10min.wav --lang en --batch 8
  uv run python bench.py ov OpenVINO/whisper-large-v3-turbo-int8-ov data/en_10min.wav --device GPU
"""
import argparse
import json
import re
import time
from pathlib import Path

import jiwer
import soundfile as sf

HERE = Path(__file__).parent


def normalize(text: str) -> str:
    text = text.lower().replace("-", " ")
    text = re.sub(r"[^\w\s']", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def run_fw(args, audio_path):
    from faster_whisper import BatchedInferencePipeline, WhisperModel

    t0 = time.perf_counter()
    model = WhisperModel(args.model, device="cpu", compute_type=args.compute, cpu_threads=args.threads)
    load_s = time.perf_counter() - t0
    # numpy input: faster-whisper 1.2.1's file decoding breaks with the current PyAV
    audio, rate = sf.read(audio_path, dtype="float32")
    assert rate == 16000 and audio.ndim == 1
    kwargs = dict(language=args.lang, beam_size=args.beam, vad_filter=True)
    t0 = time.perf_counter()
    if args.batch > 1:
        segments, info = BatchedInferencePipeline(model).transcribe(audio, batch_size=args.batch, **kwargs)
    else:
        segments, info = model.transcribe(audio, **kwargs)
    text = " ".join(s.text.strip() for s in segments)
    return text, load_s, time.perf_counter() - t0, info.language


def run_ov(args, audio_path):
    import openvino_genai
    from huggingface_hub import snapshot_download

    path = snapshot_download(args.model)
    audio, rate = sf.read(audio_path, dtype="float32")
    assert rate == 16000 and audio.ndim == 1
    t0 = time.perf_counter()
    pipe = openvino_genai.WhisperPipeline(path, args.device)
    load_s = time.perf_counter() - t0
    kwargs = {"language": f"<|{args.lang}|>"} if args.lang else {}
    t0 = time.perf_counter()
    result = pipe.generate(audio, task="transcribe", return_timestamps=True, **kwargs)
    return str(result), load_s, time.perf_counter() - t0, args.lang


def main():
    p = argparse.ArgumentParser()
    p.add_argument("backend", choices=["fw", "ov"])
    p.add_argument("model")
    p.add_argument("audio", type=Path)
    p.add_argument("--lang")
    p.add_argument("--compute", default="int8")
    p.add_argument("--threads", type=int, default=0)
    p.add_argument("--beam", type=int, default=5)
    p.add_argument("--batch", type=int, default=1)
    p.add_argument("--device", default="CPU")
    p.add_argument("--label")
    args = p.parse_args()

    audio_s = sf.info(args.audio).duration
    text, load_s, run_s, language = (run_fw if args.backend == "fw" else run_ov)(args, args.audio)

    ref_path = args.audio.with_suffix(".ref.txt")
    wer = None
    if ref_path.exists():
        wer = round(jiwer.wer(normalize(ref_path.read_text(encoding="utf-8")), normalize(text)), 4)

    label = args.label or f"{args.backend}:{args.model}:{args.device if args.backend == 'ov' else args.compute}:b{args.batch}:t{args.threads}"
    out = HERE / "out"
    out.mkdir(exist_ok=True)
    (out / f"{re.sub(r'[^\w.-]', '_', label)}__{args.audio.stem}.txt").write_text(text, encoding="utf-8")
    row = {
        "label": label,
        "audio": args.audio.name,
        "audio_s": round(audio_s, 1),
        "load_s": round(load_s, 1),
        "run_s": round(run_s, 1),
        "speed_x": round(audio_s / run_s, 2),
        "wer": wer,
        "language": language,
    }
    with open(HERE / "results.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(row) + "\n")
    print(json.dumps(row))


if __name__ == "__main__":
    main()
