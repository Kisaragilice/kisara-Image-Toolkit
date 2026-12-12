# Kisara Image Toolkit

> **Browser-fast editing. Self-hosted CPU/GPU processing. Real AI upscaling.**
> **Editing cepat di browser. Pemrosesan CPU/GPU milik sendiri. AI upscaling asli.**

Kisara is a self-hosted image toolkit built on the upstream Pixora frontend. Lightweight
editing (crop, rotate, flip, brightness, contrast, preview, before/after comparison) stays in
the browser. Heavy work (compress, resize, convert, OpenCV filters, Real-ESRGAN NCNN
Vulkan upscaling and BiRefNet/ISNet background removal) runs on your own FastAPI + RQ server.

Kisara adalah image toolkit self-hosted yang dibangun dari frontend Pixora upstream. Editing
ringan tetap berjalan di browser. Pekerjaan berat (termasuk AI background removal) dijalankan
di server FastAPI + RQ milikmu sendiri.

- [English](#english)
- [Bahasa Indonesia](#bahasa-indonesia)

---

## English

### What is included

| Area | Tools | Where it runs |
| --- | --- | --- |
| Browser editing | Crop, rotate, flip, brightness, contrast, saturation, exposure, hue, temperature, blur, grayscale, sepia, invert, pixelate, vignette | Browser Canvas / Web Worker |
| Server CPU | Compress, resize, convert, grayscale, histogram equalize (CLAHE), denoise (non-local means), threshold (Otsu/fixed/adaptive), sharpen (unsharp mask) | FastAPI + RQ `cpu` worker, OpenCV + Pillow |
| Server AI background removal | Transparent PNG/WebP cutouts with guided-filter edge refinement, boundary detail pass, despeckle, hole-fill and edge colour decontamination | RQ `gpu` worker, BiRefNet full via vision.cpp Vulkan (ISNet NCNN CPU fallback) |
| Server GPU | Real-ESRGAN NCNN Vulkan 2x / 4x upscaling | RQ `gpu` worker, `upscayl-bin` |
| Browser AI (kept for offline/private use) | Local color cutout and on-device AI cutout (`@imgly/background-removal`) | Browser WebGPU/WASM |
| Workflow | Drag and drop, paste, multi-image queue, batch ZIP, before/after slider, dark/light theme, progress and cancel, temporary files | Browser + server |

There are **no mock buttons** and **no fake upscaler**. Auto mode runs the native
Real-ESRGAN `x2plus` model for 2x and `x4plus` for 4x, so a 2x request does not
compute a 4x image only to throw three quarters of it away. The conservative 2x
output gets a mild unsharp mask (`UPSCALER_SHARPEN=0.3`) to restore perceived
detail without obvious halos.

### Architecture

```text
Browser (React + Vite PWA)
  │  crop / rotate / flip / preview / before-after
  │  renders a temporary lossless PNG for server tools
  ▼
Nginx (static frontend + /api reverse proxy)
  ▼
FastAPI (validation, limits, job API)
  ▼
Redis (RQ broker)
  ├── worker-cpu  → OpenCV / Pillow jobs
  └── worker-gpu  → Real-ESRGAN NCNN Vulkan + ISNet background removal
                      ├── physical Vulkan GPU (NVIDIA / AMD RADV)
                      └── Mesa lavapipe CPU Vulkan fallback
```

Persistent volumes:

- `kisara_data` – temporary uploads and result files. Cleaned automatically.
- `realesrgan_models` – Real-ESRGAN model files, seeded once and reused across rebuilds.
- The background-removal models are baked into the backend image (under `/opt/removal/models`),
  so no request ever downloads a model: ISNet is converted from ONNX to NCNN at build time and
  BiRefNet full is shipped as GGUF for the vision.cpp Vulkan runtime.

### Key behavior

- Uploaded files and results are **temporary**. They are deleted by a periodic cleanup loop
  and after the configured retention window (`JOB_TTL_SECONDS`, default 30 minutes).
- Source uploads get a longer cleanup grace period than results so long GPU jobs are never
  cut off mid-read.
- Uploads are validated by their decoded image format, not by filename or client MIME type.
  PNG, JPEG, WebP and AVIF are accepted.
- Limits are enforced for bytes per upload, total pixels and longest side.
- Job IDs are UUIDs. Result download paths are contained inside the result directory.
- The PWA service worker never caches `/api/` responses.
- No account system, image history or permanent user image storage.
- AI upscaling is explicit: it starts only when the user clicks **Run AI upscale**. CPU tools
  (including server background removal) run automatically after a short debounce.
- The AI upscaler verifies that the GPU output is not a blank/near-uniform image. If a broken
  Vulkan driver or an out-of-VRAM tile produces white/black output, the job retries on the CPU
  Vulkan fallback instead of returning a blank file.
- One GPU worker runs one AI job at a time (RQ default concurrency `1`). Scale the GPU worker
  only if the card has enough VRAM for parallel inference. Batch exports also run one server
  job at a time and keep per-image status in the UI.
- Background removal prefers **BiRefNet full** on the Vulkan GPU through the bundled
  `vision.cpp` runtime (GGUF weights), which gives noticeably cleaner hair and fewer halos than
  the previous ISNet-only path. It uses the same Mesa RADV stack as the upscaler, so no ROCm is
  needed on AMD. When no hardware Vulkan device is available (or `REMOVAL_BIREFNET=false`) the
  job falls back to the ISNet NCNN network on the CPU. `REMOVAL_DEVICE=auto` picks a hardware
  Vulkan device and skips software rasterizers.
- The mask is post-processed before encoding: a guided filter aligns the alpha edge with the
  original RGB edges, the correction is limited to a narrow band around the boundary (so
  background bokeh cannot survive as a translucent haze), small foreground specks are removed
  and small enclosed holes are filled. Very dark images get an extra autocontrast + CLAHE pass
  used only for segmentation, so a dark subject is not missed while output pixels stay original.
- For images larger than the detail tile, the network is re-run on native-resolution crops that
  overlap the mask boundary and the results are merged with a per-pixel max. This recovers thin
  hair and small structures that are otherwise lost when the whole image is downscaled to the
  model's 1024px input. The pass is bounded by a tile cap so large images stay predictable.
- Semi-transparent edge pixels are colour-decontaminated (background colour spill removed) so the
  cutout does not show a fringe on a new background. Disable via `REMOVAL_DETAIL_PASS=false`.

### Requirements

- Docker Engine + Docker Compose v2.
- For NVIDIA GPU inference: an NVIDIA GPU, a compatible driver and
  [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/).
- For AMD GPU inference: an AMD GPU supported by Mesa RADV and `/dev/dri` exposed to Docker.
  No ROCm install is required: both Real-ESRGAN and background removal use Vulkan NCNN.
- For CPU-only inference: no GPU is required; the same neural network runs on Mesa lavapipe
  (Vulkan CPU). This is real inference, but much slower.
- Node.js is only needed for frontend development without Docker.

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

The backend image downloads the official Real-ESRGAN release once during build. On first start
the GPU worker copies the bundled models into the `realesrgan_models` volume.

### Quick start (NVIDIA GPU host)

```bash
cp .env.example .env
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --build
```

The GPU override adds the NVIDIA device reservation and requests the GPU path. Use it only on
hosts with an NVIDIA GPU, a compatible driver and the NVIDIA Container Toolkit.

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

This override sets `UPSCALER_DEVICE=cpu` even when a GPU is available.

### Common commands

```bash
docker compose ps
docker compose logs -f backend worker-cpu worker-gpu
docker compose down
docker compose down -v          # also removes temporary data and model volume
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
| `UPSCALER_DEVICE` | `auto` | `auto`, `gpu` or `cpu` |
| `UPSCALER_CPU_FALLBACK` | `true` | Retry on lavapipe when the GPU path fails |
| `REALESRGAN_MODEL` | `auto` | `auto` selects `realesrgan-x2plus` for 2x and `realesrgan-x4plus` for 4x |
| `REALESRGAN_TILE` | `384` | Default tile size to control VRAM |
| `REALESRGAN_MAX_TILE` | `384` | Safe tile cap; larger requested tiles are clamped and retried smaller on GPU |
| `REALESRGAN_THREADS` | `2:4:2` | NCNN load/proc/save threads |
| `UPSCALER_MAX_INPUT_PIXELS` | `16000000` | AI input pixel limit |
| `UPSCALER_MAX_INPUT_SIDE` | `4096` | AI input longest-side limit |
| `UPSCALER_MAX_OUTPUT_PIXELS` | `64000000` | Reject results above this many pixels |
| `UPSCALER_SHARPEN` | `0.3` | Mild unsharp mask applied to the native 2x output (`0` disables) |
| `REMOVAL_MODEL` | `isnet-general-use` | Background-removal model converted to NCNN at build time (`isnet-general-use`, `u2net`, `u2netp`) |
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

`REALESRGAN_MODELS_DIR` is `realesrgan_models` inside Compose. The API reports the actual
available models; the UI model list is populated from `/api/health`.

### API

- `GET /api/health` – Redis/queue status, limits, upscaler and background-removal diagnostics.
- `GET /api/tools` – available CPU/GPU tools.
- `POST /api/jobs` – multipart upload with `file`, `tool` and JSON `options`.
- `GET /api/jobs/{id}` – status, progress, stage, error and result metadata.
- `GET /api/jobs/{id}/result` – downloadable output file.
- `DELETE /api/jobs/{id}` – request cancellation; the worker checks the cancel flag.
- Interactive docs: `/api/docs`.

Example:

```bash
curl -F "file=@photo.jpg" \
     -F "tool=grayscale" \
     -F 'options={"format":"png","quality":90}' \
     http://localhost:8080/api/jobs
```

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

Real-ESRGAN inference needs the binary and models. The easiest development path is to use the
Docker image, or point `REALESRGAN_BINARY` and `REALESRGAN_MODELS_DIR` at a local `upscayl-bin`
release and model directory. Without a Vulkan device, set `UPSCALER_DEVICE=cpu` and install Mesa
lavapipe. The backend image converts the official `RealESRGAN_x2plus` checkpoint to NCNN at build
time; the compact `realesr-general-x4v3` model is also available as a faster, lower-VRAM option.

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
docker run --rm -v "$PWD/backend:/app" -w /app kisara-backend \
  sh -c "pip install -q pytest==8.3.4 httpx==0.28.1 && pytest -q"
```

The repository currently passes:

- Frontend: 23 Vitest tests, 4 Playwright end-to-end tests, TypeScript typecheck, ESLint and
  production build.
- Backend: 26 pytest tests covering CPU algorithms, validation, cleanup, options, blank-output
  detection and background-removal safeguards.

### Troubleshooting

**AI upscale returns a white/blank image**

- The backend now validates the raw Real-ESRGAN output. A near-uniform result is treated as a
  failed GPU render and retried with the CPU Vulkan fallback (`UPSCALER_CPU_FALLBACK=true`).
- Check `docker compose logs worker-gpu` for `upscayl-bin` errors or Vulkan device
  loss. Confirm `gpu_available=true` and the expected Radeon device in `/api/health`.
- If the GPU path keeps failing, set `UPSCALER_DEVICE=cpu` to force the real neural network on
  Mesa lavapipe while you fix the driver.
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

On an AMD host, `removal.device` should be `vulkan` once `/dev/dri` is mapped into
`backend` and `worker-gpu`. If it reports `cpu`, ncnn either sees only Mesa lavapipe or no
Vulkan device; the exact same network still runs on the CPU.

**Temporary files seem to disappear**

That is intentional. Results expire after `JOB_TTL_SECONDS`; uploads use a longer grace period
so long GPU jobs are not interrupted. Increase the TTL if you need a longer download window.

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
│   │       ├── background.py   U^2-Net server background removal
│   │       ├── upscale.py      Real-ESRGAN NCNN Vulkan subprocess
│   │       └── common.py       Image loading/encoding helpers
│   ├── docker/                 Worker entrypoints and model seeding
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

### Known limitations

- Real-ESRGAN requires a working Vulkan driver. CPU fallback is real neural inference, not a
  resize, and can be very slow on large images.
- The 2x option is a real 4x inference followed by a LANCZOS downscale, because the bundled
  NCNN model is 4x.
- AVIF output depends on the Pillow AVIF plugin and `avifenc` in the backend image.
- Browser batch export processes server jobs sequentially to avoid flooding the queue; each
  image has its own queued/processing/success/failed status and result details.
- The local/on-device background-removal model is still downloaded by the browser on first use.
  The server option uses an NCNN model converted and baked into the backend image at build time.
- Server background removal uses the GPU worker (NCNN Vulkan) and falls back to CPU inference
  when no hardware Vulkan device is available.

### License and upstream

Kisara is Free Software released under **AGPL-3.0**. This repository is derived from the
upstream Pixora project and keeps its UI and local editing work. See
[`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

---

## Bahasa Indonesia

### Ringkasan

Kisara adalah image toolkit self-hosted. Editing ringan di browser, pemrosesan berat di server
sendiri:

- **Browser:** crop, rotate, flip, brightness, contrast, preview, perbandingan before/after,
  drag-and-drop dan paste.
- **Server CPU:** compress, resize, convert, grayscale, histogram equalization (CLAHE),
  denoise, thresholding, sharpening, serta background removal AI (U^2-Net) dengan output PNG/WebP transparan.
- **Server GPU:** upscaling Real-ESRGAN NCNN Vulkan 2x/4x yang asli. Mode auto memakai
  model 2x native (`x2plus`) untuk 2x dan `x4plus` untuk 4x, jadi permintaan 2x tidak
  menghitung gambar 4x lalu membuang 75%-nya. Jika GPU tidak tersedia, jaringan yang sama
  dijalankan lewat Mesa lavapipe (Vulkan CPU). Tidak ada upscaler palsu.
- **UI:** kategori tools, tema gelap/terang, progres, pembatalan, unduh hasil, notifikasi
  status, dan batch ZIP.
- **Privasi:** tidak ada akun, riwayat gambar permanen, atau penyimpanan gambar pengguna.
  File sementara dihapus otomatis.
- **GPU:** satu worker GPU memproses satu job AI pada satu waktu (konkurensi RQ default `1`).

### Arsitektur

```text
Browser React/Vite
  → Nginx (frontend statis + proxy /api)
  → FastAPI (validasi + API job)
  → Redis/RQ
      ├── worker-cpu  (OpenCV/Pillow)
      └── worker-gpu  (Real-ESRGAN NCNN Vulkan + ISNet background removal, GPU fisik / lavapipe CPU)
```

Volume persisten:

- `kisara_data` – upload dan hasil sementara, dibersihkan otomatis.
- `realesrgan_models` – model Real-ESRGAN, di-seed sekali dan dipakai ulang.
- Model background removal dikonversi dari ONNX ke NCNN saat build dan dibundel di image
  backend (`/opt/removal/models`), jadi tidak ada unduhan model saat request.

### Menjalankan dengan Docker (default: CPU / tanpa GPU NVIDIA)

```bash
cp .env.example .env
docker compose up -d --build
```

Buka `http://localhost:8080` atau port sesuai `APP_PORT`.

File Compose default tidak melakukan reservasi perangkat NVIDIA, jadi bisa langsung jalan di
server CPU-only, server AMD, atau mesin tanpa NVIDIA Container Toolkit. Jika tidak ada GPU,
Real-ESRGAN memakai Mesa lavapipe (Vulkan CPU). AI upscaling tetap asli, tetapi jauh lebih
lambat.

Image backend mengunduh rilis resmi Real-ESRGAN dan `upscayl-bin` saat build, lalu mengonversi
model 2x native ke NCNN di tahap build. Worker GPU menyalin model ke volume persisten saat
pertama kali start (model baru ditambahkan tanpa menimpa model milik pengguna).

### Menjalankan dengan GPU NVIDIA

```bash
cp .env.example .env
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --build
```

Override GPU menambahkan reservasi perangkat NVIDIA dan meminta jalur GPU. Gunakan hanya di
host dengan GPU NVIDIA, driver yang kompatibel, dan NVIDIA Container Toolkit.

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

Override ini memakai `UPSCALER_DEVICE=cpu` walaupun GPU tersedia.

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
| `UPSCALER_DEVICE` | `auto` | `auto`, `gpu`, atau `cpu` |
| `UPSCALER_CPU_FALLBACK` | `true` | Fallback ke lavapipe jika GPU gagal |
| `REALESRGAN_MODEL` | `auto` | `auto` memakai `realesrgan-x2plus` untuk 2x dan `realesrgan-x4plus` untuk 4x |
| `REALESRGAN_TILE` | `384` | Ukuran tile default untuk mengontrol VRAM |
| `REALESRGAN_MAX_TILE` | `384` | Batas tile aman; permintaan lebih besar di-clamp dan dicoba ulang di GPU dengan tile lebih kecil |
| `REALESRGAN_THREADS` | `2:4:2` | Thread NCNN load/proses/simpan |
| `UPSCALER_MAX_INPUT_PIXELS` | `16000000` | Batas piksel input AI |
| `UPSCALER_MAX_INPUT_SIDE` | `4096` | Batas sisi input AI |
| `UPSCALER_MAX_OUTPUT_PIXELS` | `64000000` | Tolak hasil di atas jumlah piksel ini |
| `UPSCALER_SHARPEN` | `0.3` | Unsharp mask ringan untuk output 2x native (`0` mematikan) |

### API

- `GET /api/health` – status Redis/queue, limit dan diagnostik upscaler.
- `GET /api/tools` – daftar tool CPU/GPU.
- `POST /api/jobs` – upload multipart (`file`, `tool`, `options` JSON).
- `GET /api/jobs/{id}` – status, progres, stage, error dan metadata hasil.
- `GET /api/jobs/{id}/result` – unduh hasil.
- `DELETE /api/jobs/{id}` – minta pembatalan.
- Dokumentasi interaktif: `/api/docs`.

Contoh:

```bash
curl -F "file=@foto.jpg" \
     -F "tool=grayscale" \
     -F 'options={"format":"png","quality":90}' \
     http://localhost:8080/api/jobs
```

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

Jalankan worker di terminal lain:

```bash
rq worker cpu --url redis://127.0.0.1:6379/0
rq worker gpu --url redis://127.0.0.1:6379/0
```

Untuk Real-ESRGAN di luar Docker, arahkan `REALESRGAN_BINARY` dan `REALESRGAN_MODELS_DIR` ke
rilis lokal. Tanpa Vulkan, pasang Mesa lavapipe dan set `UPSCALER_DEVICE=cpu`.

### Tes dan quality gate

```bash
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium   # sekali saja
npm run e2e
cd backend && pytest
```

Hasil saat ini: 23 tes Vitest, 4 tes E2E Playwright dan 26 tes backend lulus; typecheck, lint
dan production build juga lulus.

### Struktur direktori

Lihat bagian **Directory structure** di atas. Struktur utama:

```text
src/                 React UI dan pipeline browser
src/lib/api.ts       Client API job FastAPI
src/lib/server-tools.ts  Routing tool server dan payload
backend/app/main.py  Endpoint FastAPI
backend/app/tasks.py Task RQ, progres, cancel
backend/app/processors/cpu.py         Algoritma CPU
backend/app/processors/background.py  Background removal U^2-Net
backend/app/processors/upscale.py     Real-ESRGAN Vulkan
backend/tests/       Tes pytest
Dockerfile           Build frontend + Nginx
docker/nginx.conf    Proxy statis + /api
docker-compose.yml   Deployment default (CPU / tanpa GPU NVIDIA)
docker-compose.gpu.yml  Override GPU NVIDIA
docker-compose.amd.yml  Override GPU AMD (Vulkan/RADV)
docker-compose.cpu.yml  Override paksa CPU
```

### Keamanan dan operasi

- **Tidak ada autentikasi.** Jalankan di jaringan tepercaya atau di belakang reverse proxy/VPN
  yang menambahkan autentikasi dan TLS.
- Hanya port frontend yang dipublikasikan; Redis dan worker tetap di jaringan internal Compose.
- Upload divalidasi dari format gambar yang benar-benar di-decode, bukan dari nama file.
- Nama file dibersihkan, path hasil dibatasi di direktori hasil, dan job memakai UUID.
- File sementara dihapus oleh loop cleanup dan setelah TTL.
- Service worker tidak pernah menyimpan response `/api/`.

### Batasan yang diketahui

- Real-ESRGAN membutuhkan driver Vulkan yang berfungsi. Fallback CPU adalah inferensi neural
  asli, bukan resize, dan bisa sangat lambat.
- Opsi 2x menjalankan inferensi 4x asli lalu downscale LANCZOS, karena model NCNN yang
  dibundel adalah 4x.
- Output AVIF bergantung pada plugin Pillow AVIF dan `avifenc` di image backend.
- Background removal server berjalan di worker GPU memakai NCNN Vulkan dan otomatis memakai
  CPU bila tidak ada perangkat Vulkan hardware. Upscaler Real-ESRGAN dan cutout memakai stack
  Mesa RADV yang sama. Cutout lokal dan AI on-device di browser tetap tersedia.
- Batch export memproses job server satu per satu agar antrean tidak dibanjiri; setiap gambar
  memiliki status dan detail hasil sendiri.
- Output AI upscale divalidasi agar tidak mengembalikan file putih/kosong. Hasil yang hampir
  seragam dianggap gagal dan dicoba ulang dengan fallback CPU Vulkan.

### Lisensi dan upstream

Kisara adalah Free Software dengan lisensi **AGPL-3.0**. Repositori ini diturunkan dari
proyek Pixora upstream dan mempertahankan UI serta editing lokalnya. Lihat [`LICENSE`](LICENSE)
dan [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
