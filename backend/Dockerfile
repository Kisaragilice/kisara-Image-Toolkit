# syntax=docker/dockerfile:1
FROM python:3.12-slim-bookworm

ARG REALESRGAN_VERSION=0.2.5.0
ARG REALESRGAN_ARCHIVE=realesrgan-ncnn-vulkan-20220424-ubuntu.zip

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    DEBIAN_FRONTEND=noninteractive \
    NVIDIA_VISIBLE_DEVICES=all \
    NVIDIA_DRIVER_CAPABILITIES=all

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

# Bake the small U^2-Net background-removal checkpoint into the image so jobs
# never download a model at request time.
ENV U2NET_HOME=/opt/rembg
RUN mkdir -p "$U2NET_HOME" \
    && python -c "from rembg import new_session; new_session('u2netp')" \
    && test -f "$U2NET_HOME/u2netp.onnx"

# The official Real-ESRGAN NCNN Vulkan release bundles the executable and all
# three models. The worker entrypoint copies them into the persistent volume.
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

COPY app ./app
COPY docker ./docker
RUN chmod +x /app/docker/*.sh

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=5 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3).read()" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
