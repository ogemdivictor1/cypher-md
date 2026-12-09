#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT_DIR="${OUT_DIR:-$REPO_ROOT/poc/out}"
STAGE="$OUT_DIR/payload"
ZIP="$OUT_DIR/bot-payload.zip"
SHARP_MODE="${SHARP_MODE:-skip}"

node -e 'const [maj, min] = process.versions.node.split(".").map(Number); if (maj < 22 || (maj === 22 && min < 12)) { console.error("Node >=22.12 required, got " + process.version); process.exit(1) }'

rm -rf "$OUT_DIR"
mkdir -p "$STAGE"

cd "$REPO_ROOT"

if [ ! -d node_modules ]; then
  echo "node_modules missing — run 'npm ci' once with the Baileys patches applied" >&2
  exit 1
fi
if [ ! -f package-lock.json ]; then
  echo "package-lock.json missing" >&2
  exit 1
fi

verify_marker() {
  local marker="$1"
  local file="$2"
  if ! grep -qF "$marker" "$file"; then
    echo "missing patch marker: $marker in $file" >&2
    exit 1
  fi
}

SEND="node_modules/@lordmega/baileys/lib/Socket/messages-send.js"
DECODE="node_modules/@lordmega/baileys/lib/Utils/decode-wa-message.js"
LORDMEGA_MESSAGES="node_modules/@lordmega/baileys/lib/Utils/messages.js"
LORDMEGA_PROTO="node_modules/@lordmega/baileys/WAProto/index.js"
LORDMEGA_BROWSER="node_modules/@lordmega/baileys/lib/Utils/browser-utils.js"
LORDMEGA_VALIDATE="node_modules/@lordmega/baileys/lib/Utils/validate-connection.js"
WHISKEY_BROWSER="node_modules/@whiskeysockets/baileys/lib/Utils/browser-utils.js"
WHISKEY_VALIDATE="node_modules/@whiskeysockets/baileys/lib/Utils/validate-connection.js"
WHISKEY_SOCKET="node_modules/@whiskeysockets/baileys/lib/Socket/socket.js"

verify_marker "addressing_mode: 'lid'" "$SEND"
verify_marker "const vvInner = message.viewOnceMessage" "$SEND"
verify_marker "audioStickerMessage" "$SEND"
verify_marker "audioStickerMessage" "$LORDMEGA_MESSAGES"
verify_marker "soundSticker" "$LORDMEGA_MESSAGES"
verify_marker "audioStickerMessage" "$LORDMEGA_PROTO"
verify_marker "__waSoundStickerWrapped" "$LORDMEGA_PROTO"
verify_marker "sound-sha256" "$REPO_ROOT/src/sticker.js"
verify_marker "soundSticker" "$REPO_ROOT/src/bot.js"
verify_marker "fullMessage.key.isViewOnce = true" "$DECODE"
verify_marker "inlineVv" "$DECODE"
verify_marker "androidBusiness: browser => [browser, 'AndroidBusiness', '']" "$LORDMEGA_BROWSER"
verify_marker "proto.ClientPayload.UserAgent.Platform.ANDROID" "$LORDMEGA_VALIDATE"
verify_marker "proto.ClientPayload.UserAgent.Platform.SMB_ANDROID" "$LORDMEGA_VALIDATE"
verify_marker "if (kind === 'web' || kind === 'smb_android')" "$LORDMEGA_VALIDATE"
verify_marker "[BAILEYS-IDENTITY]" "$LORDMEGA_VALIDATE"
verify_marker "lidDbMigrated: true" "$LORDMEGA_VALIDATE"
verify_marker "android: apiLevel => [apiLevel, 'Android', '']" "$WHISKEY_BROWSER"
verify_marker "androidBusiness: apiLevel => [apiLevel, 'AndroidBusiness', '']" "$WHISKEY_BROWSER"
verify_marker "proto.ClientPayload.UserAgent.Platform.ANDROID" "$WHISKEY_VALIDATE"
verify_marker "proto.ClientPayload.UserAgent.Platform.SMB_ANDROID" "$WHISKEY_VALIDATE"
verify_marker "if (kind === 'web' || kind === 'smb_android')" "$WHISKEY_VALIDATE"
verify_marker "[BAILEYS-IDENTITY]" "$WHISKEY_VALIDATE"
verify_marker "const pairIsAndroid = isAndroidBrowser(browser);" "$WHISKEY_SOCKET"
verify_marker "[TRACE] pair.identity" "$REPO_ROOT/src/pair.js"
verify_marker "}, 3000);" "$REPO_ROOT/src/pair.js"
verify_marker "[TRACE] bot.identity" "$REPO_ROOT/src/bot.js"
verify_marker "conn.ev.on('messages.reaction'" "$REPO_ROOT/src/bot.js"
verify_marker "removeunreact:" "$REPO_ROOT/src/bot.js"
verify_marker "removeUnreactPending" "$REPO_ROOT/src/bot.js"
verify_marker "async function ingestStoredReactions" "$REPO_ROOT/src/bot.js"
verify_marker "lowerArgs.includes('self')" "$REPO_ROOT/src/bot.js"
verify_marker "viewOnceCache" "$REPO_ROOT/src/bot.js"
verify_marker "Browsers.android('14')" "$REPO_ROOT/src/pair.js"
verify_marker "Browsers.android('14')" "$REPO_ROOT/src/bot.js"
verify_marker "require('./youtube')" "$REPO_ROOT/src/bot.js"
verify_marker "api/youtube/po-challenge" "$REPO_ROOT/src/server.js"
verify_marker "YOUTUBE_WEBVIEW_PO_TOKEN" "$REPO_ROOT/poc/android-entry.js"

