# Third-Party Notices

Kisara combines the upstream browser frontend with a self-hosted FastAPI/OpenCV/Real-ESRGAN
processing stack. The main third-party components are listed below. Always review the exact
license text shipped with each package or release before redistributing a build.

## Frontend

- `@imgly/background-removal` 1.7.0, **AGPL-3.0**. Browser-local ONNX background removal. Model
  and runtime assets are downloaded on first use.
- `onnxruntime-web` 1.21.0, **MIT**. WebGPU/WASM inference runtime.
- `jszip` 3.10.x, **MIT**. Browser-side batch ZIP creation.
- `react` / `react-dom` 19.x, **MIT**.
- `vite` 7.x, **MIT**.
- `typescript` 5.9.x, **Apache-2.0**.

## Backend

- `fastapi` 0.115.x, **MIT**. HTTP API framework.
- `uvicorn` 0.34.x, **BSD-3-Clause**. ASGI server.
- `pydantic` 2.10.x, **MIT**. Request validation and settings models.
- `python-multipart`, **Apache-2.0**. Multipart upload parsing.
- `redis-py` 5.x, **MIT**. Redis client library.
- `rq` 2.1.x, **BSD-3-Clause**. Redis-backed job queue and workers.
- `opencv-python-headless` 4.10.x, **Apache-2.0**. CPU image processing.
- `Pillow` 11.1.x, **MIT-CMU**. Image decoding and encoding.
- `pillow-avif-plugin` 1.4.x, **BSD-2-Clause**. AVIF support for Pillow.
- `numpy` 2.1.x, **BSD-3-Clause**. Array operations.
- `ncnn` Python bindings, **BSD-3-Clause**. NCNN inference.
- `pytest`, **MIT**. Test runner (development only).

## Model conversion (build stage only)

- `onnx` 1.x, **Apache-2.0**. ONNX model loading.
- `onnxsim` (onnx-simplifier), **Apache-2.0**. Static-shape simplification before conversion.
- `onnx2ncnn` from the ncnn source tree, **BSD-3-Clause**. ONNX → NCNN conversion.
- These tools run in discarded Docker build stages; only the converted model files are shipped.

## Upscaling

- `Real-ESRGAN`, **BSD-3-Clause**. Model architecture and official weights.
  <https://github.com/xinntao/Real-ESRGAN>
- `upscayl-ncnn` / `upscayl-bin`, **AGPL-3.0**. Vulkan CLI used to run NCNN upscale models.
  <https://github.com/upscayl/upscayl-ncnn>
- NCNN, **BSD-3-Clause**. Neural-network inference framework.
- Shipped model files:
  - `realesrgan-x2plus` – converted from the official `RealESRGAN_x2plus` weights, **BSD-3-Clause**.
  - `realesrgan-x4plus`, `realesrgan-x4plus-anime`, `realesr-animevideov3-x2/x3/x4` – from the
    official Real-ESRGAN release, **BSD-3-Clause**.
  - `realesr-general-x4v3` – from the Real-ESRGAN/Upscayl custom model collection,
    **BSD-3-Clause**.
- Non-commercial community models (for example Remacri and UltraSharp) are **not** bundled.
  If you add them yourself, their own licenses apply.

## Background removal

- `BiRefNet`, **MIT**. Primary segmentation model.
  <https://github.com/ZhengPeng7/BiRefNet>
- `Acly/BiRefNet-GGUF`, **MIT**. GGUF F16 conversion used by vision.cpp.
  <https://huggingface.co/Acly/BiRefNet-GGUF>
- `vision.cpp`, **MIT**. Vulkan/GGML computer-vision runtime used for BiRefNet.
  <https://github.com/Acly/vision.cpp>
- `ISNet` / `DIS`, **Apache-2.0**. Fallback segmentation model.
  <https://github.com/xuebinqin/DIS>
- `rembg` model distribution, **MIT** (the rembg wrapper; model weights keep their own
  licenses). The `isnet-general-use` ONNX checkpoint is converted to NCNN at build time.

## Infrastructure

- Redis 7 (Alpine image), **RSALv2 / SSPLv1** for current Redis server releases. Check the
  license of the exact `redis:7-alpine` image you deploy.
- Nginx 1.27 (Alpine image), **BSD-2-Clause**.
- Mesa 3D / RADV / lavapipe, **MIT** and other permissive licenses. Provides Vulkan GPU support
  on AMD and software Vulkan for CPU fallback.
- `libavif` / `avifenc`, **BSD-2-Clause**. AVIF encoding fallback in the backend image.
- NVIDIA Container Toolkit and NVIDIA drivers are used at runtime on GPU hosts and are not
  bundled in this repository.

## Upstream attribution

This repository is derived from the upstream Pixora frontend. The project is distributed
under **AGPL-3.0**; see [`LICENSE`](LICENSE). Keep the AGPL notice and corresponding source
available when deploying a modified version as a network service.
