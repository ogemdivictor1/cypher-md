#!/usr/bin/env bash
# Extract and run a built CypherMD rootfs artifact via proot (on the phone, before APK).
# Usage: bash deploy/proot/run-rootfs.sh <artifact.tar.xz> [--cmd '<command>']
# Default: starts the engine (start-cypher.sh). Use --cmd for ad-hoc checks.
set -euo pipefail

ARTIFACT="${1:-}"
shift || true
CMD=""
while [ $# -gt 0 ]; do
  case "$1" in
    --cmd) CMD="${2:-}"; shift 2 ;;
    *) echo "Unknown arg: $1" >&2; exit 1 ;;
  esac
done

[ -n "$ARTIFACT" ] || { echo "Usage: $0 <artifact.tar.xz> [--cmd '<command>']" >&2; exit 1; }
[ -f "$ARTIFACT" ] || { echo "ERROR: artifact not found: $ARTIFACT" >&2; exit 1; }
command -v proot >/dev/null 2>&1 || { echo "ERROR: proot not found" >&2; exit 1; }

LINK_ARGS=()
if proot --help 2>&1 | grep -q -- '--link2symlink'; then LINK_ARGS=(--link2symlink); fi

RUN_BASE="${RUN_BASE:-$HOME/cypher-build/run}"
NAME="$(basename "$ARTIFACT" .tar.xz)"
ROOT="$RUN_BASE/$NAME"

if [ ! -d "$ROOT/opt/cypher-md" ]; then
  echo "==> Extracting $ARTIFACT to $ROOT"
  mkdir -p "$ROOT"
  proot "${LINK_ARGS[@]}" tar -C "$ROOT" -xJf "$ARTIFACT"
fi

# Refresh DNS each run
rm -f "$ROOT/etc/resolv.conf" 2>/dev/null || true
printf 'nameserver 1.1.1.1\nnameserver 8.8.8.8\n' > "$ROOT/etc/resolv.conf"

# Keep sessions/data persistent across runs of the same extracted rootfs.
# (APK will map these to app-private storage instead.)
mkdir -p "$ROOT/opt/cypher-md/sessions" "$ROOT/opt/cypher-md/data" "$ROOT/opt/cypher-md/temp"

if [ -z "$CMD" ]; then
  CMD="/bin/bash /opt/cypher-md/start-cypher.sh"
fi

echo "==> Starting: $CMD"
echo "    root: $ROOT"
unset LD_PRELOAD || true
exec proot "${LINK_ARGS[@]}" -0 -r "$ROOT" \
  -b /dev -b /proc -b /sys \
  -w /opt/cypher-md \
  /usr/bin/env -i HOME=/root TERM=xterm-256color \
  PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  PORT="${PORT:-10000}" \
  STORAGE_MODE="${STORAGE_MODE:-file}" \
  /bin/bash -lc "$CMD"