if [ ! -f "$REPO_ROOT/public/youtube-po.bundle.js" ]; then
  echo "missing public/youtube-po.bundle.js" >&2
  exit 1
fi

case "$SHARP_MODE" in
  skip)
    SHARP_EXCLUDES=(--exclude='node_modules/sharp' --exclude='node_modules/@img')
    ;;
  keep)
    SHARP_EXCLUDES=()
    ;;
  *)
    echo "unknown SHARP_MODE: $SHARP_MODE" >&2
    exit 2
    ;;
esac

if [ -n "${TAR_BIN:-}" ]; then
  :
elif [ -x /mnt/c/Windows/System32/tar.exe ]; then
  TAR_BIN=/mnt/c/Windows/System32/tar.exe
elif [ -x /c/Windows/System32/tar.exe ]; then
  TAR_BIN=/c/Windows/System32/tar.exe
elif command -v tar.exe >/dev/null 2>&1; then
  TAR_BIN="$(command -v tar.exe)"
else
  TAR_BIN=tar
fi

if command -v wslpath >/dev/null 2>&1; then
  WIN_REPO_ROOT="$(wslpath -w "$REPO_ROOT" 2>/dev/null || printf '%s' "$REPO_ROOT")"
  WIN_ZIP="$(wslpath -w "$ZIP" 2>/dev/null || printf '%s' "$ZIP")"
elif command -v cygpath >/dev/null 2>&1; then
  WIN_REPO_ROOT="$(cygpath -w "$REPO_ROOT")"
  WIN_ZIP="$(cygpath -w "$ZIP")"
else
  WIN_REPO_ROOT="$REPO_ROOT"
  WIN_ZIP="$ZIP"
fi

rm -f "$ZIP"
"$TAR_BIN" -a -cf "$WIN_ZIP" \
  "${SHARP_EXCLUDES[@]}" \
  --exclude='node_modules/youtube-dl-exec/bin' \
  --exclude='node_modules/protobufjs/cli' \
  --exclude='node_modules/*/test' \
  --exclude='node_modules/*/tests' \
  --exclude='node_modules/*/docs' \
  --exclude='node_modules/*/example' \
  --exclude='node_modules/*/examples' \
  --exclude='node_modules/*/.github' \
  --exclude='node_modules/*/*/test' \
  --exclude='node_modules/*/*/tests' \
  --exclude='node_modules/*/*/docs' \
  --exclude='node_modules/*/*/example' \
  --exclude='node_modules/*/*/examples' \
  --exclude='node_modules/*/*/.github' \
  --exclude='*.map' \
  --exclude='*/readme.md' \
  --exclude='*/README.md' \
  --exclude='*/changelog.md' \
  --exclude='*/CHANGELOG.md' \
  --exclude='*/contributing.md' \
  --exclude='*/CONTRIBUTING.md' \
  -C "$WIN_REPO_ROOT" src public assets package.json package-lock.json node_modules \
  -C "$WIN_REPO_ROOT\\poc" android-entry.js

BYTES="$(wc -c < "$ZIP" | tr -d ' ')"
printf '{"builtAt":"%s","node":"%s","npm":"%s","sharpMode":"%s","sizeBytes":%s}\n' \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(node --version)" "$(npm --version)" "$SHARP_MODE" "$BYTES" \
  > "$OUT_DIR/manifest.json"

echo "payload: $ZIP"
echo "bytes: $BYTES"
