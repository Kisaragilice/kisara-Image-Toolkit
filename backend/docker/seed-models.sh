#!/bin/sh
set -eu

SOURCE="${REALESRGAN_BUNDLED_MODELS_DIR:-/opt/realesrgan/models}"
DEST="${REALESRGAN_MODELS_DIR:-/models}"

mkdir -p "$DEST"

if [ ! -f "$DEST/realesrgan-x4plus.param" ] || [ ! -f "$DEST/realesrgan-x4plus.bin" ]; then
  echo "[kisara] Seeding Real-ESRGAN models into $DEST"
  cp -a "$SOURCE"/. "$DEST"/
else
  echo "[kisara] Real-ESRGAN models already present in $DEST"
fi

# Fail early with a clear message instead of a broken GPU worker.
if [ ! -f "$DEST/realesrgan-x4plus.param" ]; then
  echo "[kisara] ERROR: Real-ESRGAN model files are missing." >&2
  exit 1
fi
