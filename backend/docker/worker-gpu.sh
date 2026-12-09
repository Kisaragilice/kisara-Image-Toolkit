#!/bin/sh
set -eu

# Copy the bundled models into the persistent volume exactly once. Updating the
# image later does not overwrite a user-managed model volume.
/bin/sh /app/docker/seed-models.sh

# RQ's default Worker concurrency is 1, so only one GPU job runs at a time.
# Scale this service only if the GPU has enough VRAM for parallel inference.
exec rq worker gpu --url "${REDIS_URL}" --logging_level INFO --worker-ttl 600
