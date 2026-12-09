#!/usr/bin/env bash
# Build a CypherMD runtime rootfs for one architecture (armhf or arm64).
#
# Two guest runners:
#   * Termux/Android : proot (+ --link2symlink), qemu not needed on ARM hosts
#   * Linux PC/WSL    : chroot + kernel binfmt (proot 5.1 breaks statx, so avoid it)
#
# Usage:
#   bash deploy/proot/build-rootfs.sh <armhf|arm64>
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=versions.env
. "$SCRIPT_DIR/versions.env"

ARCH="${1:-}"
require_arch "$ARCH"

DEB_ARCH="$(arch_debian "$ARCH")"
NODE_ARCH="$(arch_node "$ARCH")"
ABI="$(arch_abi "$ARCH")"

HOST_ARCH="$(uname -m)"
ON_ANDROID=0
command -v getprop >/dev/null 2>&1 && ON_ANDROID=1

if [ "$ARCH" = "armhf" ] && [ "$ON_ANDROID" -eq 1 ] && [ "$HOST_ARCH" = "aarch64" ]; then
  ABILIST="$(getprop ro.product.cpu.abilist 2>/dev/null || true)"
  case " $ABILIST " in
    *" armeabi-v7a "*) echo "==> host supports armeabi-v7a (32-bit compat OK)" ;;
    *) echo "ERROR: this ROM does not expose armeabi-v7a; build armhf on a 32-bit device." >&2
       echo "       abilist='${ABILIST}'" >&2; exit 1 ;;
  esac
fi

# ---------------------------------------------------------------- guest runner
MODE="proot"
if [ "$ON_ANDROID" -eq 0 ] && [ "$(id -u)" -eq 0 ] && command -v chroot >/dev/null 2>&1; then
  MODE="chroot"
fi

PROOT_QEMU="${PROOT_QEMU:-}"
LINK_ARGS=()
QEMU_ARGS=()

if [ "$MODE" = "proot" ]; then
  if proot --help 2>&1 | grep -q -- '--link2symlink'; then LINK_ARGS=(--link2symlink); fi
  if [ "$HOST_ARCH" != "aarch64" ] && [ "$HOST_ARCH" != "armv7l" ]; then
    case "$ARCH" in
      arm64) PROOT_QEMU="${PROOT_QEMU:-/usr/bin/qemu-aarch64-static}" ;;
      armhf) PROOT_QEMU="${PROOT_QEMU:-/usr/bin/qemu-arm-static}" ;;
    esac
    [ -x "$PROOT_QEMU" ] || { echo "ERROR: $PROOT_QEMU not found (apt-get install qemu-user-static)" >&2; exit 1; }
    QEMU_ARGS=(-q "$PROOT_QEMU")
    echo "==> proot cross-run on $HOST_ARCH via $PROOT_QEMU"
  fi
else
  case "$ARCH" in
    armhf) QEMU_BIN="/usr/bin/qemu-arm-static"; BINFMT_NAME="qemu-arm"
           MAGIC='\x7fELF\x01\x01\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00\x02\x00\x28\x00' ;;
    arm64) QEMU_BIN="/usr/bin/qemu-aarch64-static"; BINFMT_NAME="qemu-aarch64"
           MAGIC='\x7fELF\x02\x01\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00\x02\x00\xb7\x00' ;;
  esac
  MASK='\xff\xff\xff\xff\xff\xff\xff\x00\xff\xff\xff\xff\xff\xff\xff\xff\xfe\xff\xff\xff'
  [ -x "$QEMU_BIN" ] || { echo "ERROR: $QEMU_BIN not found (apt-get install qemu-user-static)" >&2; exit 1; }
  if [ ! -e "/proc/sys/fs/binfmt_misc/$BINFMT_NAME" ]; then
    printf ':name:M::magic:mask:bin:F' | sed "s|name|$BINFMT_NAME|; s|magic|$MAGIC|; s|mask|$MASK|; s|bin|$QEMU_BIN|" \
      > /proc/sys/fs/binfmt_misc/register 2>/dev/null \
      || { echo "ERROR: cannot register binfmt handler for $ARCH (need root + binfmt_misc)" >&2; exit 1; }
  fi
  echo "==> chroot build on $HOST_ARCH via kernel binfmt ($BINFMT_NAME)"
