# Third-party notices

Parts made by others that the app uses for voice detection and speaker labels. Python packages are
installed from PyPI by `uv sync`. The voice detection model ships with the app; the speaker label
model files are downloaded at first use and are not distributed with the app.

## Voice detection (OpenVINO transcriber)

| Name | Source | Licence | How it reaches the PC |
| --- | --- | --- | --- |
| Silero VAD v6, ONNX conversion by faster-whisper (`service/src/meetingnotes/assets/silero_vad_v6.onnx`, 1,245,151 bytes, SHA-256 `4cbf549b8326f60f80f2536d9eefeb450a9abe83365a098031c89719f1be17d2`) | Copied from the `faster_whisper/assets` folder of faster-whisper 1.2.1 (https://github.com/SYSTRAN/faster-whisper); the model is Silero VAD (https://github.com/snakers4/silero-vad) | MIT (Silero VAD: Copyright (c) 2020-present Silero Team; faster-whisper: Copyright (c) 2023 SYSTRAN) | Shipped inside the package |
| The speech stretch logic in `service/src/meetingnotes/core/speech_timestamps.py`, ported from faster-whisper 1.2.1 `faster_whisper/vad.py`, which adapts silero-vad's `get_speech_timestamps` | https://github.com/SYSTRAN/faster-whisper, https://github.com/snakers4/silero-vad | MIT (as above) | Part of the app's code |

The MIT licence asks that its copyright and permission notice go with copies and substantial
portions: an installer or other distribution must include the MIT licence text with both copyright
lines above.

## Speaker labels

| Name | Source | Licence | How it reaches the PC |
| --- | --- | --- | --- |
| sherpa-onnx 2.0.3 and sherpa-onnx-core 2.0.3 (includes an ONNX Runtime build) | https://github.com/k2-fsa/sherpa-onnx | Apache-2.0 (package metadata and the repository's LICENSE); ONNX Runtime is MIT | Installed from PyPI by `uv sync` |
| pyannote segmentation 3.0, ONNX conversion by sherpa-onnx (`sherpa-onnx-pyannote-segmentation-3-0.tar.bz2`, `model.onnx` and `LICENSE` kept) | https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-segmentation-models, converted from https://huggingface.co/pyannote/segmentation-3.0 | MIT (the LICENSE file inside the archive, kept next to the model as `pyannote-segmentation-3-0-LICENSE.txt`; the original model card also says MIT) | Downloaded at first use, not distributed with the app |
| 3D-Speaker ERes2Net speaker verification, English VoxCeleb (`3dspeaker_speech_eres2net_sv_en_voxceleb_16k.onnx`) | https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-recongition-models, converted from ModelScope `iic/speech_eres2net_sv_en_voxceleb_16k` (project: https://github.com/modelscope/3D-Speaker) | Apache-2.0, as given for the original model by ModelScope (`"License": "Apache License 2.0"` at https://www.modelscope.cn/api/v1/models/iic/speech_eres2net_sv_en_voxceleb_16k) and for the 3D-Speaker project. The sherpa-onnx release says each model keeps the licence of its source and ships no licence file with this one | Downloaded at first use, not distributed with the app |

The optional `pyannote` backend (the `speakers` extra) downloads its pipeline from Hugging Face under
the terms the person accepts there.
