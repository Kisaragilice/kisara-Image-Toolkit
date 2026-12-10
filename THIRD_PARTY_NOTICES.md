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
- `rembg` 2.0.x, **MIT**. Background-removal inference pipeline.
- `onnxruntime` 1.20.x, **MIT**. CPU/ROCm/CUDA ONNX inference runtime.
- `U^2-Net` (`u2netp` checkpoint), **Apache-2.0**. Salient-object segmentation model used by
  server-side background removal. The checkpoint is baked into the backend image at build time.
- `pytest`, **MIT**. Test runner (development only).

## Infrastructure

- Redis 7 (Alpine image), **RSALv2 / SSPLv1** for current Redis server releases. Check the
  license of the exact `redis:7-alpine` image you deploy.
- Nginx 1.27 (Alpine image), **BSD-2-Clause**.
- Mesa 3D / lavapipe, **MIT** and other permissive licenses. Provides software Vulkan for CPU
  fallback.
- `libavif` / `avifenc`, **BSD-2-Clause**. AVIF encoding fallback in the backend image.
- NVIDIA Container Toolkit and NVIDIA drivers are used at runtime on GPU hosts and are not
  bundled in this repository.

## Real-ESRGAN

- `Real-ESRGAN` and the bundled `realesrgan-ncnn-vulkan` release, **BSD-3-Clause** (see the
  upstream repository and release files for the authoritative text).
- The official release archive is downloaded during the backend image build from
  <https://github.com/xinntao/Real-ESRGAN/releases>. It is not committed to this repository.
- Model files are stored in the `realesrgan_models` Docker volume and are reused between
  container rebuilds.

## Upstream Attribution

This repository is derived from the upstream Pixora frontend. The project is distributed
under **AGPL-3.0**; see [`LICENSE`](LICENSE). Keep the AGPL notice and corresponding source
available when deploying a modified version as a network service.
