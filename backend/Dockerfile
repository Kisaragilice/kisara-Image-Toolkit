# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# Build onnx2ncnn (a small C++ tool from the ncnn source tree). The prebuilt
# ncnn release zip does not include it, and background-removal models must be
# converted from ONNX to the ncnn param/bin format at build time.
# ---------------------------------------------------------------------------
FROM debian:bookworm-slim AS onnx2ncnn-build

ARG NCNN_VERSION=20261020

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        curl \
        unzip \
        cmake \
        build-essential \
        libprotobuf-dev \
        protobuf-compiler \
    && rm -rf /var/lib/apt/lists/*

RUN set -eux; \
    curl -fL --retry 4 --retry-delay 3 \
        "https://github.com/Tencent/ncnn/releases/download/${NCNN_VERSION}/ncnn-${NCNN_VERSION}-full-source.zip" \
        -o /tmp/ncnn.zip; \
    mkdir -p /tmp/ncnn; \
    unzip -q /tmp/ncnn.zip -d /tmp/ncnn; \
    rm -f /tmp/ncnn.zip; \
    grep -q 'add_subdirectory(onnx)' /tmp/ncnn/tools/CMakeLists.txt \
        || echo 'add_subdirectory(onnx)' >> /tmp/ncnn/tools/CMakeLists.txt

RUN cmake -S /tmp/ncnn -B /tmp/ncnn/build \
        -DCMAKE_BUILD_TYPE=Release \
        -DNCNN_VULKAN=OFF \
        -DNCNN_BUILD_EXAMPLES=OFF \
        -DNCNN_BUILD_BENCHMARK=OFF \
        -DNCNN_BUILD_TESTS=OFF \
    && cmake --build /tmp/ncnn/build --target onnx2ncnn -j"$(nproc)" \
    && install -m 0755 /tmp/ncnn/build/tools/onnx/onnx2ncnn /onnx2ncnn

# ---------------------------------------------------------------------------
# Convert the rembg ONNX checkpoint to ncnn. This stage is discarded; only the
# resulting .param/.bin/.json files are copied into the runtime image.
# ---------------------------------------------------------------------------
FROM python:3.12-slim-bookworm AS removal-models

ARG REMOVAL_MODEL=isnet-general-use

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libprotobuf32 \
    && rm -rf /var/lib/apt/lists/*

COPY --from=onnx2ncnn-build /onnx2ncnn /usr/local/bin/onnx2ncnn
COPY docker/prepare-removal-model.py /usr/local/bin/prepare-removal-model.py

RUN pip install --no-cache-dir onnx onnxsim \
    && python /usr/local/bin/prepare-removal-model.py \
        --model "$REMOVAL_MODEL" \
        --output-dir /opt/removal/models \
        --onnx2ncnn /usr/local/bin/onnx2ncnn \
    && test -f "/opt/removal/models/${REMOVAL_MODEL}.param" \
    && test -f "/opt/removal/models/${REMOVAL_MODEL}.bin"

# ---------------------------------------------------------------------------
# Convert Real-ESRGAN x2plus to ncnn. The official release has no 2x photo
# model, and running a 4x model then downscaling wastes ~4x the GPU time.
# ---------------------------------------------------------------------------
FROM python:3.12-slim-bookworm AS upscale-models

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libprotobuf32 \
    && rm -rf /var/lib/apt/lists/*

COPY --from=onnx2ncnn-build /onnx2ncnn /usr/local/bin/onnx2ncnn
COPY docker/prepare-upscale-model.py /usr/local/bin/prepare-upscale-model.py

RUN pip install --no-cache-dir onnx onnxsim \
    && python /usr/local/bin/prepare-upscale-model.py \
        --output-dir /opt/upscale-models \
        --onnx2ncnn /usr/local/bin/onnx2ncnn \
    && test -f /opt/upscale-models/realesrgan-x2plus.param \
    && test -f /opt/upscale-models/realesrgan-x2plus.bin

# ---------------------------------------------------------------------------
# Runtime image
# ---------------------------------------------------------------------------
FROM python:3.12-slim-bookworm

ARG REALESRGAN_VERSION=0.2.5.0
ARG REALESRGAN_ARCHIVE=realesrgan-ncnn-vulkan-20220424-ubuntu.zip
ARG UPSCAYL_NCNN_VERSION=20251207-174704
ARG VISIONCPP_VERSION=0.3.0
ARG BIREFNET_MODEL_URL=https://huggingface.co/Acly/BiRefNet-GGUF/resolve/main/BiRefNet-F16.gguf

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    DEBIAN_FRONTEND=noninteractive \
    NVIDIA_VISIBLE_DEVICES=all \
    NVIDIA_DRIVER_CAPABILITIES=all \
    REMOVAL_MODEL_DIR=/opt/removal/models

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        curl \
        unzip \
        libgl1 \
        libglib2.0-0 \
        libgomp1 \
        libvulkan1 \
        mesa-vulkan-drivers \
        vulkan-tools \
        libavif-bin \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Bake the NCNN background-removal model (converted in the stage above) into
# the image so jobs never download anything at request time.
COPY --from=removal-models /opt/removal /opt/removal

# BiRefNet full runs on the Vulkan GPU through vision.cpp (ggml backend). The
# runtime is a small self-contained tarball; the GGUF weights are baked in so
# jobs never download a model at request time. ISNet remains the CPU fallback.
RUN set -eux; \
    curl -fL --retry 4 --retry-delay 3 \
        "https://github.com/Acly/vision.cpp/releases/download/v${VISIONCPP_VERSION}/visioncpp-linux-x64-${VISIONCPP_VERSION}.tar.gz" \
        -o /tmp/visioncpp.tar.gz; \
    mkdir -p /opt/visioncpp; \
    tar -xzf /tmp/visioncpp.tar.gz -C /opt/visioncpp; \
    rm -f /tmp/visioncpp.tar.gz; \
    test -x /opt/visioncpp/bin/vision-cli; \
    test -f /opt/visioncpp/bin/libggml-vulkan.so; \
    curl -fL --retry 4 --retry-delay 3 \
        "${BIREFNET_MODEL_URL}" \
        -o /opt/removal/models/BiRefNet-F16.gguf; \
    test -s /opt/removal/models/BiRefNet-F16.gguf

# The official Real-ESRGAN release bundles the executable and the BSD-licensed
# 4x/anime models. The worker entrypoint copies them into the persistent volume.
RUN set -eux; \
    curl -fL --retry 4 --retry-delay 3 \
        "https://github.com/xinntao/Real-ESRGAN/releases/download/v${REALESRGAN_VERSION}/${REALESRGAN_ARCHIVE}" \
        -o /tmp/realesrgan.zip; \
    mkdir -p /tmp/realesrgan /opt/realesrgan/models; \
    unzip -q /tmp/realesrgan.zip -d /tmp/realesrgan; \
    BIN="$(find /tmp/realesrgan -maxdepth 3 -type f -name realesrgan-ncnn-vulkan | head -n 1)"; \
    MODELS="$(find /tmp/realesrgan -maxdepth 3 -type d -name models | head -n 1)"; \
    test -n "$BIN"; test -n "$MODELS"; \
    install -m 0755 "$BIN" /opt/realesrgan/realesrgan-ncnn-vulkan; \
    cp -a "$MODELS"/. /opt/realesrgan/models/; \
    rm -rf /tmp/realesrgan /tmp/realesrgan.zip; \
    test -f /opt/realesrgan/models/realesrgan-x4plus.param

# The upscayl-ncnn CLI is a small, actively maintained Vulkan frontend for the
# same ncnn models. Unlike the 2022 Real-ESRGAN binary it can load the x2plus
# network and writes the requested output scale directly, avoiding a huge 4x
# intermediate file when the user asks for 2x.
RUN set -eux; \
    curl -fL --retry 4 --retry-delay 3 \
        "https://github.com/upscayl/upscayl-ncnn/releases/download/${UPSCAYL_NCNN_VERSION}/upscayl-bin-${UPSCAYL_NCNN_VERSION}-linux.zip" \
        -o /tmp/upscayl.zip; \
    mkdir -p /tmp/upscayl /opt/upscayl; \
    unzip -q /tmp/upscayl.zip -d /tmp/upscayl; \
    BIN="$(find /tmp/upscayl -maxdepth 3 -type f -name upscayl-bin | head -n 1)"; \
    test -n "$BIN"; \
    install -m 0755 "$BIN" /opt/upscayl/upscayl-bin; \
    rm -rf /tmp/upscayl /tmp/upscayl.zip; \
    test -x /opt/upscayl/upscayl-bin

# Bake in the x2plus model and the compact general model. Both are BSD-licensed
# Real-ESRGAN checkpoints, so the model volume stays redistributable.
COPY --from=upscale-models /opt/upscale-models /opt/upscale-models
RUN set -eux; \
    cp -a /opt/upscale-models/. /opt/realesrgan/models/; \
    curl -fL --retry 4 --retry-delay 3 \
        "https://raw.githubusercontent.com/upscayl/custom-models/main/models/RealESRGAN_General_x4_v3.param" \
        -o /opt/realesrgan/models/realesr-general-x4v3.param; \
    curl -fL --retry 4 --retry-delay 3 \
        "https://raw.githubusercontent.com/upscayl/custom-models/main/models/RealESRGAN_General_x4_v3.bin" \
        -o /opt/realesrgan/models/realesr-general-x4v3.bin; \
    test -s /opt/realesrgan/models/realesrgan-x2plus.param; \
    test -s /opt/realesrgan/models/realesr-general-x4v3.param

COPY app ./app
COPY docker ./docker
RUN chmod +x /app/docker/*.sh

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=5 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3).read()" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
