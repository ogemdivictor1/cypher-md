# Phase 1 prep — embedded Node 24 runtime (non-production)

Status: **prep only**. No bot source is modified. Nothing here runs on-device yet.

Read `../opencode.md` §10 for the audit and §10.13 for the approved plan.

## Targets

| ABI | Role | Notes |
|---|---|---|
| `arm64-v8a` | Primary | Validate first |
| `armeabi-v7a` | Required (32-bit phones) | Cannot be proven on an x86_64 emulator |
| `x86_64` | CI emulator | Fastest CI validation path |

Runtime: `nodejs-mobile v24.18.0-0` (prerelease, 2026-08-11), `libnode.so` with 16 KB pages, NDK r27d, min target SDK 24.

Pinned assets (sha256):

- `nodejs-mobile-android-24.18.0-0.zip` — `ceb86b0b8130006195a60cd37393ebe0fd665b644ce8d5674dfba1da65d3be28`
- `nodejs-mobile-android-lite-24.18.0-0.zip` — `1f2b27ac4953c8dbac9cd47a366df35e18f8622a6b1c523eb5dabee08ddd524e`

Use `full` by default (lite drops ICU/inspector/sqlite/amaro).

## Scripts (Linux / CI only)

```bash
bash poc/scripts/fetch-nodejs-mobile.sh          # downloads + verifies + extracts to poc/.runtime
bash poc/scripts/check-16kb.sh                   # fails if any LOAD segment < 16 KB
SHARP_MODE=skip bash poc/scripts/build-payload.sh
```

`check-16kb.sh` requires `readelf` (binutils). `build-payload.sh` requires Node >= 22.12 and `zip`.

Outputs:

- `poc/out/bot-payload.zip` — `src/`, `public/`, `assets/`, production `node_modules`, `android-entry.js`, `manifest.json`
- `poc/out/payload/manifest.json` — build timestamp, Node/npm, sharp mode, file count, size

`build-payload.sh` verifies the three Baileys patch markers before packaging and fails if they are missing:

- `addressing_mode: 'lid'` (`@lordmega/baileys/lib/Socket/messages-send.js`)
- `const vvInner = message.viewOnceMessage` (same file, `getMediaType`)
- `fullMessage.key.isViewOnce = true` (`lib/Utils/decode-wa-message.js`)

`SHARP_MODE=skip` (default) removes `sharp` and `@img/*`; `sharp` must be gated or replaced with the WASM build before the payload can boot on Android.

## CI

`poc/ci/phase1-payload.yml` fetches the runtime, checks 16 KB alignment, builds the payload, runs a host-side require smoke test, and uploads `bot-payload` + `libnode`.

`poc/ci/phase1-apk.yml` also installs Android SDK 35 / NDK r27d / CMake 3.22.1, stages the runtime + payload into `poc/android/`, and builds a debug APK with Gradle 8.9.

Both are manual (`workflow_dispatch`). Copy them to `.github/workflows/` only when you want them active on the repo.

## Launcher

`android-entry.js` is copied into the payload root. The Android host must set:

- `CYPHER_APP_ROOT` — private bot directory (payload extracted here)
- `CYPHER_TMP_DIR` — optional cache dir; defaults to `<appRoot>/tmp`

It forces file storage, a writable `TMPDIR`, clears cloud/WARP/yt-dlp env vars, `chdir`s to the app root, then requires `src/server.js`.

## Android host app (POC)

`poc/android/` is a deliberately minimal host shell (`com.cypher.md`, `minSdk 24`, `compileSdk/targetSdk 35`). It uses **framework views only — no Compose** — because the real UI is gated to Phase 2.

- `MainActivity` — programmatic status text + WebView polling `http://127.0.0.1:10000`; starts the service.
- `NodeService` — foreground service (`specialUse` type for POC), extracts `assets/bot-payload.zip` to `files/bot` when the app version changes, keeps persistent data in `files/data`, then calls `node::Start` on a background thread.
- `NodeBridge` / `native-lib.cpp` — JNI bridge: sets `TMPDIR`/`HOME`/`CYPHER_*` via `setenv`, redirects stdout/stderr to logcat, links the imported `libnode.so`.
- `CMakeLists.txt` — imports `app/libnode/bin/${ANDROID_ABI}/libnode.so` and builds `native-lib.so` with `-Wl,-z,max-page-size=16384`.

Not committed (populated by CI): `app/src/main/assets/bot-payload.zip`, `app/libnode/bin/*/libnode.so`, `app/libnode/include/`.

Payload is UI-independent of `data` so app updates re-extract the runtime **without** wiping `auth_info/`.

Known POC caveats:

- Foreground service type `specialUse` is for testing only; Play policy needs a real justification or another service model.
- No boot receiver, no wake lock, no OEM/doze tuning yet.
- No loopback binding yet (see gap 1), so the WebView still reaches the current all-interfaces listener.

## Known gaps (must close in Phase 1 execution)

1. **Loopback binding** — `src/server.js` currently listens on all interfaces. Add a `HOST` (default `127.0.0.1`) to the listen call.
2. **QR pairing** — bot has no QR emit. Add a minimal `connection.update` hook that emits the QR (e.g. socket event) and render it in the UI; pairing code works today.
3. **sharp** — gate the four call sites (`src/bot.js:600,623,1127,2001`) or ship WASM sharp (`@img/sharp-wasm32`).
4. **Android emulator smoke** — host app exists; emulator job + QR/pairing test still pending.
5. **32-bit validation** — requires 32-bit hardware or an ARM emulator; tracked as device-pending.

## Exit criteria

- Payload builds in CI under Node 24 with patched Baileys.
- `arm64-v8a`, `armeabi-v7a`, `x86_64` `libnode.so` all pass the 16 KB check.
- CI `x86_64` emulator: bot boots, pairing (code first), send/receive, session persists across restart, reconnect after network toggle.
- 32-bit runtime behavior documented separately (device-pending).
