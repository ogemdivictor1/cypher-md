# CypherMD — Phase 1: Mini Linux Runtime (PRoot + Debian)

Rule of the project:

> **ARM32 is the baseline. ARM64 is the superset.**
> One engine, two runtimes. If a feature works on a supported 32-bit Android device,
> it must also work on a supported 64-bit device. Never add an ARM64-only dependency
> without an ARM32 alternative.

This directory builds and validates the runtime that will later be embedded in the
CypherMD APK. **No Android code yet** — we prove the artifact on the phone first.

---

## Verified compatibility facts (2026-11)

| Component | ARM32 (armhf / armv7l) | ARM64 (arm64 / aarch64) | Notes |
|---|---|---|---|
| Debian rootfs | `bookworm` armhf | `bookworm` arm64 | from images.linuxcontainers.org |
| Node.js | official `linux-armv7l` v22.23.4 | official `linux-arm64` v22.23.4 | Baileys requires `>=20` |
| sharp | `@img/sharp-linux-arm` prebuild | `@img/sharp-linux-arm64` prebuild | glibc >= 2.28 (bookworm = 2.36) |
| whatsapp-rust-bridge | WASM (embedded) | WASM (embedded) | arch-independent |
| ffmpeg / python3 | Debian armhf | Debian arm64 | apt |

Pending verification (must pass on device before Phase 1 is "done"):

1. armhf rootfs downloads + extracts.
2. sharp creates WebP inside armhf rootfs.
3. FFmpeg transcode works inside armhf rootfs.
4. WhatsApp pairing works from inside the rootfs (armhf first, then arm64).
5. Memory headroom on a low-end 32-bit device (see limitations).

## Known limitations / risks

- `linux-armv7l` Node builds are official but not "Tier 1"; treat as experimental and pin the version.
- PRoot is **not** a security sandbox — keep the entire runtime inside app-private storage.
- 32-bit Android devices are typically 1–2 GB RAM. Node + Baileys + FFmpeg is tight; FFmpeg-heavy commands may need lower quality settings or may be unsupported on 1 GB devices.
- Android's per-process limit on 32-bit is ~3 GB address space.
- Rootfs artifacts are large (~60–120 MB compressed each). Two per release; APK must ABI-split (see below).

## Build (run this on the phone, inside Termux)

Prereqs in Termux:

```sh
pkg install -y proot curl tar xz-utils
```

Build the baseline first (armhf), then the superset (arm64):

```sh
# from the repo root (the script finds the repo via PAYLOAD_DIR)
PAYLOAD_DIR="$HOME/cypher-md-main" bash deploy/proot/build-rootfs.sh armhf
PAYLOAD_DIR="$HOME/cypher-md-main" bash deploy/proot/build-rootfs.sh arm64
```

Notes:

- The armhf build is the **baseline** — build and validate it first.
- Building armhf on a 64-bit phone requires 32-bit compat (`getprop ro.product.cpu.abilist`
  must contain `armeabi-v7a`); otherwise build it on a 32-bit device.
- Builds are offline-reproducible after the first download (rootfs + Node tarballs are cached).
- `npm ci` runs with `--ignore-scripts` so `scripts/download-warp.js` never fetches WARP binaries
  (it has no skip switch and would fetch the wrong arch on armhf). sharp needs no install script.

Artifacts land in `$HOME/cypher-build/out/`:

```
cypher-md-rootfs-armhf-<debver>-<date>.tar.xz (+ .sha256 + manifest.json)
cypher-md-rootfs-arm64-<debver>-<date>.tar.xz (+ .sha256 + manifest.json)
```

## Test the artifact (still on the phone, before any APK work)

```sh
bash deploy/proot/run-rootfs.sh "$HOME/cypher-build/out/cypher-md-rootfs-armhf-....tar.xz"
```

The script extracts to a scratch dir, starts the engine through PRoot, and prints the
local URL. Open `http://127.0.0.1:10000` in the phone browser, pair WhatsApp, and run
the exit checklist (see README of the phase / below).

## Phase 1 exit criteria (both architectures independently)

- [ ] Bot starts from inside the rootfs (no Termux packages needed beyond PRoot itself)
- [ ] WhatsApp pairing completes
- [ ] `.ping`, `.menu`, `.sticker`, `.toimage`, `.ghost`, `.img` behave
- [ ] Monitor JPEG path works
- [ ] No installation-time network access: entry point only `exec`s node
- [ ] `verify-inside.sh` passes (node, sharp webp, ffmpeg, python3, wasm bridge)
- [ ] Artifact sha256 recorded; versions pinned in `versions.env`

## APK ABI rule (Phase 4, recorded here so it is not forgotten)

Assets are not ABI-filtered by Android. Ship **both** rootfs tarballs and select at
runtime with `Build.SUPPORTED_ABIS[0]` (`arm64-v8a` → arm64 rootfs, `armeabi-v7a` →
armhf rootfs). Prefer ABI-split APKs (`splits { abi {} }`) so each device downloads one runtime.