fi

ROOTFS_URL="${ROOTFS_BASE_URL}/${DEB_ARCH}/default/${ROOTFS_DATE}/rootfs.tar.xz"
DATE_SAFE="${ROOTFS_DATE//:/}"
ARTIFACT_BASENAME="cypher-md-rootfs-${ARCH}-bookworm-${DATE_SAFE}"

echo "==> CypherMD Phase 1 build: arch=${ARCH} deb=${DEB_ARCH} node=${NODE_ARCH} abi=${ABI}"
echo "    rootfs:  ${ROOTFS_URL}"
echo "    payload: ${PAYLOAD_DIR}"
echo "    work:    ${WORK_DIR}"

command -v curl >/dev/null 2>&1 || { echo "ERROR: curl not found"; exit 1; }
command -v tar  >/dev/null 2>&1 || { echo "ERROR: tar not found"; exit 1; }
[ -d "$PAYLOAD_DIR" ] || { echo "ERROR: PAYLOAD_DIR does not exist: $PAYLOAD_DIR"; exit 1; }
[ -f "$PAYLOAD_DIR/package.json" ] || { echo "ERROR: PAYLOAD_DIR missing package.json: $PAYLOAD_DIR"; exit 1; }

mkdir -p "$WORK_DIR" "$OUT_DIR"
ROOT="$WORK_DIR/rootfs-${ARCH}"
DL="$WORK_DIR/downloads"
mkdir -p "$DL"

ROOTFS_TAR="$DL/debian-${DEBIAN_SUITE}-${DEB_ARCH}-${DATE_SAFE}.tar.xz"
if [ ! -f "$ROOTFS_TAR" ]; then
  echo "==> Downloading Debian rootfs..."
  curl -fsSL --retry 3 -o "$ROOTFS_TAR" "$ROOTFS_URL"
else
  echo "==> Reusing cached rootfs: $ROOTFS_TAR"
fi

echo "==> Extracting rootfs to $ROOT"
rm -rf "$ROOT"
mkdir -p "$ROOT"
# Device nodes cannot be created as a normal user on Android; we bind host /dev,
# /proc, /sys at runtime instead. tar exit 2 = "some files differ" (harmless here).
set +e
tar -C "$ROOT" -xJf "$ROOTFS_TAR" \
  --exclude='./dev/*' --exclude='./proc/*' --exclude='./sys/*' --no-same-owner
RC=$?
set -e
if [ "$RC" -ne 0 ] && [ "$RC" -ne 2 ]; then
  echo "ERROR: rootfs extraction failed (tar exit $RC)" >&2
  exit "$RC"
fi
mkdir -p "$ROOT/dev" "$ROOT/proc" "$ROOT/sys"

echo "==> Staging payload and setup scripts"
rm -rf "$ROOT$APP_DIR"
mkdir -p "$ROOT$APP_DIR" "$ROOT/opt/cypher-setup"
tar -C "$PAYLOAD_DIR" \
  --exclude='./.git' \
  --exclude='./.github' \
  --exclude='./.env' \
  --exclude='./node_modules' \
  --exclude='./sessions' \
  --exclude='./data' \
  --exclude='./temp' \
  --exclude='./cache' \
  --exclude='./logs' \
  --exclude='./db' \
  --exclude='./auth_info' \
  --exclude='./deploy' \
  --exclude='./warp.conf' \
  --exclude='./allowed_numbers.json' \
  --exclude='./vv_data.json' \
  --exclude='./licenses.json' \
  --exclude='./*-player-script.js' \
  --exclude='./Dockerfile' \
  --exclude='./fly.toml' \
  --exclude='./.dockerignore' \
  --exclude='./AGENTS.md' \
  -cf - . | tar -C "$ROOT$APP_DIR" -xf -
