#!/bin/sh
set -eu

SOURCE="${REALESRGAN_BUNDLED_MODELS_DIR:-/opt/realesrgan/models}"
DEST="${REALESRGAN_MODELS_DIR:-/models}"

mkdir -p "$DEST"

# Copy each bundled model once. Copying file-by-file (instead of only when the
# whole directory is missing) means new models such as realesrgan-x2plus are
# picked up on existing persistent volumes without overwriting user models.
seeded=0
for source in "$SOURCE"/*.param "$SOURCE"/*.bin; do
  [ -f "$source" ] || continue
  name="$(basename "$source")"
  if [ ! -f "$DEST/$name" ]; then
    echo "[kisara] Seeding $name"
    cp -a "$source" "$DEST/$name"
    seeded=1
  fi
done

if [ "$seeded" -eq 0 ]; then
  echo "[kisara] Upscaler models already present in $DEST"
fi

# Fail early with a clear message instead of a broken GPU worker.
if [ ! -f "$DEST/realesrgan-x4plus.param" ]; then
  echo "[kisara] ERROR: Real-ESRGAN model files are missing." >&2
  exit 1
fi
