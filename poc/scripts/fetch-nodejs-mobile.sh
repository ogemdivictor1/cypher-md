#!/usr/bin/env bash
set -euo pipefail

VERSION="${NODEJS_MOBILE_VERSION:-24.18.0-0}"
FLAVOR="${NODEJS_MOBILE_FLAVOR:-full}"
OUT_DIR="${1:-poc/.runtime}"
BASE_URL="https://github.com/gmaclennan/nodejs-mobile/releases/download/v${VERSION}"

case "$FLAVOR" in
  full)
    ASSET="nodejs-mobile-android-${VERSION}.zip"
    SHA256="ceb86b0b8130006195a60cd37393ebe0fd665b644ce8d5674dfba1da65d3be28"
    ;;
  lite)
    ASSET="nodejs-mobile-android-lite-${VERSION}.zip"
    SHA256="1f2b27ac4953c8dbac9cd47a366df35e18f8622a6b1c523eb5dabee08ddd524e"
    ;;
  *)
    echo "unknown NODEJS_MOBILE_FLAVOR: $FLAVOR" >&2
    exit 2
    ;;
esac

mkdir -p "$OUT_DIR"
ZIP="$OUT_DIR/$ASSET"

if [ ! -f "$ZIP" ]; then
  echo "downloading $ASSET"
  curl -fL --retry 3 --retry-delay 2 -o "$ZIP" "$BASE_URL/$ASSET"
fi

echo "$SHA256  $ZIP" | sha256sum -c -

rm -rf "$OUT_DIR/extracted"
mkdir -p "$OUT_DIR/extracted"
if command -v unzip >/dev/null 2>&1; then
  unzip -q -o "$ZIP" -d "$OUT_DIR/extracted"
elif [ -x "/c/Windows/System32/tar.exe" ]; then
  /c/Windows/System32/tar.exe -xf "$ZIP" -C "$OUT_DIR/extracted"
else
  echo "need unzip or Windows bsdtar to extract $ASSET" >&2
  exit 1
fi

echo "runtime extracted: $OUT_DIR/extracted"
find "$OUT_DIR/extracted" -name libnode.so -print