cp "$SCRIPT_DIR/versions.env" "$ROOT/opt/cypher-setup/versions.env"
cp "$SCRIPT_DIR/setup-inside.sh" "$ROOT/opt/cypher-setup/setup-inside.sh"
cp "$SCRIPT_DIR/verify-inside.sh" "$ROOT/opt/cypher-setup/verify-inside.sh"
cp "$SCRIPT_DIR/entrypoint.sh" "$ROOT/opt/cypher-setup/entrypoint.sh"

# DNS for the guest (image ships resolv.conf as a dangling symlink; replace it)
rm -f "$ROOT/etc/resolv.conf"
if [ "$MODE" = "chroot" ] && [ -s /etc/resolv.conf ]; then
  cp /etc/resolv.conf "$ROOT/etc/resolv.conf"
else
  printf 'nameserver 1.1.1.1\nnameserver 8.8.8.8\n' > "$ROOT/etc/resolv.conf"
fi

# ------------------------------------------------------------------ chroot glue
mount_guest() {
  mountpoint -q "$ROOT/proc" || mount -t proc proc "$ROOT/proc"
  mountpoint -q "$ROOT/dev"  || mount --bind /dev "$ROOT/dev"
  mountpoint -q "$ROOT/sys"  || mount --bind /sys "$ROOT/sys"
  # Persist downloaded .debs across rebuilds (not part of the artifact)
  mkdir -p "$WORK_DIR/apt-cache-$ARCH" "$ROOT/var/cache/apt/archives"
  mountpoint -q "$ROOT/var/cache/apt/archives" \
    || mount --bind "$WORK_DIR/apt-cache-$ARCH" "$ROOT/var/cache/apt/archives"
}
umount_guest() {
  for d in var/cache/apt/archives sys dev proc; do
    mountpoint -q "$ROOT/$d" && umount "$ROOT/$d" || true
  done
}
cleanup() { [ "$MODE" = "chroot" ] && umount_guest; }
trap cleanup EXIT

if [ "$MODE" = "chroot" ]; then
  mount_guest
fi

run_guest() {
  if [ "$MODE" = "chroot" ]; then
    chroot "$ROOT" /usr/bin/env -i HOME=/root TERM=xterm-256color \
      PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin "$@"
  else
    proot "${LINK_ARGS[@]}" "${QEMU_ARGS[@]}" -0 -r "$ROOT" \
      -b /dev -b /proc -b /sys -w /root \
      /usr/bin/env -i HOME=/root TERM=xterm-256color \
      PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin "$@"
  fi
}

echo "==> Running setup inside rootfs (apt + Node + npm ci)"
unset LD_PRELOAD || true
run_guest /bin/bash /opt/cypher-setup/setup-inside.sh "$ARCH"

echo "==> Verifying inside rootfs"
APP_DIR="$APP_DIR" run_guest /bin/bash /opt/cypher-setup/verify-inside.sh "$ARCH"

echo "==> Writing manifest"
cat > "$ROOT$APP_DIR/runtime-manifest.json" <<EOF
{
  "arch": "$ARCH",
  "debianArch": "$DEB_ARCH",
  "nodeArch": "$NODE_ARCH",
  "androidAbi": "$ABI",
  "debianSuite": "$DEBIAN_SUITE",
  "rootfsDate": "$ROOTFS_DATE",
  "nodeVersion": "$NODE_VERSION",
  "builtAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
EOF

echo "==> Packing artifact"
ARTIFACT="$OUT_DIR/${ARTIFACT_BASENAME}.tar.xz"
rm -f "$ARTIFACT" "$ARTIFACT.sha256"
tar -C "$ROOT" --numeric-owner -cJf "$ARTIFACT" .
( cd "$OUT_DIR" && sha256sum "$(basename "$ARTIFACT")" > "$(basename "$ARTIFACT").sha256" )
cat "$ARTIFACT.sha256"
cp "$ROOT$APP_DIR/runtime-manifest.json" "$OUT_DIR/${ARTIFACT_BASENAME}.manifest.json"

echo "==> Done: $ARTIFACT"
ls -lh "$ARTIFACT"
