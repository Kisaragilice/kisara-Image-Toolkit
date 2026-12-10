#!/usr/bin/env python3
"""Convert a rembg ONNX matting model into an ncnn param/bin pair.

ncnn has no bundled U^2-Net/ISNet model, so the Docker build converts the
upstream ONNX checkpoint once and bakes the result into the image:

1. upgrade the ONNX opset (rembg models use opset 11, which the simplifier
   cannot constant-fold),
2. run onnx-simplifier with a *static* input shape (the dynamic Resize graph is
   what ``onnx2ncnn`` struggles with),
3. call ``onnx2ncnn`` and patch the dynamic Interp input counts it emits,
4. write a JSON sidecar with the tensor names and exact pre-processing so the
   runtime never has to hard-code per-model details.

The output is validated against the ONNX reference in the backend test suite.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path
from urllib.request import urlretrieve

# rembg pre-processing per model, mirrored from rembg.sessions.*. The size is
# the square the network expects; the mask is resized back to the source later.
MODELS = {
    "isnet-general-use": {
        "size": 1024,
        "mean": [0.485, 0.456, 0.406],
        "std": [1.0, 1.0, 1.0],
    },
    "u2net": {
        "size": 320,
        "mean": [0.485, 0.456, 0.406],
        "std": [0.229, 0.224, 0.225],
    },
    "u2netp": {
        "size": 320,
        "mean": [0.485, 0.456, 0.406],
        "std": [0.229, 0.224, 0.225],
    },
}

DOWNLOADS = "https://github.com/danielgatis/rembg/releases/download/v0.0.0/{model}.onnx"


def _download(model: str, destination: Path) -> None:
    url = DOWNLOADS.format(model=model)
    print(f"downloading {url}", flush=True)
    urlretrieve(url, destination)  # noqa: S310 - fixed, trusted host


def _fix_param(param: Path) -> None:
    """Patch dynamic input counts that onnx2ncnn emits for resize nodes.

    On the ISNet graph every ``Interp`` layer is written as ``-1 1`` because the
    original Resize node had a dynamic shape. After static simplification the
    layer always has exactly one input, so ``-1`` must become ``1`` or ncnn
    refuses to load the graph.
    """
    lines = param.read_text().splitlines()
    fixed: list[str] = []
    for line in lines:
        parts = line.split()
        if len(parts) > 3 and parts[0] == "Interp" and parts[2] == "-1":
            parts[2] = "1"
            line = " ".join(parts)
        fixed.append(line)
    param.write_text("\n".join(fixed) + "\n")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", default="isnet-general-use", choices=sorted(MODELS))
    parser.add_argument("--output-dir", default="/opt/removal/models")
    parser.add_argument("--onnx2ncnn", default="onnx2ncnn")
    parser.add_argument(
        "--source",
        help="Use an existing .onnx file instead of downloading the rembg checkpoint.",
    )
    args = parser.parse_args()

    config = MODELS[args.model]
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    source = Path(args.source) if args.source else output_dir / f"{args.model}.onnx"
    downloaded = not args.source
    if not source.exists():
        _download(args.model, source)

    import onnx
    import onnxsim

    model = onnx.load(str(source))
    if model.opset_import and model.opset_import[0].version < 13:
        from onnx import version_converter

        model = version_converter.convert_version(model, 13)

    input_name = model.graph.input[0].name
    shape = [1, 3, config["size"], config["size"]]
    simplified_model, ok = onnxsim.simplify(
        model, overwrite_input_shapes={input_name: shape}
    )
    if not ok:
        raise SystemExit(f"onnx-simplifier could not simplify {args.model}")

    input_name = simplified_model.graph.input[0].name
    output_name = simplified_model.graph.output[0].name

    simplified_path = output_dir / f"{args.model}.simplified.onnx"
    onnx.save(simplified_model, str(simplified_path))

    param_path = output_dir / f"{args.model}.param"
    bin_path = output_dir / f"{args.model}.bin"
    subprocess.run(
        [args.onnx2ncnn, str(simplified_path), str(param_path), str(bin_path)],
        check=True,
    )
    simplified_path.unlink(missing_ok=True)
    if downloaded:
        # Keep the downloaded ONNX checkpoint out of the final image.
        source.unlink(missing_ok=True)

    _fix_param(param_path)

    meta = {
        "model": args.model,
        "engine": "ncnn",
        "input": input_name,
        "output": output_name,
        "size": config["size"],
        "mean": config["mean"],
        "std": config["std"],
    }
    (output_dir / f"{args.model}.json").write_text(json.dumps(meta, indent=2) + "\n")

    print(
        f"prepared {args.model}: {param_path.name} + {bin_path.name}", flush=True
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
