#!/usr/bin/env bash
# Stable entrypoint baked into the rootfs. The Android supervisor / run-rootfs.sh
# should exec this; it must not perform network installs.
set -euo pipefail
cd /opt/cypher-md
export NODE_ENV="${NODE_ENV:-production}"
export PORT="${PORT:-10000}"
# Local engine mode defaults (Phase 2 will make these authoritative)
export STORAGE_MODE="${STORAGE_MODE:-file}"
exec node src/server.js
