#!/usr/bin/env python3
"""Convert the Real-ESRGAN x2 checkpoint to ncnn for the upscale worker.

Real-ESRGAN ships an official 4x NCNN model, but no 2x photo model. The
``RealESRGAN_x2plus`` network is the right model for 2x output: it reconstructs
half the pixels of a 4x pass, which cuts inference time and VRAM by roughly 4x.
The upstream ONNX graph has dynamic ``Shape``/``Reshape`` nodes that the ncnn
converter cannot express, so this script:

1. downloads the ONNX checkpoint,
2. simplifies it with a static 256x256 input (the tiling shape),
3. runs ``onnx2ncnn``,
4. renames the input blob to ``data`` (the name the upscale CLI looks for).

The result is validated by the upscale test suite. The source checkpoint is
pinned by SHA-256 so a changed upstream repository cannot silently alter the
shipped model.
"""

from __future__ import annotations

import argparse
import hashlib
import subprocess
import sys
import urllib.request
from pathlib import Path

import onnx
from onnxsim import simplify

MODEL_URL = (
    "https://huggingface.co/skillsafe-ai/realesrgan-x2plus/resolve/main/model.onnx"
)
MODEL_SHA256 = "7eb5e9eb507df603c0c04b49b23c86a362e0a01575bfbbac891d970f9c331888"


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _rename_input(param: Path) -> None:
    lines = param.read_text().splitlines()
    if not lines or lines[0] != "7767517":
        raise SystemExit(f"{param} is not an ncnn param file")
    renamed: list[str] = []
    for index, line in enumerate(lines):
        tokens = line.split()
        if index < 2 or not tokens:
            renamed.append(line)
            continue
        if tokens[0] == "Input":
            tokens[-1] = "data"
        else:
            tokens = ["data" if token == "input" else token for token in tokens]
        renamed.append(" ".join(tokens))
    text = "\n".join(renamed) + "\n"
    for unsupported in ("MemoryData", "Shape", "Cast"):
        if f" {unsupported} " in f" {text} ":
            raise SystemExit(f"converted model still contains unsupported {unsupported}")
    param.write_text(text)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--onnx2ncnn", default="/usr/local/bin/onnx2ncnn")
    args = parser.parse_args()

    output_dir = args.output_dir
    output_dir.mkdir(parents=True, exist_ok=True)
    onnx_path = output_dir / "realesrgan-x2plus.onnx"
    static_path = output_dir / "realesrgan-x2plus-static.onnx"
    param = output_dir / "realesrgan-x2plus.param"
    binary = output_dir / "realesrgan-x2plus.bin"

    print(f"Downloading {MODEL_URL}", flush=True)
    urllib.request.urlretrieve(MODEL_URL, onnx_path)
    actual = _sha256(onnx_path)
    if actual != MODEL_SHA256:
        raise SystemExit(
            f"ONNX checksum mismatch: expected {MODEL_SHA256}, got {actual}"
        )

    model = onnx.load(onnx_path)
    simplified, ok = simplify(
        model,
        overwrite_input_shapes={"input": [1, 3, 256, 256]},
        dynamic_input_shape=False,
    )
    if not ok:
        raise SystemExit("ONNX simplification failed")
    onnx.save(simplified, static_path)
    print(f"Simplified ONNX: {static_path}", flush=True)

    subprocess.run(
        [args.onnx2ncnn, str(static_path), str(param), str(binary)], check=True
    )
    _rename_input(param)
    onnx_path.unlink(missing_ok=True)
    static_path.unlink(missing_ok=True)

    if not param.is_file() or not binary.is_file():
        raise SystemExit("onnx2ncnn did not produce the expected files")
    print(f"Wrote {param.name} ({param.stat().st_size} bytes)", flush=True)
    print(f"Wrote {binary.name} ({binary.stat().st_size} bytes)", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
