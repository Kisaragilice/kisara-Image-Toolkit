# Kisara Image Toolkit

> **Browser-fast editing. Self-hosted CPU/GPU processing. Real AI upscaling.**
> **Editing cepat di browser. Pemrosesan CPU/GPU milik sendiri. AI upscaling asli.**

Kisara is a self-hosted image toolkit built on the upstream Pixora frontend. Lightweight
editing (crop, rotate, flip, brightness, contrast, preview, before/after comparison) stays in
the browser. Heavy work (compress, resize, convert, OpenCV filters, Real-ESRGAN NCNN Vulkan
upscaling and BiRefNet/ISNet background removal) runs on your own FastAPI + RQ server.

Kisara adalah image toolkit self-hosted yang dibangun dari frontend Pixora upstream. Editing
ringan tetap berjalan di browser. Pekerjaan berat (termasuk AI background removal) dijalankan
di server FastAPI + RQ milikmu sendiri.

- [English](#english)
- [Bahasa Indonesia](#bahasa-indonesia)

---

## English

### What Kisara is

Kisara is not a cloud image editor and it is not a wrapper around a third-party API. It is a
complete, self-hosted pipeline:

- the browser handles interactive editing and previews without uploading every keystroke;
- the server handles deterministic CPU work with OpenCV/Pillow;
- a GPU worker runs real neural networks (Real-ESRGAN and BiRefNet/ISNet) through Vulkan;
- Redis/RQ provides a durable job queue, progress reporting and cancellation;
- temporary uploads and results are deleted automatically.

There are **no mock buttons** and **no fake upscaler**. Auto mode runs the native Real-ESRGAN
`x2plus` model for 2x and `x4plus` for 4x, so a 2x request does not compute a 4x image only to
throw three quarters of it away. The conservative 2x output gets a mild unsharp mask
(`UPSCALER_SHARPEN=0.3`) to restore perceived detail without obvious halos.

### What is included

| Area | Tools | Where it runs |
| --- | --- | --- |
| Browser editing | Crop, rotate, flip, brightness, contrast, saturation, exposure, hue, temperature, blur, grayscale, sepia, invert, pixelate, vignette | Browser Canvas / Web Worker |
| Server CPU | Compress, resize, convert, grayscale, histogram equalize (CLAHE), denoise (non-local means), threshold (Otsu/fixed/adaptive), sharpen (unsharp mask) | FastAPI + RQ `cpu` worker, OpenCV + Pillow |
| Server AI background removal | Transparent PNG/WebP cutouts with guided-filter edge refinement, boundary detail pass, despeckle, hole-fill and edge colour decontamination | RQ `gpu` worker, BiRefNet full via vision.cpp Vulkan (ISNet NCNN fallback) |
| Server GPU | Real-ESRGAN NCNN Vulkan 2x / 4x upscaling | RQ `gpu` worker, `upscayl-bin` |
| Browser AI (offline/private use) | Local colour cutout and on-device AI cutout (`@imgly/background-removal`) | Browser WebGPU/WASM |
| Workflow | Drag and drop, paste, multi-image queue, batch ZIP, before/after slider, dark/light theme, progress and cancel, temporary files | Browser + server |

### Technology stack

Kisara is a TypeScript/React frontend, a Python/FastAPI backend and a Vulkan/NCNN inference
worker. There is no database and no third-party image API: Redis stores queue metadata, while
uploads and results live on the local filesystem.

```text
Browser: React 19 + TypeScript 5.9 + Vite 7
         Canvas 2D / Web Workers / Service Worker (PWA)
         @imgly/background-removal (WebGPU/WASM) for local cutout
   │
   │  multipart /api requests + JSON polling
   ▼
Nginx 1.27 (static frontend + reverse proxy)
   │
   ▼
FastAPI 0.115 (Python 3.12) ── Redis 7 / RQ 2.1
   ├── worker-cpu: OpenCV 4.10 + Pillow 11 + NumPy 2.1
   └── worker-gpu: upscayl-bin / NCNN + Vulkan
                   vision.cpp / ggml + BiRefNet GGUF
```

#### Languages and runtimes

| Layer | Language / runtime | Notes |
| --- | --- | --- |
| Frontend | TypeScript 5.9 + TSX, CSS, HTML | React 19, built by Vite 7 |
| Backend | Python 3.12 | FastAPI, RQ workers, Pillow/OpenCV |
| Native model tooling | C++ | ncnn `onnx2ncnn`, built from source in a discarded build stage |
| Scripts / deployment | POSIX shell, Dockerfile, YAML | Worker entrypoints, Compose, `.env` |

#### Frontend stack

| Technology | Version | Role |
| --- | --- | --- |
| React / React DOM | 19.x | UI and workspace |
| TypeScript | 5.9.x | Type-safe application code |
| Vite | 7.x | Dev server and production build |
| Canvas 2D API | browser | Crop, rotate, flip, filters and previews |
| Web Workers | browser | Off-main-thread processing |
| Service Worker / PWA | browser | Installable shell and offline browser editing |
| `@imgly/background-removal` | 1.7.x | On-device AI cutout |
| `onnxruntime-web` | 1.21.x | WebGPU/WASM runtime for the local model |
| JSZip | 3.10.x | Browser-side batch ZIP |
| Vitest | 3.2.x | Unit tests |
| Playwright | 1.62.x | End-to-end tests |
| ESLint | 9.33.x | Linting |

The UI uses hand-written CSS (dark/light theme), not a component framework. Server calls use
the browser `fetch` API against the same origin.

#### Backend stack

| Technology | Version | Role |
| --- | --- | --- |
| Python | 3.12 | Runtime |
| FastAPI | 0.115.6 | REST API, validation, OpenAPI docs |
| Uvicorn | 0.34.0 | ASGI server |
| Pydantic | 2.10.5 | Request/settings schemas |
| RQ | 2.1.0 | Redis-backed job queue and workers |
| redis-py | 5.2.1 | Redis client |
| python-multipart | 0.0.20 | Upload parsing |
| Pillow | 11.1.0 | Image decode/encode |
| pillow-avif-plugin | 1.4.6 | AVIF support |
| OpenCV headless | 4.10.0.84 | CPU filters, resize, denoise, sharpening |
| NumPy | 2.1.3 | Array and mask operations |
| ncnn Python bindings | 1.0.20261020 | ISNet NCNN fallback inference |
| pytest / httpx | 8.3.4 / 0.28.1 | Backend tests (development) |

The API is REST/JSON over multipart uploads. FastAPI exposes interactive OpenAPI documentation
at `/api/docs`.

#### GPU and inference stack

| Technology | Role |
| --- | --- |
| Vulkan 1.1+ | GPU API used by both upscaling and background removal |
| NCNN | Neural-network inference framework |
| `upscayl-bin` (20251207-174704) | Vulkan CLI that runs Real-ESRGAN NCNN models |
| Real-ESRGAN | 2x/4x super-resolution model family |
| `vision.cpp` 0.3.0 + ggml | Vulkan runtime for BiRefNet GGUF |
| BiRefNet F16 GGUF | Primary background-removal network |
| ISNet NCNN | Background-removal fallback |
| Mesa RADV | AMD Vulkan driver in the container |
| Mesa lavapipe | Software Vulkan fallback (CPU) |
| NVIDIA Vulkan driver | NVIDIA GPU path (no CUDA required) |
| libavif / `avifenc` | AVIF encoding fallback |

#### Infrastructure

| Component | Version | Role |
| --- | --- | --- |
| Docker Engine + Compose | 24+ / v2 | Deployment |
| Nginx | 1.27 Alpine | Static frontend and `/api` reverse proxy |
| Redis | 7 Alpine | Queue broker and job metadata |
| Node.js | 22 Alpine (build only) | Frontend build stage |
| Python base image | 3.12 slim-bookworm | Backend runtime |
| Debian build image | bookworm-slim | CMake/g++ build of `onnx2ncnn` |

Storage is intentionally simple: Redis holds job state and the local `kisara_data` volume holds
temporary uploads/results. There is no SQL database, no object storage and no external service
call during normal processing.

### How it works

#### Request lifecycle

```text
User edits an image in the browser
        │
        │  server tool selected → render a temporary lossless PNG
        ▼
POST /api/jobs (file + tool + JSON options)
        │
        ▼
FastAPI validates the decoded image, size, pixels and options
        │
        ├── stores the upload in /data/uploads/<job-id>.<ext>
        └── enqueues an RQ job on the `cpu` or `gpu` queue
        │
        ▼
Redis/RQ → worker picks the job and writes progress/stage to Redis metadata
        │
        ├── worker-cpu  → OpenCV / Pillow processor
        └── worker-gpu  → Real-ESRGAN / BiRefNet processor
        │
        ▼
Result written to /data/results/<job-id>.*
        │
        ▼
Browser polls GET /api/jobs/{id}, then downloads GET /api/jobs/{id}/result
        │
        ▼
The same result URL is used for the preview and for the download button
```

The API returns `202 Accepted` with a job ID. The browser polls the job state, shows the stage
and percentage, and downloads the result only after the job succeeds. A cancellation request
sets a flag that the worker checks between steps and while a subprocess is running.

#### Browser pipeline

The browser keeps the original image in memory as an object URL. Crop, rotate, flip, brightness,
contrast and previews are rendered on a canvas, so they do not need a round trip to the server.
When a server tool is selected, the browser renders a temporary lossless PNG of the current
edit and uploads that file. This guarantees that server output matches what the user sees in the
preview, including crop and rotation. The downloaded result is kept as a blob and both the
preview and the download button use that same blob/URL.

#### CPU pipeline

`worker-cpu` runs deterministic image operations with OpenCV and Pillow:

- compress / convert / resize;
- grayscale, CLAHE equalization, non-local-means denoise, Otsu/fixed/adaptive threshold;
- unsharp-mask sharpen;
- image validation and metadata-free encoding.

CPU jobs have their own queue and timeout (`CPU_JOB_TIMEOUT_SECONDS`, default 600 seconds).

#### AI upscale pipeline

1. The requested scale is `2` or `4`. `REALESRGAN_MODEL=auto` resolves to
   `realesrgan-x2plus` for 2x and `realesrgan-x4plus` for 4x.
2. The input is normalized (EXIF orientation removed, converted to RGB/RGBA, saved as PNG) and
   checked against `UPSCALER_MAX_INPUT_PIXELS` and `UPSCALER_MAX_INPUT_SIDE`.
3. The output pixel count is checked against `UPSCALER_MAX_OUTPUT_PIXELS` (default 64 MP).
4. `upscayl-bin` runs with:
   - `-z <model native scale>` (2 or 4);
   - `-s <requested output scale>` (2 or 4);
   - `-t <tile>` (default 384);
   - `-g <Vulkan device index>`;
   - `-j 2:4:2` (load:process:save threads).
5. Tile candidates are `[384, 256, 128, 64]` (clamped by `REALESRGAN_MAX_TILE`). A larger
   request such as 512 is clamped to 384 before inference.
6. After each attempt the raw output is checked for a blank/near-uniform image. A failed
   Vulkan submission or blank result is treated as a tile failure and the next smaller tile is
   tried.
7. If every GPU tile fails and `UPSCALER_CPU_FALLBACK=true`, the same network runs through Mesa
   lavapipe (Vulkan CPU). This is still real neural inference, only much slower.
8. The 2x result gets a mild unsharp mask (`UPSCALER_SHARPEN`, default 0.3). 4x output is left
   untouched. When the output is already a lossless PNG at the exact target size, the file is
   moved directly instead of being decoded and re-encoded.
9. The result metadata records the actual model, device (`gpu-vulkan` / `cpu-vulkan`), tile,
   sharpen amount and elapsed time.

Why the tile cap matters: on some AMD/RADV cards, including the RX 6600 XT, a 512px tile can
produce `vkQueueSubmit failed` or a blank image even though the CLI exits with code 0. The
worker caps tiles at 384, retries smaller tiles and detects blank output, so a bad tile no
longer silently returns a white file.

#### Background removal pipeline

- On a hardware Vulkan GPU, the primary engine is **BiRefNet full** in F16 GGUF format through
  the bundled `vision.cpp` runtime (`vision-cli`). It gives cleaner hair and fewer halos than
  ISNet.
- If BiRefNet fails, or no hardware Vulkan device is available, the job falls back to
  **ISNet general use** through NCNN. ISNet is converted from ONNX to NCNN at build time and
  runs on the Vulkan GPU when possible, otherwise on the CPU.
- The mask is post-processed before encoding:
  - a guided filter aligns the alpha edge with the original RGB edges;
  - corrections are limited to a narrow band around the boundary, so background bokeh cannot
    survive as a translucent haze;
  - small foreground specks are removed and small enclosed holes are filled;
  - very dark images get an extra autocontrast + CLAHE pass used only for segmentation;
  - for large images, the network is re-run on native-resolution crops that overlap the mask
    boundary, and the results are merged with a per-pixel max (detail pass);
  - semi-transparent edge pixels are colour-decontaminated so the cutout does not show a
    background-coloured fringe.
- Output is transparent PNG or WebP with an alpha channel.

#### Queues, storage and cleanup

- `redis` is the RQ broker. The frontend never talks to Redis directly.
- `worker-cpu` consumes the `cpu` queue; `worker-gpu` consumes the `gpu` queue.
- One GPU worker processes one AI job at a time (RQ concurrency `1`). Increase concurrency only
  if the GPU has enough VRAM for parallel inference.
- `kisara_data` stores temporary uploads and results. A cleanup loop removes expired files.
- `realesrgan_models` stores the NCNN upscaler models. The worker seeds missing model files on
  startup but never overwrites user-managed files.
- Background-removal models are baked into the backend image (`/opt/removal/models` and
  `/opt/visioncpp`), so requests never download a model.

### Models used

| Purpose | Model | Format / runtime | Size | License | Source | Default |
| --- | --- | --- | ---: | --- | --- | --- |
| 2x upscale | `realesrgan-x2plus` | NCNN `.param` + `.bin`, `upscayl-bin` Vulkan | ~64 MB | BSD-3-Clause | RealESRGAN_x2plus weights, converted at build time | Yes, auto 2x |
| 4x upscale | `realesrgan-x4plus` | NCNN, `upscayl-bin` Vulkan | ~32 MB | BSD-3-Clause | Official Real-ESRGAN release | Yes, auto 4x |
| Fast 4x | `realesr-general-x4v3` | NCNN compact, `upscayl-bin` Vulkan | ~2.4 MB | BSD-3-Clause | Real-ESRGAN / Upscayl custom models | Optional |
| Anime/video 2x/3x/4x | `realesr-animevideov3-x2/x3/x4` | NCNN, `upscayl-bin` Vulkan | ~1.2 MB each | BSD-3-Clause | Official Real-ESRGAN release | Optional |
| Anime 4x | `realesrgan-x4plus-anime` | NCNN, `upscayl-bin` Vulkan | ~8.6 MB | BSD-3-Clause | Official Real-ESRGAN release | Optional |
| Background removal | `BiRefNet-F16.gguf` | GGUF F16, `vision.cpp` Vulkan | ~420 MB | MIT | `ZhengPeng7/BiRefNet`, `Acly/BiRefNet-GGUF` | Yes, primary |
| Background removal fallback | `isnet-general-use` | NCNN, CPU or Vulkan | ~168 MB | Apache-2.0 | `xuebinqin/DIS` via rembg | Yes, fallback |
| Browser local cutout | `@imgly/background-removal` | ONNX WebGPU/WASM | downloaded on first use | AGPL-3.0 | `@imgly` | Optional, on-device |

Notes:

- All Real-ESRGAN models shipped by default are BSD-3-Clause. **Non-commercial community
  models such as Remacri and UltraSharp are intentionally not bundled.** You can add your own
  `.param` + `.bin` pair to the `realesrgan_models` volume; the filename must contain `x2`,
  `x3` or `x4` so Kisara can detect the model's native scale.
- The official Real-ESRGAN release has no 2x photo NCNN model. Kisara converts the
  `RealESRGAN_x2plus` ONNX checkpoint to NCNN at build time with a static 256px input and a
  pinned SHA-256 checksum. Conversion happens in a discarded build stage; only the resulting
  model files are copied into the backend image.
- `upscayl-bin` is the Vulkan frontend for the same NCNN models. It supports native 2x models
  and direct output scaling, so a 2x request never writes a huge 4x temporary file.
- BiRefNet is the primary remover because it preserves fine hair and soft edges better than
  ISNet. ISNet remains the fallback for CPU-only hosts and for driver/runtime failures.
- Licenses are summarized here for convenience. Always read the upstream license text before
  redistributing a build or using a model commercially. See
  [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
- Upstream sources: [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN),
  [upscayl-ncnn](https://github.com/upscayl/upscayl-ncnn),
  [BiRefNet](https://github.com/ZhengPeng7/BiRefNet),
  [BiRefNet GGUF](https://huggingface.co/Acly/BiRefNet-GGUF),
  [ISNet/DIS](https://github.com/xuebinqin/DIS), and
  [vision.cpp](https://github.com/Acly/vision.cpp).

### Server requirements

Kisara targets **Linux x86-64** with Docker. The backend image includes prebuilt x86-64
binaries (`upscayl-bin`, `vision.cpp`) and Mesa RADV/lavapipe.

#### Hardware

| Scenario | CPU | RAM | GPU / VRAM | Free disk | Notes |
| --- | --- | --- | --- | --- | --- |
| Minimum, CPU-only | 2 cores | 4 GB | none | 10 GB | CPU tools are fine; AI upscale/cutout can take minutes to tens of minutes |
| Recommended, CPU-only | 4–8 cores | 8–16 GB | none | 20 GB SSD | Better queue throughput and background-removal fallback |
| Minimum, GPU | 4 cores | 8 GB | Vulkan 1.1+, 4 GB VRAM | 20 GB SSD | 4x at tile 384 peaks around 3.6 GB; 2x peaks around 1.1 GB |
| Recommended, GPU | 6+ cores | 16 GB | Vulkan 1.1+, 8 GB+ VRAM | 20 GB SSD | RX 6600 XT, RTX 3060 or better |
| Tested reference | i5-4670 (4c/4t) | 23 GB | RX 6600 XT 8 GB (RADV) | – | Numbers in the performance section |

Practical notes:

- 4 GB VRAM is the practical minimum for 4x. If the desktop/compositor uses part of the VRAM,
  use 2x or lower `REALESRGAN_TILE` to 256.
- 8 GB VRAM is the comfortable recommendation for 4x plus BiRefNet background removal. The GPU
  worker runs one job at a time to avoid VRAM spikes.
- 16 GB system RAM is recommended when processing large images with BiRefNet and when several
  workers are active. 8 GB works for small images and the default single-job setup.
- Disk usage: backend image ~2.8 GB, frontend image ~230 MB, upscaler model volume ~111 MB.
  Allow 10 GB minimum and 20 GB recommended for images, build cache and temporary results.
- Upload limit is 25 MB by default. A 4x PNG result can be around 10–15 MB; download size grows
  with image content and format.
- Building the images needs more RAM than running them: plan for 8 GB RAM and 20 GB free disk
  on the build host. A 4 GB host can run the stack but may struggle to build it.

#### Software

- Docker Engine 24+ and Docker Compose v2.
- Linux with a working Vulkan driver for GPU inference:
  - **AMD:** kernel `amdgpu`, Mesa RADV, `/dev/dri` exposed. No ROCm is required.
  - **NVIDIA:** proprietary driver with Vulkan support and the NVIDIA Container Toolkit.
    Kisara uses Vulkan, not CUDA, for both upscaling and background removal.
  - **CPU-only:** the image includes Mesa lavapipe. No GPU is required.
- Node.js 20.19+ or 22.12+ is only needed for frontend development outside Docker.
- The client is a modern browser with Canvas and Web Worker support. WebGPU is optional and is
  used by the on-device AI cutout when available.
- Internet access is needed at **build time** to download the Real-ESRGAN release,
  `upscayl-bin`, vision.cpp and model weights. Runtime requests do not download server models.
  The browser-local `@imgly` model is downloaded by the browser on first use.

### Performance reference

Measured on the reference host (i5-4670, 23 GB RAM, RX 6600 XT 8 GB, RADV, tile 384) with a
720×1080 test image:

| Job | API total | Inference (CLI) | Peak VRAM | Output | Result size |
| --- | ---: | ---: | ---: | --- | ---: |
| Auto 2x (`x2plus`, sharpen 0.3) | 5.2–5.8 s | ~4 s | ~1.08 GB | 1440×2160 | ~2.9 MB PNG |
| Auto 4x (`x4plus`) | 12.8–13.2 s | ~11 s | ~3.57 GB | 2880×4320 | ~14.8 MB PNG |
| `realesr-general-x4v3` 4x | 6.9–7.4 s | ~2.7 s | ~200 MB | 2880×4320 | ~7.4 MB PNG |

The API total includes input normalization, inference, blank-output validation and output
encoding. CPU inference through lavapipe is far slower: a 180×270 2x job took about 86 seconds,
so a 720×1080 2x job on the same CPU is roughly in the tens-of-minutes range. Use a GPU for
practical AI work.

Quality reference on a 360×540 → 720×1080 round trip:

| Variant | PSNR | SSIM | Laplacian sharpness |
| --- | ---: | ---: | ---: |
| LANCZOS 2x | 37.42 | 0.9845 | 58.1 |
| x2plus 2x raw | 33.54 | 0.9698 | 118.8 |
| x2plus + unsharp 0.3 | ~32.8 | ~0.960 | ~176 |
| x4plus 4x → 2x | 32.29 | 0.9713 | 289.2 |
| general-x4v3 4x → 2x | 31.77 | 0.9727 | 365.4 |

PSNR/SSIM favour conservative interpolation; the generative models score lower because they
reconstruct plausible texture instead of merely smoothing. The sharpness column and visual
comparison show why x2plus + 0.3 is the chosen 2x default.

### Quick start (default: CPU or no NVIDIA GPU)

```bash
cp .env.example .env
# Edit .env if you want different limits, ports or model/tile settings.
docker compose up -d --build
```

Open `http://localhost:8080` (or the port set in `APP_PORT`).

The default Compose file has no NVIDIA device reservation, so it works on CPU-only hosts,
AMD servers and any machine without the NVIDIA Container Toolkit. Real-ESRGAN uses Mesa
lavapipe (Vulkan CPU) when no GPU is available. Expect slow inference on CPU.

The backend image downloads the official Real-ESRGAN release and `upscayl-bin` once during
build. On first start the GPU worker copies the bundled models into the `realesrgan_models`
volume. New models added by a later image are seeded without overwriting existing files.

### Quick start (NVIDIA GPU host)

```bash
cp .env.example .env
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --build
```

The GPU override adds the NVIDIA device reservation and requests the GPU path. Use it only on
hosts with an NVIDIA GPU, a compatible Vulkan-capable driver and the NVIDIA Container Toolkit.

### Quick start (AMD GPU host)

```bash
cp .env.example .env
docker compose -f docker-compose.yml -f docker-compose.amd.yml up -d --build
```

This override passes `/dev/dri` into the containers and requests the Vulkan GPU path. The
backend image already includes Mesa RADV, so an RX 6600 XT and other supported AMD cards work
without ROCm. Check it with:

```bash
docker compose -f docker-compose.yml -f docker-compose.amd.yml exec worker-gpu \
  sh -c 'vulkaninfo --summary | grep -E "deviceName|deviceType"'
curl -s http://localhost:8080/api/health
```

`gpu_available` should be `true` and the device list should contain your Radeon GPU instead of
only `llvmpipe`.

### Force CPU inference

```bash
docker compose -f docker-compose.yml -f docker-compose.cpu.yml up -d --build
```

This override sets `UPSCALER_DEVICE=cpu` even when a GPU is available. Background removal still
uses ISNet on the CPU as its fallback.

### Common commands

```bash
docker compose ps
docker compose logs -f backend worker-cpu worker-gpu
docker compose down
docker compose down -v          # also removes temporary data and the model volume
```

### Configuration

Copy `.env.example` to `.env`. The most important values:

| Variable | Default | Meaning |
| --- | --- | --- |
| `APP_PORT` | `8080` | Public Nginx port |
| `MAX_UPLOAD_MB` | `25` | Maximum upload size |
| `MAX_IMAGE_PIXELS` | `50000000` | Maximum decoded image pixels |
| `MAX_IMAGE_SIDE` | `12000` | Maximum longest side |
| `JOB_TTL_SECONDS` | `1800` | Result retention window |
| `MAX_QUEUE_JOBS` | `40` | Per-queue backpressure limit |
| `CPU_JOB_TIMEOUT_SECONDS` | `600` | CPU job timeout |
| `GPU_JOB_TIMEOUT_SECONDS` | `3600` | GPU job timeout |
| `UPSCALER_DEVICE` | `auto` | `auto`, `gpu` or `cpu` |
| `UPSCALER_CPU_FALLBACK` | `true` | Retry on lavapipe when the GPU path fails |
| `REALESRGAN_BINARY` | `/opt/upscayl/upscayl-bin` | Vulkan CLI executable |
| `REALESRGAN_MODELS_DIR` | `/models` | NCNN model directory inside the container |
| `REALESRGAN_MODEL` | `auto` | `auto` selects `realesrgan-x2plus` for 2x and `realesrgan-x4plus` for 4x |
| `REALESRGAN_TILE` | `384` | Default tile size to control VRAM |
| `REALESRGAN_MAX_TILE` | `384` | Safe tile cap; larger requested tiles are clamped and retried smaller on GPU |
| `REALESRGAN_THREADS` | `2:4:2` | NCNN load/proc/save threads |
| `UPSCALER_MAX_INPUT_PIXELS` | `16000000` | AI input pixel limit |
| `UPSCALER_MAX_INPUT_SIDE` | `4096` | AI input longest-side limit |
| `UPSCALER_MAX_OUTPUT_PIXELS` | `64000000` | Reject results above this many pixels |
| `UPSCALER_SHARPEN` | `0.3` | Mild unsharp mask applied to the native 2x output (`0` disables) |
| `REMOVAL_MODEL` | `isnet-general-use` | Fallback background-removal model converted to NCNN at build time (`isnet-general-use`, `u2net`, `u2netp`) |
| `REMOVAL_DEVICE` | `auto` | `auto` (hardware Vulkan when available), `vulkan`, or `cpu` |
| `REMOVAL_THREADS` | `4` | NCNN CPU threads for the fallback path |
| `REMOVAL_MAX_INPUT_SIDE` | `8192` | Background-removal input longest-side limit |
| `REMOVAL_DETAIL_PASS` | `true` | Re-run the network on boundary tiles for hair/fine detail |
| `REMOVAL_DARK_THRESHOLD` | `0.40` | Images with lower mean luminance also get a contrast/CLAHE segmentation pass |
| `REMOVAL_ALPHA_BLACKPOINT` | `0.25` | Alpha values below this are treated as background to remove coloured fringe/halo |
| `REMOVAL_BIREFNET` | `true` | Use BiRefNet full on the Vulkan GPU; set `false` to force ISNet |
| `REMOVAL_VISION_CLI` | `/opt/visioncpp/bin/vision-cli` | vision.cpp CLI bundled in the backend image |
| `REMOVAL_BIREFNET_GGUF` | `/opt/removal/models/BiRefNet-F16.gguf` | BiRefNet GGUF weights baked into the image |
| `REMOVAL_BIREFNET_TIMEOUT` | `180` | Per-inference timeout in seconds for the BiRefNet CLI |
| `REMOVAL_TILE` | `1024` | Detail-pass crop size (pixels) |
| `REMOVAL_TILE_BAND` | `128` | Boundary band width that the detail pass may refine |
| `REMOVAL_TILE_STRIDE` | `640` | Detail-pass tile overlap stride (pixels) |
| `REMOVAL_MAX_TILES` | `48` | Skip the detail pass when it would need more tiles than this |

#### Build arguments

These are set in `backend/Dockerfile` and can be overridden with `--build-arg`:

| Argument | Default | Meaning |
| --- | --- | --- |
| `NCNN_VERSION` | `20261020` | ncnn source used to build `onnx2ncnn` |
| `REALESRGAN_VERSION` | `0.2.5.0` | Official Real-ESRGAN release tag |
| `REALESRGAN_ARCHIVE` | `realesrgan-ncnn-vulkan-20220424-ubuntu.zip` | Bundled model archive |
| `UPSCAYL_NCNN_VERSION` | `20251207-174704` | `upscayl-bin` release |
| `VISIONCPP_VERSION` | `0.3.0` | vision.cpp release used by BiRefNet |
| `BIREFNET_MODEL_URL` | Acly BiRefNet F16 GGUF URL | BiRefNet weights |
| `REMOVAL_MODEL` | `isnet-general-use` | ONNX model converted to NCNN for the fallback |

`REALESRGAN_MODELS_DIR` is the `realesrgan_models` volume inside Compose. The API reports the
actual available models; the UI model list is populated from `/api/health`.

### API

- `GET /api/health` – Redis/queue status, limits, upscaler and background-removal diagnostics.
- `GET /api/tools` – available CPU/GPU tools.
- `POST /api/jobs` – multipart upload with `file`, `tool` and JSON `options` (returns `202`).
- `GET /api/jobs/{id}` – status, progress, stage, error and result metadata.
- `GET /api/jobs/{id}/result` – downloadable output file.
- `DELETE /api/jobs/{id}` – request cancellation; the worker checks the cancel flag.
- Interactive docs: `/api/docs`.

Example CPU job:

```bash
curl -F "file=@photo.jpg" \
     -F "tool=grayscale" \
     -F 'options={"format":"png","quality":90}' \
     http://localhost:8080/api/jobs
```

Example AI upscale job:

```bash
curl -F "file=@photo.jpg" \
     -F "tool=ai-upscale" \
     -F 'options={"scale":2,"model":"auto","tile":384,"format":"png","quality":92}' \
     http://localhost:8080/api/jobs
```

Poll the returned job ID with `GET /api/jobs/{id}`; `download_url` is available when the status
is `success`.

### Development

Frontend:

```bash
npm ci
npm run dev
```

Vite proxies `/api` to `http://127.0.0.1:8000`; override with `VITE_DEV_API_URL`.

Backend without Docker:

```bash
cd backend
python -m venv .venv
. .venv/bin/activate
pip install -r requirements-dev.txt
export REDIS_URL=redis://127.0.0.1:6379/0
export DATA_DIR=./data
uvicorn app.main:app --reload --port 8000
```

Run workers in two more terminals (from `backend/` with the virtualenv active):

```bash
rq worker cpu --url redis://127.0.0.1:6379/0
rq worker gpu --url redis://127.0.0.1:6379/0
```

The easiest way to run the AI paths is the Docker image; it contains `upscayl-bin`, the NCNN
models, vision.cpp and BiRefNet. For a local run, point `REALESRGAN_BINARY` and
`REALESRGAN_MODELS_DIR` at a local `upscayl-bin` release and model directory. Without a Vulkan
device, set `UPSCALER_DEVICE=cpu` and install Mesa lavapipe.

### Tests and quality gates

Frontend:

```bash
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium   # first run only
npm run e2e
```

Backend, from `backend/`:

```bash
pytest
```

Backend tests can also run inside the built image:

```bash
docker build -t kisara-backend ./backend
docker run --rm -v "$PWD/backend:/src" -w /src --entrypoint sh kisara-backend \
  -c "pip install -q pytest==8.3.4 httpx==0.28.1 && python -m pytest -q"
```

The repository currently passes:

- Frontend: 24 Vitest tests, 4 Playwright end-to-end tests, TypeScript typecheck, ESLint and
  production build.
- Backend: 48 pytest tests covering CPU algorithms, validation, cleanup, options, tile
  selection, model auto-selection, blank-output detection and background-removal safeguards.

### Troubleshooting

**AI upscale returns a white/blank image**

- The backend validates the raw Real-ESRGAN output. A near-uniform result is treated as a
  failed GPU render, retried with smaller tiles and finally with the CPU Vulkan fallback
  (`UPSCALER_CPU_FALLBACK=true`).
- Check `docker compose logs worker-gpu` for `upscayl-bin` errors, `vkQueueSubmit failed` or
  Vulkan device loss. Confirm `gpu_available=true` and the expected Radeon/NVIDIA device in
  `/api/health`.
- Lower `REALESRGAN_TILE` to `256` or use 2x if the card is close to its VRAM limit.
- If the GPU path keeps failing, set `UPSCALER_DEVICE=cpu` to keep working while you fix the
  driver. CPU inference is real but much slower.
- The frontend rejects empty, HTML, or undecodable result downloads before previewing/exporting.

**The frontend shows “Server offline” or 502 after a redeploy**

Nginx resolves `backend:8000` per request using Docker DNS. Recreate the stack with
`docker compose up -d --build`; if a reverse proxy in front of Kisara caches DNS, restart it.

**AMD GPU is not detected**

Expose `/dev/dri` with `docker-compose.amd.yml`, then check:

```bash
docker compose -f docker-compose.yml -f docker-compose.amd.yml exec worker-gpu \
  sh -c 'vulkaninfo --summary | grep -E "deviceName|deviceType"'
```

`llvmpipe` means the GPU is not visible and the CPU fallback is active. Verify the user running
Docker can access `/dev/dri/renderD*` (`render` group) and that the host kernel has `amdgpu`
loaded.

**Background removal says unavailable**

Rebuild the backend image (`docker compose build --no-cache backend worker-gpu`) so the
NCNN model is converted and the BiRefNet GGUF plus vision.cpp runtime are baked in.
`REMOVAL_MODEL` is a build argument, so changing it requires a rebuild. Check `/api/health`
→ `removal.available`, `removal.engine` and `removal.device`.

On an AMD host, `removal.device` should be `vulkan` once `/dev/dri` is mapped into `backend`
and `worker-gpu`. If it reports `cpu`, ncnn either sees only Mesa lavapipe or no Vulkan
device; the ISNet fallback still runs on the CPU.

**A model is missing from the dropdown**

The worker seeds bundled models into the `realesrgan_models` volume on startup. Restart
`worker-gpu` and check its log for `[kisara] Seeding ...`. A custom model needs both a `.param`
and a `.bin` file, and its filename must contain `x2`, `x3` or `x4`.

**Jobs are stuck in “queued”**

Check that `worker-cpu` / `worker-gpu` are running (`docker compose ps`), that Redis is healthy,
and that the queue has not reached `MAX_QUEUE_JOBS`. Inspect `docker compose logs redis worker-gpu`.

**Temporary files seem to disappear**

That is intentional. Results expire after `JOB_TTL_SECONDS`; uploads use a longer grace period
so long GPU jobs are not interrupted. Increase the TTL if you need a longer download window.

**Disk is full**

Results and uploads are temporary, but a queued burst can still use space. Check `docker system
df`, lower `MAX_QUEUE_JOBS` or `JOB_TTL_SECONDS`, and remove unused images with
`docker image prune`. `docker compose down -v` also removes the model volume and temporary data.

**AVIF output fails**

AVIF depends on `pillow-avif-plugin` and `avifenc` in the backend image. Use PNG/WebP/JPEG or
rebuild the backend image to restore the AVIF dependencies.

### Directory structure

```text
.
├── src/                        React frontend
│   ├── App.tsx                 UI, browser pipeline, server job orchestration
│   ├── lib/
│   │   ├── api.ts              FastAPI job client
│   │   ├── server-tools.ts     Server tool routing and request payloads
│   │   ├── image-processing.ts Browser crop/rotate/adjust/render pipeline
│   │   ├── i18n.tsx            English/Turkish UI strings
│   │   └── ...                 Projects, analysis, workers, smart optimize
│   └── styles.css              Dark/light theme and workspace styles
├── public/                     PWA assets and service worker
├── backend/
│   ├── app/
│   │   ├── main.py             FastAPI endpoints, validation, cleanup loop
│   │   ├── tasks.py            RQ job task and progress/cancel handling
│   │   ├── queue.py            Redis/RQ helpers and cancellation flags
│   │   ├── schemas.py          Job options and API schemas
│   │   ├── storage.py          Upload validation, temp storage, cleanup
│   │   └── processors/
│   │       ├── cpu.py          OpenCV/Pillow CPU algorithms
│   │       ├── background.py   Background-removal orchestration
│   │       ├── removal_engine.py BiRefNet/ISNet inference and mask refinement
│   │       ├── upscale.py      Real-ESRGAN NCNN Vulkan subprocess
│   │       └── common.py       Image loading/encoding helpers
│   ├── docker/
│   │   ├── prepare-removal-model.py   ONNX → NCNN conversion
│   │   ├── prepare-upscale-model.py   x2plus ONNX → NCNN conversion
│   │   ├── seed-models.sh             Seeding the model volume
│   │   └── worker-*.sh                Worker entrypoints
│   ├── tests/                  Pytest suite
│   ├── Dockerfile
│   ├── requirements.txt
│   └── requirements-dev.txt
├── docker/
│   └── nginx.conf              Static frontend + /api reverse proxy
├── Dockerfile                  Frontend build + Nginx runtime
├── docker-compose.yml          Default deployment (CPU / no NVIDIA GPU required)
├── docker-compose.gpu.yml      Optional NVIDIA GPU override
├── docker-compose.amd.yml      Optional AMD GPU (Vulkan/RADV) override
├── docker-compose.cpu.yml      Optional force-CPU override
├── .env.example
├── THIRD_PARTY_NOTICES.md
└── README.md
```

### Security and operations notes

- There is **no authentication**. Run Kisara on a trusted network, or put it behind a reverse
  proxy / VPN that adds authentication and TLS.
- Only the frontend port is published. Redis and the workers stay on the internal Compose
  network.
- The GPU worker is the only service with GPU device access.
- Upload and output directories are shared only between the API and workers.
- `docker compose down -v` deletes the model volume; the next worker start re-seeds it from
  the image.
- Because Kisara is AGPL-3.0 and is offered as a network service, keep the corresponding
  source available to users of your deployment.

### Known limitations

- Real-ESRGAN is a generative model. It reconstructs plausible detail and can invent texture
  on faces or text. Use conservative settings for archival material.
- Real-ESRGAN requires a working Vulkan driver. CPU fallback is real neural inference, not a
  resize, and can be very slow on large images.
- 2x uses the native `x2plus` model, not a 4x inference followed by a downscale. The 4x model
  is used for 4x requests.
- The GPU worker processes one AI job at a time by default. Parallel GPU jobs require more
  VRAM and a deliberate concurrency increase.
- Background removal falls back from BiRefNet to ISNet, and from Vulkan to CPU, but it does not
  run BiRefNet itself on the CPU.
- AVIF output depends on the Pillow AVIF plugin and `avifenc` in the backend image.
- Browser batch export processes server jobs sequentially to avoid flooding the queue; each
  image has its own queued/processing/success/failed status and result details.
- The local/on-device background-removal model is downloaded by the browser on first use.
- The prebuilt GPU binaries target Linux x86-64. ARM servers are not supported out of the box.
- Output PNG files at 4x can be large (around 10–15 MB for a 12 MP result), which is expected
  for lossless output.

### License and upstream

Kisara is Free Software released under **AGPL-3.0**. This repository is derived from the
upstream Pixora project and keeps its UI and local editing work. See
[`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

---

## Bahasa Indonesia

### Apa itu Kisara

Kisara bukan editor gambar cloud dan bukan pembungkus API pihak ketiga. Ini pipeline lengkap
yang berjalan di server sendiri:

- browser menangani editing interaktif dan preview tanpa mengunggah setiap perubahan;
- server menangani pekerjaan CPU deterministik dengan OpenCV/Pillow;
- worker GPU menjalankan jaringan neural asli (Real-ESRGAN dan BiRefNet/ISNet) lewat Vulkan;
- Redis/RQ menyediakan antrean job, progres, dan pembatalan;
- upload dan hasil sementara dihapus otomatis.

Tidak ada tombol palsu dan tidak ada upscaler palsu. Mode auto memakai model 2x native
Real-ESRGAN (`x2plus`) untuk 2x dan `x4plus` untuk 4x, jadi permintaan 2x tidak menghitung
gambar 4x lalu membuang 75%-nya. Output 2x yang konservatif diberi unsharp mask ringan
(`UPSCALER_SHARPEN=0.3`) agar detail terasa kembali tanpa halo yang mencolok.

### Fitur yang tersedia

| Area | Tool | Lokasi eksekusi |
| --- | --- | --- |
| Editing browser | Crop, rotate, flip, brightness, contrast, saturation, exposure, hue, temperature, blur, grayscale, sepia, invert, pixelate, vignette | Browser Canvas / Web Worker |
| Server CPU | Compress, resize, convert, grayscale, histogram equalize (CLAHE), denoise (non-local means), threshold (Otsu/fixed/adaptive), sharpen (unsharp mask) | FastAPI + RQ worker `cpu`, OpenCV + Pillow |
| Background removal AI server | Cutout PNG/WebP transparan dengan guided-filter edge refinement, boundary detail pass, despeckle, hole-fill, dan edge colour decontamination | RQ worker `gpu`, BiRefNet full via vision.cpp Vulkan (fallback ISNet NCNN) |
| GPU server | Upscaling Real-ESRGAN NCNN Vulkan 2x / 4x | RQ worker `gpu`, `upscayl-bin` |
| AI browser (offline/privasi) | Cutout lokal dan AI cutout on-device (`@imgly/background-removal`) | Browser WebGPU/WASM |
| Workflow | Drag and drop, paste, antrean multi-gambar, batch ZIP, slider before/after, tema gelap/terang, progres dan cancel, file sementara | Browser + server |

### Teknologi yang dipakai

Kisara terdiri dari frontend TypeScript/React, backend Python/FastAPI, dan worker inferensi
Vulkan/NCNN. Tidak ada database dan tidak ada API gambar pihak ketiga: Redis menyimpan metadata
antrean, sedangkan upload dan hasil disimpan di filesystem lokal.

```text
Browser: React 19 + TypeScript 5.9 + Vite 7
         Canvas 2D / Web Worker / Service Worker (PWA)
         @imgly/background-removal (WebGPU/WASM) untuk cutout lokal
   │
   │  request multipart /api + polling JSON
   ▼
Nginx 1.27 (frontend statis + reverse proxy)
   │
   ▼
FastAPI 0.115 (Python 3.12) ── Redis 7 / RQ 2.1
   ├── worker-cpu: OpenCV 4.10 + Pillow 11 + NumPy 2.1
   └── worker-gpu: upscayl-bin / NCNN + Vulkan
                   vision.cpp / ggml + BiRefNet GGUF
```

#### Bahasa dan runtime

| Lapisan | Bahasa / runtime | Keterangan |
| --- | --- | --- |
| Frontend | TypeScript 5.9 + TSX, CSS, HTML | React 19, di-build dengan Vite 7 |
| Backend | Python 3.12 | FastAPI, worker RQ, Pillow/OpenCV |
| Tooling model native | C++ | `onnx2ncnn` dari ncnn, di-build dari source di build stage sementara |
| Script / deployment | POSIX shell, Dockerfile, YAML | Entrypoint worker, Compose, `.env` |

#### Stack frontend

| Teknologi | Versi | Peran |
| --- | --- | --- |
| React / React DOM | 19.x | UI dan workspace |
| TypeScript | 5.9.x | Kode aplikasi yang type-safe |
| Vite | 7.x | Dev server dan build produksi |
| Canvas 2D API | browser | Crop, rotate, flip, filter, dan preview |
| Web Worker | browser | Proses di luar main thread |
| Service Worker / PWA | browser | Shell yang bisa di-install dan editing offline di browser |
| `@imgly/background-removal` | 1.7.x | Cutout AI on-device |
| `onnxruntime-web` | 1.21.x | Runtime WebGPU/WASM untuk model lokal |
| JSZip | 3.10.x | ZIP batch di browser |
| Vitest | 3.2.x | Unit test |
| Playwright | 1.62.x | End-to-end test |
| ESLint | 9.33.x | Linting |

UI memakai CSS tulis tangan (tema gelap/terang), bukan framework komponen. Panggilan ke server
memakai `fetch` bawaan browser ke origin yang sama.

#### Stack backend

| Teknologi | Versi | Peran |
| --- | --- | --- |
| Python | 3.12 | Runtime |
| FastAPI | 0.115.6 | REST API, validasi, dokumentasi OpenAPI |
| Uvicorn | 0.34.0 | Server ASGI |
| Pydantic | 2.10.5 | Skema request dan settings |
| RQ | 2.1.0 | Antrean job dan worker berbasis Redis |
| redis-py | 5.2.1 | Client Redis |
| python-multipart | 0.0.20 | Parsing upload |
| Pillow | 11.1.0 | Decode/encode gambar |
| pillow-avif-plugin | 1.4.6 | Dukungan AVIF |
| OpenCV headless | 4.10.0.84 | Filter CPU, resize, denoise, sharpening |
| NumPy | 2.1.3 | Operasi array dan mask |
| Binding Python ncnn | 1.0.20261020 | Inferensi fallback ISNet NCNN |
| pytest / httpx | 8.3.4 / 0.28.1 | Test backend (development) |

API berbentuk REST/JSON dengan upload multipart. FastAPI menyediakan dokumentasi OpenAPI
interaktif di `/api/docs`.

#### Stack GPU dan inferensi

| Teknologi | Peran |
| --- | --- |
| Vulkan 1.1+ | API GPU untuk upscaling dan background removal |
| NCNN | Framework inferensi neural network |
| `upscayl-bin` (20251207-174704) | CLI Vulkan untuk model Real-ESRGAN NCNN |
| Real-ESRGAN | Keluarga model super-resolution 2x/4x |
| `vision.cpp` 0.3.0 + ggml | Runtime Vulkan untuk BiRefNet GGUF |
| BiRefNet F16 GGUF | Jaringan utama background removal |
| ISNet NCNN | Fallback background removal |
| Mesa RADV | Driver Vulkan AMD di dalam container |
| Mesa lavapipe | Fallback Vulkan software (CPU) |
| Driver Vulkan NVIDIA | Jalur GPU NVIDIA (tanpa CUDA) |
| libavif / `avifenc` | Fallback encoding AVIF |

#### Infrastruktur

| Komponen | Versi | Peran |
| --- | --- | --- |
| Docker Engine + Compose | 24+ / v2 | Deployment |
| Nginx | 1.27 Alpine | Frontend statis dan reverse proxy `/api` |
| Redis | 7 Alpine | Broker antrean dan metadata job |
| Node.js | 22 Alpine (hanya build) | Build stage frontend |
| Image dasar Python | 3.12 slim-bookworm | Runtime backend |
| Image build Debian | bookworm-slim | Build CMake/g++ untuk `onnx2ncnn` |

Penyimpanan sengaja dibuat sederhana: Redis menyimpan status job dan volume lokal `kisara_data`
menyimpan upload/hasil sementara. Tidak ada database SQL, object storage, atau panggilan layanan
eksternal saat pemrosesan normal.

### Cara kerja

#### Siklus request

```text
User mengedit gambar di browser
        │
        │  tool server dipilih → render PNG lossless sementara
        ▼
POST /api/jobs (file + tool + options JSON)
        │
        ▼
FastAPI memvalidasi format gambar yang di-decode, ukuran, piksel, dan opsi
        │
        ├── menyimpan upload di /data/uploads/<job-id>.<ext>
        └── memasukkan job RQ ke queue `cpu` atau `gpu`
        │
        ▼
Redis/RQ → worker mengambil job dan menulis progres/stage ke metadata Redis
        │
        ├── worker-cpu  → prosesor OpenCV / Pillow
        └── worker-gpu  → prosesor Real-ESRGAN / BiRefNet
        │
        ▼
Hasil ditulis ke /data/results/<job-id>.*
        │
        ▼
Browser polling GET /api/jobs/{id}, lalu mengunduh GET /api/jobs/{id}/result
        │
        ▼
URL hasil yang sama dipakai untuk preview dan tombol download
```

API mengembalikan `202 Accepted` beserta job ID. Browser melakukan polling status, menampilkan
stage dan persentase, lalu mengunduh hasil setelah job sukses. Permintaan cancel mengeset flag
yang dicek worker di antara langkah dan selama subprocess berjalan.

#### Pipeline browser

Browser menyimpan gambar asli di memori sebagai object URL. Crop, rotate, flip, brightness,
contrast, dan preview dirender di canvas, jadi tidak perlu bolak-balik ke server. Saat tool
server dipilih, browser merender PNG lossless sementara dari hasil edit saat ini lalu
mengunggahnya. Ini memastikan hasil server sama dengan yang terlihat di preview, termasuk crop
dan rotasi. Hasil unduhan disimpan sebagai blob; preview dan tombol download memakai blob/URL
yang sama.

#### Pipeline CPU

`worker-cpu` menjalankan operasi gambar deterministik dengan OpenCV dan Pillow:

- compress / convert / resize;
- grayscale, CLAHE equalization, non-local-means denoise, threshold Otsu/fixed/adaptive;
- sharpen unsharp mask;
- validasi gambar dan encoding tanpa metadata.

Job CPU punya queue dan timeout sendiri (`CPU_JOB_TIMEOUT_SECONDS`, default 600 detik).

#### Pipeline AI upscale

1. Skala yang diminta `2` atau `4`. `REALESRGAN_MODEL=auto` memilih `realesrgan-x2plus`
   untuk 2x dan `realesrgan-x4plus` untuk 4x.
2. Input dinormalisasi (orientasi EXIF dihapus, dikonversi ke RGB/RGBA, disimpan sebagai PNG)
   lalu dicek terhadap `UPSCALER_MAX_INPUT_PIXELS` dan `UPSCALER_MAX_INPUT_SIDE`.
3. Jumlah piksel output dicek terhadap `UPSCALER_MAX_OUTPUT_PIXELS` (default 64 MP).
4. `upscayl-bin` dijalankan dengan:
   - `-z <skala native model>` (2 atau 4);
   - `-s <skala output yang diminta>` (2 atau 4);
   - `-t <tile>` (default 384);
   - `-g <index device Vulkan>`;
   - `-j 2:4:2` (thread load:process:save).
5. Kandidat tile adalah `[384, 256, 128, 64]` (dibatasi `REALESRGAN_MAX_TILE`). Permintaan
   seperti 512 di-clamp ke 384 sebelum inferensi.
6. Setelah setiap percobaan, output mentah dicek apakah blank/hampir seragam. Submission
   Vulkan yang gagal atau hasil blank dianggap kegagalan tile, lalu tile lebih kecil dicoba.
7. Jika semua tile GPU gagal dan `UPSCALER_CPU_FALLBACK=true`, jaringan yang sama dijalankan
   lewat Mesa lavapipe (Vulkan CPU). Ini tetap inferensi neural asli, hanya jauh lebih lambat.
8. Hasil 2x diberi unsharp mask ringan (`UPSCALER_SHARPEN`, default 0.3). Output 4x dibiarkan
   apa adanya. Jika output sudah berupa PNG lossless pada ukuran target, file dipindahkan
   langsung tanpa decode/encode ulang.
9. Metadata hasil mencatat model aktual, device (`gpu-vulkan` / `cpu-vulkan`), tile, jumlah
   sharpen, dan waktu proses.

Kenapa batas tile penting: pada beberapa kartu AMD/RADV, termasuk RX 6600 XT, tile 512 bisa
menghasilkan `vkQueueSubmit failed` atau gambar kosong walaupun CLI exit dengan kode 0. Worker
membatasi tile 384, mencoba tile lebih kecil, dan mendeteksi output kosong, sehingga tile buruk
tidak lagi diam-diam menghasilkan file putih.

#### Pipeline background removal

- Di GPU Vulkan hardware, engine utama adalah **BiRefNet full** format F16 GGUF melalui runtime
  `vision.cpp` (`vision-cli`) yang dibundel. Hasilnya lebih bersih pada rambut dan tepi lembut
  dibanding ISNet.
- Jika BiRefNet gagal atau tidak ada device Vulkan hardware, job memakai **ISNet general use**
  lewat NCNN. ISNet dikonversi dari ONNX ke NCNN saat build dan berjalan di GPU Vulkan bila
  memungkinkan, atau di CPU.
- Mask diproses sebelum encoding:
  - guided filter menyelaraskan tepi alpha dengan tepi RGB asli;
  - koreksi dibatasi pada band sempit di sekitar batas, jadi bokeh background tidak tersisa
    sebagai kabut transparan;
  - bintik foreground kecil dihapus dan lubang kecil di dalam subjek diisi;
  - gambar sangat gelap mendapat autocontrast + CLAHE tambahan khusus segmentasi;
  - untuk gambar besar, jaringan dijalankan ulang pada crop resolusi asli yang menimpa batas
    mask, lalu hasilnya digabung dengan per-pixel max (detail pass);
  - piksel tepi semi-transparan dibersihkan dari warna background agar tidak ada fringe.
- Output berupa PNG atau WebP transparan dengan alpha channel.

#### Queue, storage, dan cleanup

- `redis` adalah broker RQ. Frontend tidak pernah berkomunikasi langsung dengan Redis.
- `worker-cpu` mengonsumsi queue `cpu`; `worker-gpu` mengonsumsi queue `gpu`.
- Satu worker GPU memproses satu job AI pada satu waktu (konkurensi RQ `1`). Naikkan
  konkurensi hanya jika VRAM cukup untuk inferensi paralel.
- `kisara_data` menyimpan upload dan hasil sementara. Loop cleanup menghapus file kedaluwarsa.
- `realesrgan_models` menyimpan model NCNN upscaler. Worker menambahkan model yang belum ada
  saat startup tanpa menimpa file milik pengguna.
- Model background removal dibundel di image backend (`/opt/removal/models` dan
  `/opt/visioncpp`), jadi request tidak pernah mengunduh model.

### Model yang dipakai

| Fungsi | Model | Format / runtime | Ukuran | Lisensi | Sumber | Default |
| --- | --- | --- | ---: | --- | --- | --- |
| Upscale 2x | `realesrgan-x2plus` | NCNN `.param` + `.bin`, `upscayl-bin` Vulkan | ~64 MB | BSD-3-Clause | Bobot RealESRGAN_x2plus, dikonversi saat build | Ya, auto 2x |
| Upscale 4x | `realesrgan-x4plus` | NCNN, `upscayl-bin` Vulkan | ~32 MB | BSD-3-Clause | Rilis resmi Real-ESRGAN | Ya, auto 4x |
| 4x cepat | `realesr-general-x4v3` | NCNN compact, `upscayl-bin` Vulkan | ~2,4 MB | BSD-3-Clause | Real-ESRGAN / Upscayl custom models | Opsional |
| Anime/video 2x/3x/4x | `realesr-animevideov3-x2/x3/x4` | NCNN, `upscayl-bin` Vulkan | ~1,2 MB masing-masing | BSD-3-Clause | Rilis resmi Real-ESRGAN | Opsional |
| Anime 4x | `realesrgan-x4plus-anime` | NCNN, `upscayl-bin` Vulkan | ~8,6 MB | BSD-3-Clause | Rilis resmi Real-ESRGAN | Opsional |
| Background removal | `BiRefNet-F16.gguf` | GGUF F16, `vision.cpp` Vulkan | ~420 MB | MIT | `ZhengPeng7/BiRefNet`, `Acly/BiRefNet-GGUF` | Ya, utama |
| Fallback background removal | `isnet-general-use` | NCNN, CPU atau Vulkan | ~168 MB | Apache-2.0 | `xuebinqin/DIS` via rembg | Ya, fallback |
| Cutout lokal browser | `@imgly/background-removal` | ONNX WebGPU/WASM | diunduh saat pertama dipakai | AGPL-3.0 | `@imgly` | Opsional, on-device |

Catatan:

- Semua model Real-ESRGAN yang dikirim default berlisensi BSD-3-Clause. **Model komunitas
  non-komersial seperti Remacri dan UltraSharp sengaja tidak dibundel.** Kamu bisa menambahkan
  pasangan `.param` + `.bin` sendiri ke volume `realesrgan_models`; nama file harus mengandung
  `x2`, `x3`, atau `x4` agar Kisara bisa mendeteksi skala native model.
- Rilis resmi Real-ESRGAN tidak menyediakan model NCNN foto 2x. Kisara mengonversi checkpoint
  ONNX `RealESRGAN_x2plus` ke NCNN saat build dengan input statis 256px dan checksum SHA-256
  yang dipin. Konversi berjalan di stage build yang dibuang; hanya file model hasilnya yang
  disalin ke image backend.
- `upscayl-bin` adalah frontend Vulkan untuk model NCNN yang sama. Ia mendukung model 2x native
  dan output scaling langsung, jadi permintaan 2x tidak pernah menulis file sementara 4x besar.
- BiRefNet menjadi remover utama karena mempertahankan rambut halus dan tepi lembut lebih baik
  dari ISNet. ISNet tetap menjadi fallback untuk host CPU-only dan kegagalan driver/runtime.
- Lisensi di atas hanya ringkasan. Selalu baca teks lisensi upstream sebelum mendistribusikan
  build atau memakai model secara komersial. Lihat
  [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
- Sumber upstream: [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN),
  [upscayl-ncnn](https://github.com/upscayl/upscayl-ncnn),
  [BiRefNet](https://github.com/ZhengPeng7/BiRefNet),
  [BiRefNet GGUF](https://huggingface.co/Acly/BiRefNet-GGUF),
  [ISNet/DIS](https://github.com/xuebinqin/DIS), dan
  [vision.cpp](https://github.com/Acly/vision.cpp).

### Kebutuhan server

Kisara menargetkan **Linux x86-64** dengan Docker. Image backend berisi binary x86-64 siap
pakai (`upscayl-bin`, `vision.cpp`) serta Mesa RADV/lavapipe.

#### Hardware

| Skenario | CPU | RAM | GPU / VRAM | Disk kosong | Catatan |
| --- | --- | --- | --- | --- | --- |
| Minimum, CPU-only | 2 core | 4 GB | tidak ada | 10 GB | Tool CPU lancar; AI upscale/cutout bisa menit sampai puluhan menit |
| Rekomendasi, CPU-only | 4–8 core | 8–16 GB | tidak ada | 20 GB SSD | Throughput queue dan fallback background removal lebih baik |
| Minimum, GPU | 4 core | 8 GB | Vulkan 1.1+, 4 GB VRAM | 20 GB SSD | 4x tile 384 puncak ~3,6 GB; 2x puncak ~1,1 GB |
| Rekomendasi, GPU | 6+ core | 16 GB | Vulkan 1.1+, 8 GB+ VRAM | 20 GB SSD | RX 6600 XT, RTX 3060, atau lebih tinggi |
| Referensi pengujian | i5-4670 (4c/4t) | 23 GB | RX 6600 XT 8 GB (RADV) | – | Angka di bagian performa |

Catatan praktis:

- 4 GB VRAM adalah batas minimum praktis untuk 4x. Jika desktop/compositor memakai sebagian
  VRAM, gunakan 2x atau turunkan `REALESRGAN_TILE` ke 256.
- 8 GB VRAM adalah rekomendasi nyaman untuk 4x plus background removal BiRefNet. Worker GPU
  memproses satu job pada satu waktu untuk menghindari lonjakan VRAM.
- RAM 16 GB direkomendasikan untuk gambar besar dengan BiRefNet dan beberapa worker aktif.
  8 GB cukup untuk gambar kecil dan setup default satu job.
- Pemakaian disk: image backend ~2,8 GB, image frontend ~230 MB, volume model upscaler ~111 MB.
  Sediakan minimal 10 GB dan rekomendasi 20 GB untuk gambar, cache build, dan hasil sementara.
- Batas upload default 25 MB. Hasil PNG 4x bisa sekitar 10–15 MB; ukuran unduhan tergantung
  konten gambar dan format.
- Build image membutuhkan RAM lebih besar daripada menjalankannya: siapkan 8 GB RAM dan 20 GB
  disk kosong di host build. Host 4 GB bisa menjalankan stack tetapi mungkin kesulitan saat
  build.

#### Software

- Docker Engine 24+ dan Docker Compose v2.
- Linux dengan driver Vulkan yang berfungsi untuk inferensi GPU:
  - **AMD:** kernel `amdgpu`, Mesa RADV, `/dev/dri` diekspos. Tidak perlu ROCm.
  - **NVIDIA:** driver proprietary dengan dukungan Vulkan dan NVIDIA Container Toolkit.
    Kisara memakai Vulkan, bukan CUDA, untuk upscaling dan background removal.
  - **CPU-only:** image sudah berisi Mesa lavapipe. Tidak perlu GPU.
- Node.js 20.19+ atau 22.12+ hanya dibutuhkan untuk pengembangan frontend di luar Docker.
- Client adalah browser modern dengan dukungan Canvas dan Web Worker. WebGPU opsional dan
  dipakai oleh AI cutout on-device jika tersedia.
- Akses internet dibutuhkan saat **build** untuk mengunduh rilis Real-ESRGAN, `upscayl-bin`,
  vision.cpp, dan bobot model. Request runtime tidak mengunduh model server. Model lokal
  `@imgly` diunduh browser saat pertama kali dipakai.

### Referensi performa

Diukur pada host referensi (i5-4670, RAM 23 GB, RX 6600 XT 8 GB, RADV, tile 384) dengan gambar
uji 720×1080:

| Job | Total API | Inferensi (CLI) | VRAM puncak | Output | Ukuran hasil |
| --- | ---: | ---: | ---: | --- | ---: |
| Auto 2x (`x2plus`, sharpen 0.3) | 5,2–5,8 s | ~4 s | ~1,08 GB | 1440×2160 | ~2,9 MB PNG |
| Auto 4x (`x4plus`) | 12,8–13,2 s | ~11 s | ~3,57 GB | 2880×4320 | ~14,8 MB PNG |
| `realesr-general-x4v3` 4x | 6,9–7,4 s | ~2,7 s | ~200 MB | 2880×4320 | ~7,4 MB PNG |

Total API mencakup normalisasi input, inferensi, validasi output kosong, dan encoding hasil.
Inferensi CPU lewat lavapipe jauh lebih lambat: job 2x pada 180×270 memakan sekitar 86 detik,
jadi 2x pada 720×1080 di CPU yang sama kira-kira berada di kisaran puluhan menit. Gunakan GPU
untuk pekerjaan AI yang praktis.

Referensi kualitas pada round trip 360×540 → 720×1080:

| Varian | PSNR | SSIM | Laplacian sharpness |
| --- | ---: | ---: | ---: |
| LANCZOS 2x | 37,42 | 0,9845 | 58,1 |
| x2plus 2x raw | 33,54 | 0,9698 | 118,8 |
| x2plus + unsharp 0,3 | ~32,8 | ~0,960 | ~176 |
| x4plus 4x → 2x | 32,29 | 0,9713 | 289,2 |
| general-x4v3 4x → 2x | 31,77 | 0,9727 | 365,4 |

PSNR/SSIM lebih memihak interpolasi konservatif; model generatif mendapat skor lebih rendah
karena merekonstruksi tekstur yang masuk akal, bukan sekadar menghaluskan. Kolom sharpness dan
perbandingan visual menunjukkan alasan x2plus + 0,3 dipilih sebagai default 2x.

### Menjalankan dengan Docker (default: CPU / tanpa GPU NVIDIA)

```bash
cp .env.example .env
# Ubah .env jika ingin limit, port, atau pengaturan model/tile yang berbeda.
docker compose up -d --build
```

Buka `http://localhost:8080` atau port sesuai `APP_PORT`.

File Compose default tidak melakukan reservasi perangkat NVIDIA, jadi bisa langsung jalan di
server CPU-only, server AMD, atau mesin tanpa NVIDIA Container Toolkit. Jika tidak ada GPU,
Real-ESRGAN memakai Mesa lavapipe (Vulkan CPU). AI upscaling tetap asli, tetapi jauh lebih
lambat.

Image backend mengunduh rilis resmi Real-ESRGAN dan `upscayl-bin` saat build. Worker GPU
menyalin model ke volume persisten saat pertama kali start (model baru ditambahkan tanpa
menimpa model milik pengguna).

### Menjalankan dengan GPU NVIDIA

```bash
cp .env.example .env
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --build
```

Override GPU menambahkan reservasi perangkat NVIDIA dan meminta jalur GPU. Gunakan hanya di
host dengan GPU NVIDIA, driver yang kompatibel dengan Vulkan, dan NVIDIA Container Toolkit.

### Menjalankan dengan GPU AMD

```bash
cp .env.example .env
docker compose -f docker-compose.yml -f docker-compose.amd.yml up -d --build
```

Override ini meneruskan `/dev/dri` ke container dan memakai jalur GPU Vulkan. Image backend
sudah berisi Mesa RADV, jadi RX 6600 XT dan kartu AMD lain yang didukung bisa langsung dipakai
tanpa ROCm. Cek dengan:

```bash
docker compose -f docker-compose.yml -f docker-compose.amd.yml exec worker-gpu \
  sh -c 'vulkaninfo --summary | grep -E "deviceName|deviceType"'
curl -s http://localhost:8080/api/health
```

`gpu_available` harus `true` dan daftar device harus menampilkan GPU Radeon, bukan hanya
`llvmpipe`.

### Memaksa inferensi CPU

```bash
docker compose -f docker-compose.yml -f docker-compose.cpu.yml up -d --build
```

Override ini memakai `UPSCALER_DEVICE=cpu` walaupun GPU tersedia. Background removal tetap
memakai ISNet di CPU sebagai fallback.

### Perintah penting

```bash
docker compose ps
docker compose logs -f backend worker-cpu worker-gpu
docker compose down
docker compose down -v   # hapus data sementara dan volume model
```

### Konfigurasi

Salin `.env.example` menjadi `.env`. Variabel utama:

| Variabel | Default | Arti |
| --- | --- | --- |
| `APP_PORT` | `8080` | Port publik Nginx |
| `MAX_UPLOAD_MB` | `25` | Batas ukuran upload |
| `MAX_IMAGE_PIXELS` | `50000000` | Batas total piksel |
| `MAX_IMAGE_SIDE` | `12000` | Batas sisi terpanjang |
| `JOB_TTL_SECONDS` | `1800` | Masa simpan hasil sementara |
| `MAX_QUEUE_JOBS` | `40` | Batas antrean per queue |
| `CPU_JOB_TIMEOUT_SECONDS` | `600` | Timeout job CPU |
| `GPU_JOB_TIMEOUT_SECONDS` | `3600` | Timeout job GPU |
| `UPSCALER_DEVICE` | `auto` | `auto`, `gpu`, atau `cpu` |
| `UPSCALER_CPU_FALLBACK` | `true` | Fallback ke lavapipe jika GPU gagal |
| `REALESRGAN_BINARY` | `/opt/upscayl/upscayl-bin` | Executable CLI Vulkan |
| `REALESRGAN_MODELS_DIR` | `/models` | Direktori model NCNN di dalam container |
| `REALESRGAN_MODEL` | `auto` | `auto` memakai `realesrgan-x2plus` untuk 2x dan `realesrgan-x4plus` untuk 4x |
| `REALESRGAN_TILE` | `384` | Ukuran tile default untuk mengontrol VRAM |
| `REALESRGAN_MAX_TILE` | `384` | Batas tile aman; permintaan lebih besar di-clamp dan dicoba ulang dengan tile lebih kecil |
| `REALESRGAN_THREADS` | `2:4:2` | Thread NCNN load/proses/simpan |
| `UPSCALER_MAX_INPUT_PIXELS` | `16000000` | Batas piksel input AI |
| `UPSCALER_MAX_INPUT_SIDE` | `4096` | Batas sisi input AI |
| `UPSCALER_MAX_OUTPUT_PIXELS` | `64000000` | Tolak hasil di atas jumlah piksel ini |
| `UPSCALER_SHARPEN` | `0.3` | Unsharp mask ringan untuk output 2x native (`0` mematikan) |
| `REMOVAL_MODEL` | `isnet-general-use` | Model fallback background removal yang dikonversi ke NCNN saat build (`isnet-general-use`, `u2net`, `u2netp`) |
| `REMOVAL_DEVICE` | `auto` | `auto` (Vulkan hardware bila ada), `vulkan`, atau `cpu` |
| `REMOVAL_THREADS` | `4` | Thread NCNN CPU untuk jalur fallback |
| `REMOVAL_MAX_INPUT_SIDE` | `8192` | Batas sisi input background removal |
| `REMOVAL_DETAIL_PASS` | `true` | Jalankan ulang jaringan pada tile batas untuk rambut/detail halus |
| `REMOVAL_DARK_THRESHOLD` | `0.40` | Gambar dengan luminansi rata-rata di bawah ini mendapat pass kontras/CLAHE untuk segmentasi |
| `REMOVAL_ALPHA_BLACKPOINT` | `0.25` | Nilai alpha di bawah ini dianggap background untuk menghapus fringe/halo berwarna |
| `REMOVAL_BIREFNET` | `true` | Pakai BiRefNet full di GPU Vulkan; set `false` untuk memaksa ISNet |
| `REMOVAL_VISION_CLI` | `/opt/visioncpp/bin/vision-cli` | CLI vision.cpp yang dibundel di image backend |
| `REMOVAL_BIREFNET_GGUF` | `/opt/removal/models/BiRefNet-F16.gguf` | Bobot BiRefNet GGUF yang dibundel |
| `REMOVAL_BIREFNET_TIMEOUT` | `180` | Timeout per inferensi BiRefNet dalam detik |
| `REMOVAL_TILE` | `1024` | Ukuran crop detail pass (piksel) |
| `REMOVAL_TILE_BAND` | `128` | Lebar band batas yang boleh diperbaiki detail pass |
| `REMOVAL_TILE_STRIDE` | `640` | Stride overlap tile detail pass (piksel) |
| `REMOVAL_MAX_TILES` | `48` | Lewati detail pass jika membutuhkan lebih dari jumlah tile ini |

#### Build argument

Nilai ini ada di `backend/Dockerfile` dan bisa di-override dengan `--build-arg`:

| Argumen | Default | Arti |
| --- | --- | --- |
| `NCNN_VERSION` | `20261020` | Source ncnn untuk membangun `onnx2ncnn` |
| `REALESRGAN_VERSION` | `0.2.5.0` | Tag rilis resmi Real-ESRGAN |
| `REALESRGAN_ARCHIVE` | `realesrgan-ncnn-vulkan-20220424-ubuntu.zip` | Arsip model bawaan |
| `UPSCAYL_NCNN_VERSION` | `20251207-174704` | Rilis `upscayl-bin` |
| `VISIONCPP_VERSION` | `0.3.0` | Rilis vision.cpp untuk BiRefNet |
| `BIREFNET_MODEL_URL` | URL Acly BiRefNet F16 GGUF | Bobot BiRefNet |
| `REMOVAL_MODEL` | `isnet-general-use` | Model ONNX yang dikonversi ke NCNN untuk fallback |

`REALESRGAN_MODELS_DIR` adalah volume `realesrgan_models` di Compose. API melaporkan model
yang benar-benar tersedia; daftar model di UI diisi dari `/api/health`.

### API

- `GET /api/health` – status Redis/queue, limit, dan diagnostik upscaler/background removal.
- `GET /api/tools` – daftar tool CPU/GPU.
- `POST /api/jobs` – upload multipart (`file`, `tool`, `options` JSON), mengembalikan `202`.
- `GET /api/jobs/{id}` – status, progres, stage, error, dan metadata hasil.
- `GET /api/jobs/{id}/result` – unduh hasil.
- `DELETE /api/jobs/{id}` – minta pembatalan; worker mengecek flag cancel.
- Dokumentasi interaktif: `/api/docs`.

Contoh job CPU:

```bash
curl -F "file=@foto.jpg" \
     -F "tool=grayscale" \
     -F 'options={"format":"png","quality":90}' \
     http://localhost:8080/api/jobs
```

Contoh job AI upscale:

```bash
curl -F "file=@foto.jpg" \
     -F "tool=ai-upscale" \
     -F 'options={"scale":2,"model":"auto","tile":384,"format":"png","quality":92}' \
     http://localhost:8080/api/jobs
```

Polling job ID yang dikembalikan dengan `GET /api/jobs/{id}`; `download_url` tersedia saat
status `success`.

### Pengembangan

Frontend:

```bash
npm ci
npm run dev
```

Vite mem-proxy `/api` ke `http://127.0.0.1:8000`. Ubah lewat `VITE_DEV_API_URL` jika perlu.

Backend tanpa Docker:

```bash
cd backend
python -m venv .venv
. .venv/bin/activate
pip install -r requirements-dev.txt
export REDIS_URL=redis://127.0.0.1:6379/0
export DATA_DIR=./data
uvicorn app.main:app --reload --port 8000
```

Jalankan worker di terminal lain (dari `backend/` dengan virtualenv aktif):

```bash
rq worker cpu --url redis://127.0.0.1:6379/0
rq worker gpu --url redis://127.0.0.1:6379/0
```

Cara termudah menjalankan jalur AI adalah memakai image Docker; image berisi `upscayl-bin`,
model NCNN, vision.cpp, dan BiRefNet. Untuk run lokal, arahkan `REALESRGAN_BINARY` dan
`REALESRGAN_MODELS_DIR` ke rilis `upscayl-bin` lokal dan direktori model. Tanpa Vulkan, set
`UPSCALER_DEVICE=cpu` dan pasang Mesa lavapipe.

### Tes dan quality gate

Frontend:

```bash
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium   # sekali saja
npm run e2e
```

Backend, dari `backend/`:

```bash
pytest
```

Tes backend juga bisa dijalankan di dalam image:

```bash
docker build -t kisara-backend ./backend
docker run --rm -v "$PWD/backend:/src" -w /src --entrypoint sh kisara-backend \
  -c "pip install -q pytest==8.3.4 httpx==0.28.1 && python -m pytest -q"
```

Hasil saat ini:

- Frontend: 24 tes Vitest, 4 tes E2E Playwright, TypeScript typecheck, ESLint, dan production
  build lulus.
- Backend: 48 tes pytest mencakup algoritma CPU, validasi, cleanup, opsi, pemilihan tile,
  pemilihan model otomatis, deteksi output kosong, dan pengaman background removal.

### Troubleshooting

**AI upscale menghasilkan gambar putih/kosong**

- Backend memvalidasi output mentah Real-ESRGAN. Hasil yang hampir seragam dianggap gagal,
  dicoba ulang dengan tile lebih kecil, lalu fallback ke CPU Vulkan
  (`UPSCALER_CPU_FALLBACK=true`).
- Cek `docker compose logs worker-gpu` untuk error `upscayl-bin`, `vkQueueSubmit failed`, atau
  device Vulkan hilang. Pastikan `gpu_available=true` dan device Radeon/NVIDIA muncul di
  `/api/health`.
- Turunkan `REALESRGAN_TILE` ke `256` atau pakai 2x jika VRAM mendekati batas.
- Jika jalur GPU terus gagal, set `UPSCALER_DEVICE=cpu` agar tetap bisa bekerja sambil
  memperbaiki driver. Inferensi CPU asli tetapi jauh lebih lambat.
- Frontend menolak hasil kosong, HTML, atau yang tidak bisa di-decode sebelum preview/export.

**Frontend menampilkan “Server offline” atau 502 setelah redeploy**

Nginx me-resolve `backend:8000` per request lewat DNS Docker. Recreate stack dengan
`docker compose up -d --build`; jika ada reverse proxy di depan Kisara yang meng-cache DNS,
restart reverse proxy tersebut.

**GPU AMD tidak terdeteksi**

Ekspos `/dev/dri` dengan `docker-compose.amd.yml`, lalu cek:

```bash
docker compose -f docker-compose.yml -f docker-compose.amd.yml exec worker-gpu \
  sh -c 'vulkaninfo --summary | grep -E "deviceName|deviceType"'
```

`llvmpipe` berarti GPU tidak terlihat dan fallback CPU aktif. Pastikan user yang menjalankan
Docker bisa mengakses `/dev/dri/renderD*` (grup `render`) dan kernel host memuat `amdgpu`.

**Background removal tidak tersedia**

Rebuild image backend (`docker compose build --no-cache backend worker-gpu`) agar model NCNN
dikonversi dan BiRefNet GGUF plus runtime vision.cpp dibundel. `REMOVAL_MODEL` adalah build
argument, jadi mengubahnya perlu rebuild. Cek `/api/health` → `removal.available`,
`removal.engine`, dan `removal.device`.

Di host AMD, `removal.device` harus `vulkan` setelah `/dev/dri` dipetakan ke `backend` dan
`worker-gpu`. Jika tertulis `cpu`, ncnn hanya melihat Mesa lavapipe atau tidak melihat device
Vulkan; fallback ISNet tetap berjalan di CPU.

**Model tidak muncul di dropdown**

Worker menambahkan model bawaan ke volume `realesrgan_models` saat startup. Restart
`worker-gpu` dan cek log untuk `[kisara] Seeding ...`. Model kustom memerlukan file `.param`
dan `.bin`, dan nama filenya harus mengandung `x2`, `x3`, atau `x4`.

**Job tertahan di “queued”**

Pastikan `worker-cpu` / `worker-gpu` berjalan (`docker compose ps`), Redis sehat, dan antrean
belum mencapai `MAX_QUEUE_JOBS`. Periksa `docker compose logs redis worker-gpu`.

**File sementara tiba-tiba hilang**

Itu memang disengaja. Hasil kedaluwarsa setelah `JOB_TTL_SECONDS`; upload mendapat grace
period lebih panjang agar job GPU panjang tidak terputus. Naikkan TTL jika perlu jendela
unduh lebih lama.

**Disk penuh**

Hasil dan upload bersifat sementara, tetapi burst antrean tetap bisa memakai ruang. Cek
`docker system df`, turunkan `MAX_QUEUE_JOBS` atau `JOB_TTL_SECONDS`, dan hapus image tak
terpakai dengan `docker image prune`. `docker compose down -v` juga menghapus volume model dan
data sementara.

**Output AVIF gagal**

AVIF bergantung pada `pillow-avif-plugin` dan `avifenc` di image backend. Gunakan PNG/WebP/JPEG
atau rebuild image backend untuk memulihkan dependensi AVIF.

### Struktur direktori

Lihat bagian **Directory structure** di atas. Struktur utama:

```text
src/                        React UI dan pipeline browser
src/lib/api.ts              Client API job FastAPI
src/lib/server-tools.ts     Routing tool server dan payload
backend/app/main.py         Endpoint FastAPI
backend/app/tasks.py        Task RQ, progres, cancel
backend/app/queue.py        Helper Redis/RQ dan flag cancel
backend/app/storage.py      Validasi upload, penyimpanan sementara, cleanup
backend/app/processors/cpu.py            Algoritma CPU OpenCV/Pillow
backend/app/processors/background.py     Orkestrasi background removal
backend/app/processors/removal_engine.py Inferensi BiRefNet/ISNet dan refinement mask
backend/app/processors/upscale.py        Subprocess Real-ESRGAN NCNN Vulkan
backend/app/processors/common.py         Helper load/encode gambar
backend/docker/             Entrypoint worker dan seeding model
backend/tests/              Tes pytest
Dockerfile                  Build frontend + Nginx
docker/nginx.conf           Proxy statis + /api
docker-compose.yml          Deployment default (CPU / tanpa GPU NVIDIA)
docker-compose.gpu.yml      Override GPU NVIDIA
docker-compose.amd.yml      Override GPU AMD (Vulkan/RADV)
docker-compose.cpu.yml      Override paksa CPU
```

### Keamanan dan operasi

- **Tidak ada autentikasi.** Jalankan di jaringan tepercaya atau di belakang reverse proxy/VPN
  yang menambahkan autentikasi dan TLS.
- Hanya port frontend yang dipublikasikan; Redis dan worker tetap di jaringan internal Compose.
- Upload divalidasi dari format gambar yang benar-benar di-decode, bukan dari nama file.
- Nama file dibersihkan, path hasil dibatasi di direktori hasil, dan job memakai UUID.
- File sementara dihapus oleh loop cleanup dan setelah TTL.
- Service worker tidak pernah menyimpan response `/api/`.
- Karena Kisara berlisensi AGPL-3.0 dan disajikan sebagai layanan jaringan, sertakan source code
  yang sesuai untuk pengguna deployment-mu.

### Batasan yang diketahui

- Real-ESRGAN adalah model generatif. Ia merekonstruksi detail yang masuk akal dan bisa
  mengarang tekstur pada wajah atau teks. Gunakan pengaturan konservatif untuk materi arsip.
- Real-ESRGAN membutuhkan driver Vulkan yang berfungsi. Fallback CPU adalah inferensi neural
  asli, bukan resize, dan bisa sangat lambat untuk gambar besar.
- 2x memakai model native `x2plus`, bukan inferensi 4x lalu downscale. Model 4x dipakai untuk
  permintaan 4x.
- Worker GPU memproses satu job AI pada satu waktu secara default. Job GPU paralel memerlukan
  VRAM lebih besar dan kenaikan konkurensi yang disengaja.
- Background removal fallback dari BiRefNet ke ISNet, dan dari Vulkan ke CPU, tetapi BiRefNet
  sendiri tidak dijalankan di CPU.
- Output AVIF bergantung pada plugin Pillow AVIF dan `avifenc` di image backend.
- Batch export browser memproses job server satu per satu agar antrean tidak dibanjiri; setiap
  gambar memiliki status dan detail hasil sendiri.
- Model background removal lokal/on-device diunduh browser saat pertama kali dipakai.
- Binary GPU siap pakai menargetkan Linux x86-64. Server ARM belum didukung out of the box.
- File PNG 4x bisa besar (sekitar 10–15 MB untuk hasil 12 MP), wajar untuk output lossless.

### Lisensi dan upstream

Kisara adalah Free Software dengan lisensi **AGPL-3.0**. Repositori ini diturunkan dari
proyek Pixora upstream dan mempertahankan UI serta editing lokalnya. Lihat [`LICENSE`](LICENSE)
dan [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
