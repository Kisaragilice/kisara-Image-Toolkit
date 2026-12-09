#!/bin/sh
set -eu

exec rq worker cpu --url "${REDIS_URL}" --logging_level INFO --worker-ttl 600
