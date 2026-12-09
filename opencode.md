# opencode.md — CYPHER-MD Android Project Journal

> **Purpose:** Living project journal for CYPHER-MD Android. Every goal, decision, step (backend/frontend/ops), status, and outcome must be documented here so any new session or AI agent can read this file and continue work without losing context.
>
> **Rule:** **Update this file BEFORE you start something and AFTER you finish/attempt it** (investigation, change, decision, success, failure, blocker, or next-step change). Append a dated/timestamped journal entry and adjust status/checklists as needed.

## Logging Protocol (Before & After Every Action)

Every action gets **two log entries**:

1. **PRE (about to do):** What is being attempted, why, where (files/phases), and expected result.
2. **POST (done/attempted):** What actually happened, result (success/failure/partial), anything that now works, blockers discovered, and the next step.

Format:
```
### YYYY-MM-DD HH:MM — PRE|POST — <short title>
- Phase/task:
- What: 
- Result/expectation:
- Files touched:
- Blockers/notes:
- Next:
```

**Rule:** Never start a task without first appending its PRE entry. Never finish a task without appending its POST entry. Update section 7 (Current Status) alongside the POST entry.

**Exact diagnostics rule:** Before adding a fallback, retry, or behavior change, log the exact failure: endpoint/URL, HTTP status, response shape/types/lengths, `error.message`, and stack when available. Never replace a failure with a generic phrase such as `No integrity token`. Do not log secrets or token values; log booleans/lengths/types/sanitized snippets only. Mirror exact diagnostics in the server runtime log and browser console for browser/Node bridges.

---

## 1) Project Overview

- **Product:** CYPHER-MD — multi-device WhatsApp bot (Node.js + Baileys) currently in this repo.
- **New goal:** Turn CYPHER-MD into a **standalone Android application** so users can run their own bot locally on-device (no user-hosted VPS, no hosting cost for individual users).
- **Approach:** **Do NOT rewrite the bot in Kotlin.** Build an Android app that provides a **managed embedded Node.js runtime** to run the existing bot source in app-private storage.
- **Not the approach:** No separate Termux installation, no PRoot/Debian as mandatory production dependency, no “integrate Termux” dependency/service model.

## 2) Current Repo Snapshot (baseline)

- **Entrypoints:** `npm start` → `src/server.js`; pairing helper `src/pair.js`
- **Core:** `src/bot.js`, `src/server.js`, `src/storage.js`, `src/session-store.js`, `src/db.js`, `src/redis.js`, `src/warp.js`, `src/session-sweeper.js`
- **UI:** `public/index.html`, `public/admin.html`, `public/admin-login.html`, `public/sw.js`, etc. (Express + Socket.IO, localhost web UI)
- **Config/docs:** `package.json`, `AGENTS.md` (custom patches/feature notes), `README.md`
- **Runtime context learned:** Bot has run successfully on Android via **Termux + proot Debian Linux** (strong signal for core viability; not equivalent to embedded runtime packaging).
- **Key deps/tools in current project:** `@lordmega/baileys`, Express/Socket.IO, `sharp`, `youtube-dl-exec`/yt-dlp usage, WARP scripts, storage backends (Upstash Redis/Postgres/file), etc. (full inventory pending Phase 0).

## 3) Non-Negotiable Decisions

- No rewriting the bot in Kotlin.
- No separate Termux installation.
- No VPS hosting required for end users.
- Bot/runtime files stay in **private app-internal storage**.
- Protect source/IP as much as practical (deterrence), but **preventing reuse/copying is NOT a hard requirement**.
- Firebase controls access/distribution-related functions (per phase plan) and supports controlled updates.
- Each user runs their own bot locally on their device.
- No runtime cloud installs of dependencies/tools; package required artifacts locally.
- **ABI support:** `arm64-v8a` primary; **`armeabi-v7a` (32-bit) is a supported target** — build both from Phase 1 and validate 32-bit on real/emulated hardware where possible.

## 3b) Development Environment Constraints

- **No physical Android phone and no emulator are available (as of 2026-11-17).** All work must be achievable without them.
- Allowed workarounds: desk research, repo/static analysis, host-side Node.js (desktop) runs of trimmed bot logic, cross-compilation/prebuilt artifact inspection, CI builds (e.g. GitHub Actions), and documentation/preview artifacts.
- **Deferred:** on-device/emulator runtime behavior, APK install/launch testing, foreground-service/doze behavior, ABI/device QA. These stay "unvalidated" until a device or emulator exists.
- Do not treat host-side or theoretical results as device validation; Phase 1 exit criteria that require actual runtime behavior remain open until hardware/emulator is available.

## 4) Architecture Direction (target)

| Component | Direction |
|---|---|
| Android application | Kotlin + Jetpack Compose |
| Bot engine | Existing Node.js + Baileys (CYPHER-MD) |
| Embedded runtime | Managed embedded Node.js runtime (e.g. `nodejs-mobile`, to be validated in Phase 0/1) |
| Local interface | WebView + native shell, local server on `127.0.0.1` |
| Background execution | Android Foreground Service (+ notification/lifecycle handling) |
| Authentication | Firebase Auth (implemented in Phase 2) |
| Access control / remote mgmt | Firebase entitlements, Remote Config, kill-switch, managed updates (Phase 4) |
| Bot/config updates | Managed bundle delivery to private storage (no runtime package manager) |

**Important:** Embedded runtime != Termux. Termux/proot success de-risks core logic but packaging/native binaries/ABI/background behavior must be proven in embedded context.

## 5) Feasibility Snapshot (pre-Phase 0 estimate)

- **Phase 1 POC (trimmed MVP, 1 account, pairing/persistence/basic send-receive/start-stop, heavy deps deferred): ~70%** — build both `arm64-v8a` and `armeabi-v7a`; validate arm64 first.
- **Full scoped MVP app to usable release (Phases 2–5): ~55–60%**
- **Full parity with current bot (Sharp, yt-dlp/FFmpeg, WARP, multi-number, etc.): ~35–45%**

**Main risks:** Runtime integration, packaging patched deps, native modules/external binaries per ABI, path/sandbox adaptation, Android background/doze/OEM reliability. Phase 0 should refine estimates.

## 6) Master Roadmap (Source of Truth)

### Global rules
- No bot rewrite; no Termux/PRoot as mandatory production dependency.
- No runtime cloud installs of dependencies/tools.
- Runtime invisible to users (no terminal/package management).
- **Phase 0 investigation only — no production code changes until Phase 0 report reviewed and approved.**

### Phase 0 — Scope & Dependency Inventory (Investigation Only)
**Objective:** Audit existing bot and determine requirements for self-contained Android app.  
**Status:** `COMPLETE — report pending review` (investigation only; no production files changed)  
**Gate:** Phase 0 report reviewed and approved before Phase 1.

**Tasks**
1. Inspect complete project structure.
2. Read `package.json` and lockfile.
3. Identify exact Node.js and Baileys versions.
4. Inventory every dependency and classify: Pure JS / Native Node module / External executable / Python dependency / Optional dependency.
5. Identify external tools (yt-dlp, FFmpeg, ffprobe, WARP, Sharp).
6. Inspect `AGENTS.md` and identify existing Baileys patches.
7. Identify Linux-specific commands, paths, env vars, filesystem assumptions.
8. Identify writable dirs for auth, temp, downloads, cache, logs.
9. Identify bot start/stop/reconnect/session management flow.
10. Determine dependencies runnable on Android ARM64 without PRoot.
11. Investigate embedded Node runtime options (`nodejs-mobile`, alternatives).
12. Identify native compilation and Android compatibility blockers.

**POC reference scope:** 1 WhatsApp account, QR pairing, auth persistence, basic send/receive, core startup/shutdown. Defer Sharp, yt-dlp, FFmpeg, WARP, nonessential plugins until Phase 3.

**Deliverables**
1. Complete dependency inventory
2. Android ARM64 compatibility matrix
3. Existing Baileys patch report
4. Filesystem and writable-path report
5. Embedded runtime comparison
6. Identified technical blockers
7. Recommended Phase 1 implementation plan
8. GO / NO-GO recommendation for embedded Node.js POC

### Phase 1 — Embedded Runtime Compatibility POC (Technical Milestone)
**Objective:** Prove trimmed CYPHER-MD runs in embedded managed Node runtime on Android ARM64 with no cloud installs / no Termux / no PRoot.  
**Status:** `IN PROGRESS — prep` (Phase 0 approved 2026-11-17; no bot code changes yet)

**Scope highlights:** Bundle runtime+bot+required JS deps+Baileys patches in private storage; sandbox path/env/writable-dir/start-stop adaptations; local `127.0.0.1` server/minimal validation UI; MVP runtime behavior (1 account, pairing, persistence, basic messaging, reconnect basics). Defer heavy/native/external extras.

**Exit criteria:** Reliable on-device boot/operation in embedded runtime, pairing/session persistence across restarts, documented blockers for native/binaries/ABI/background.

### Phase 2 — Android App Shell & Approved UI
**Objective:** Build polished standalone Android app shell + runtime management with invisible runtime.  
**Status:** `IN PROGRESS — cloud auth/account API is built in cloud/; native Kotlin login + device binding + entitlement gate pending`

**Strict UI/UX discovery & approval gate (before final UI implementation)**
1. Inspect `public/` and existing bot interface.
2. Document reusable functionality/screens/components.
3. Propose Android screen layouts and navigation.
4. Build web-based UI preview inspectable in Chrome.
5. Review and approve design.
6. Only then translate approved design into Jetpack Compose.

**UI direction:** Modern, clean, dark-first (black/charcoal + green accent), consistent typography/spacing/icons/rounded cards, responsive, restrained transitions, native Android behaviors. Bottom nav: Home, Plugins, Logs, Settings.  
**Screens:** Splash, Authentication (Firebase Auth in this phase), WhatsApp Connection/Pairing, Home Dashboard, Plugins, Logs & Activity, Settings. No raw terminal output exposed.

**Implementation scope:** Kotlin + Jetpack Compose, runtime integration via background-managed Node bot, localhost `127.0.0.1`, Foreground Service + notification, private internal storage, lifecycle-aware controls. WebView reuse only where suitable/cohesive.

**Firebase sequencing (this phase):** **Firebase login/registration/auth screens and auth flow only.**

### Phase 3 — Feature Porting, Packaging & Stability
**Objective:** Stable feature-complete MVP on Android.  
**Status:** `BLOCKED`

**Scope highlights:** Session persistence/restore hardening, reconnect/crash recovery, structured human-readable logs, plugin/config wiring and gating, local packaging of required artifacts for target ABI(s) (`arm64-v8a` primary; `armeabi-v7a` only if viable), handle Sharp/yt-dlp/FFmpeg/ffprobe/WARP via prebuild/bundle/replace/feature-gate, preserve Baileys patches.

### Phase 4 — Firebase Access Control & Managed Updates
**Objective:** Controlled access and managed updates without user hosting/runtime installs.  
**Status:** `IN PROGRESS — cloud/ implements server-issued entitlement, device binding, Paystack, admin, updates/downloads; live Firebase/Paystack credentials and app-side enforcement pending`

**Scope highlights:** Entitlements/access checks (builds on Phase 2 auth), remote config/kill-switch, managed bot/config bundle delivery to private storage with safe apply/rollback, deterrent-only protection posture, optional privacy-conscious telemetry.

### Phase 5 — Hardening, Compatibility & Release
**Objective:** Reliable real-world use and release.  
**Status:** `BLOCKED`

**Scope highlights:** Doze/OEM/background reliability, ABI/device/Android testing, reconnect/regression QA, UX polish, storage/permission hardening, signing/support/update workflow, staged rollout.

## 7) Current Status

- **v98 reboot check (2026-12-09):** Initially off on the unlocked Infinix (`BootReceiver` pending). The user confirmed opening CYPHER-MD around 13:50 phone time; the bot reached ready at 12:50:22 UTC. This confirms manual startup only. At 12:52:15 UTC Android separately recorded `USER REQUESTED / STOP APP` for both processes. The XOS per-app Auto-start setting has not been verified.

- **Current phase:** Local design review. The new responsive TSX download portal and protected operations panel are running at `http://127.0.0.1:3000/` and `/admin` on the review PC. Production hosting is a later step. The v102 feed APK is built locally; the last installed Infinix build was v101.
- **Approved to modify production code:** Yes — minimal Phase 1 patches only (2026-11-17); dependency swap to OutlawV1 **not installed/recommended** after malware research (2026-11-25).
- **Latest milestone:** v98 (`0.3.72-poc`) debug APK built and stream-installed over v97 on the Infinix X6728B (2026-12-09). The app extracted the cleaned `.sticker` payload and started Node. The user confirmed the update works; sticker audio remains deferred. Cloud architecture scaffold exists in `cloud/` (Vercel Functions, Firebase Admin/Auth/entitlement, device binding, Paystack checkout/verified webhook, admin API, updates/downloads), and the TSX design prototype in `web/` is running on localhost:3000 (public download/updates site, admin-only console, phone app prototype with profile/paywall/lock).
- **Session-state fix (in v90 build, not installed):** Disconnected sessions no longer show ACTIVE. `conn.user` is a getter over stored creds, so the dashboard now requires a live socket (`ws.readyState===1` + recent activity via `isSessionLive`), and startup restore ignores orphaned `auth_info` folders not present in `allowed_numbers.json`.
- **Per-number data retained on unpair (in v90 build, not installed):** Unpair deletes only `auth_info/<num>` (the WhatsApp link) + the slot; `contacts_<num>.db`, `viewonce_media/<num>/`, `status_media/<num>/`, and `vv_data_<num>.json` stay keyed by number so re-pairing the same number restores them. The per-number `contactStore.close()` is now called on unpair/logout/purge/shutdown, and an open handle is carried across reconnects (`store.carry`) instead of reopened. The 6-hour sweep no longer deletes `vv_data` or any user data — it only reaps orphan `auth_info` folders (no slot) after 3 days, and protects both slot numbers (`allowed_numbers.json`) and live connections. Added an explicit **Forget** action (dashboard button → `forget-number` socket, and `POST /admin/api/forget/:number`) that purges one number's auth, contacts DB, view-once/status media, and settings. The APK is **local-file only** (no Redis/Postgres; `cleanupStaleSessions` is a no-op there). Removed the unused `session-store.js`/`session-sweeper.js` and stopped creating `auth_sessions/`.
- **`.fx` voice-note effects (host-tested, in v90 payload):** New owner command `.fx <nightcore|slowed|bass|8d|robot|chipmunk|deep> [audio]` replies to a voice note/audio message with the transformed audio. It needs **no ffmpeg**: OGG/Opus is demuxed and decoded with `opus-decoder`, processed as mono 48 kHz PCM in pure JS, and re-encoded to OGG/Opus (`libopus-wasm`) or MP3 (`@breezystack/lamejs`). WebM/Opus input also works. Limits 3 min / 16 MB; returns a voice note by default, or an audio file with the `audio` argument. New `src/audio-fx.js`; `src/youtube.js` gained `extractOggOpus`/`decodeOggOpusToMonoPcm` and now exports the codec helpers. Registered in the command registry, menu, help, and README.
- **Dangerous chat commands removed (in v90 build):** `.clearsession` (`cs`, `clearsig`), `.cleardb` (`wipedb`, `resetdb`), and the `.ping raw`/`.ping diag`/`.ping blast` branches were deleted from `src/bot.js` (plus the `resolveAllJids`/`diagnosticSend` helpers and menu/help/README references). `.ping` now only replies "Pong!". Session removal/forget is now only via the dashboard (`unpair-number`/`forget-number`) and `POST /admin/api/forget/:number`.
- **Boot auto-start (v90):** `BootReceiver` now calls `BackgroundScheduler.startIfEntitled()` directly on `BOOT_COMPLETED`/`MY_PACKAGE_REPLACED`/`QUICKBOOT_POWERON` (FGS-start exemptions on Android 12+), then still schedules the 15-min WorkManager keep-alive as fallback. The runtime starts after reboot without opening the app when the trial/plan is active; an inactive entitlement is still refused. `NodeService.preparePayload()` now writes `bot/manifest.json` after extraction because `build-payload.sh` no longer packs it, so a successful extract is not repeated on every start. OEM autostart/battery settings can still block boot receivers.
- **v90 build (2026-12-09):** payload `poc/out/bot-payload.zip` = 15,649,269 B (includes `src/audio-fx.js`); copied to `poc/android/app/src/main/assets/bot-payload.zip`; `gradle assembleDebug --no-daemon` BUILD SUCCESSFUL in 3m 14s; APK `poc/android/app/build/outputs/apk/debug/app-debug.apk` = 80,812,397 B; aapt2 `versionCode='90' versionName='0.3.64-poc'`; embedded payload verified 15,649,269 B with `src/audio-fx.js`. Not installed.
- **Environment:** Local SDK `C:\cypher-md-main\.android-sdk`, Java 21, Gradle `C:\cypher-md-main\.android-sdk\gradle-8.9\bin\gradle.bat`, Git Bash for shell scripts. USB device `147334056P010689` connected (intermittently drops mid-transfer; use `adb install --no-streaming`).
- **Immediate next action:** `.play` is now music-first: `searchSongs` boosts YouTube Music `kind:'song'` results (+2.0), artist matches (+1.5), official audio (+1.0) over official video (+0.6), and penalizes lyric re-uploads (-1.5); captions use `chosen.artist` (title "Artist - Song" prefix or structured YouTube Music artists), not the uploader channel. Verified live: `rema oh no` → #1 "Oh No" by Rema; `rema calm down` → #1 "Calm Down" by Rema; `wizkid essence` → "Essence (feat. Tems)" by Wizkid; `347 Aidan` → "MEMORIES!" by 347aidan; `rema latest song` still shows the picker. Design review is at `http://localhost:3000` (Vite PID 23028): `/` is download + updates only, `/admin` is admin-only (`admin@cypher.md` / `admin123`), and `/app` is the phone prototype. Admin edits to sales, announcements, plans, and updates appear live in the app preview. After approval: wire `web/` to the `cloud/` API and port the app screens to Kotlin/Compose.

## 8) Open Questions / To Validate

- Exact Node.js version/environment used in current deployments/Termux-proot setup vs embedded runtime target.
- Embedded runtime choice and compatibility (`nodejs-mobile` vs alternatives) for this codebase and deps.
- Android-ABI-compatible strategy for `sharp`, `youtube-dl-exec`/yt-dlp, ffmpeg/ffprobe, WARP binaries.
- Writable path mapping and startup adaptations required for sandboxed execution.
- Foreground service/lifecycle strategy for stable long-lived WhatsApp connection on target devices/OEMs.
- ~~Whether `arm64-v8a`-only initial release is sufficient~~ — **Resolved:** support both; `arm64-v8a` primary, `armeabi-v7a` secondary (build from Phase 1).
- When a device/emulator will be available, and which on-device validations must be queued until then (runtime boot, APK install, foreground service/doze, ABI behavior).
- Which Phase 0/1 items can be conclusively proven host-side/CI vs. which must be marked "pending device validation".
- ~~ARM32 vs ARM64 baseline conflict~~ — **Resolved:** `arm64-v8a` primary + `armeabi-v7a` supported; user requirement (2026-11-17) is that the app also works on 32-bit phones.
- **32-bit validation path** (still open): physical 32-bit-capable phone, arm64 device running `armeabi-v7a` APK (if 32-bit support present), or ARM emulator — CI `x86_64` emulator cannot prove v7a.
- ~~QR pairing is not implemented today (pairing-code only). Does MVP require capture/render of Baileys `connection.update.qr`, or is pairing code acceptable for Phase 1?~~ — **Resolved:** user keeps pairing-code flow (2026-11-17); QR is out of MVP.
- Phone validation is hardcoded to `234XXXXXXXXXX` (`server.js:184`). Is the Android app Nigeria-only or global? (Affects app UX and bot validation.)
- `whatsapp-rust-bridge` version drift: `@lordmega/baileys@0.3.26` depends on `0.5.5`, but lockfile/installed is `0.5.4`. Reconcile with `npm install` before packaging.
- Runtime flavor: `nodejs-mobile` full (ICU/`Intl`) vs lite (smaller, no ICU). Bot uses `toLocaleString`/`toLocaleDateString` for display only.
- Keep PRoot/rootfs (`deploy/proot`) as fallback only, or delete it as a dead end?
- ~~Device/emulator provisioning~~ — **Resolved:** CI `x86_64` emulator for Phase 1; real-device (incl. 32-bit) validation deferred.
- CI platform: GitHub Actions Linux is required for Android builds/native cross-compile (Windows dev host).

## 9) Journal (Append newest entries at bottom)

### 2026-11-16 — Session initialized / roadmap + journal setup
- **What was done (planning/docs):**
  - Confirmed project context: CYPHER-MD is an existing Node.js/Baileys WhatsApp bot in this repo; goal is standalone Android app with embedded managed Node runtime (no bot rewrite, no Termux, no VPS).
  - Captured key prior context: bot worked on Android in Termux + proot Debian (de-risks core logic, not packaging).
  - Finalized master 6-phase roadmap with: Phase 0 investigation-only gate, Phase 1 embedded runtime POC milestone, Phase 2 Android shell + strict UI approval gate, Phase 3 packaging/stability, Phase 4 access control/managed updates, Phase 5 hardening/release.
  - Applied Firebase sequencing correction: **Phase 2 = Firebase Auth (login/registration/screens/flow)**; **Phase 4 = entitlements/access checks, remote config, kill-switch, managed updates**.
  - Recorded feasibility estimate (pre-Phase 0): ~70% POC, ~55–60% scoped MVP release, ~35–45% full parity.
- **What works / known:** Planning alignment and architecture direction established; `opencode.md` created as persistent project journal.
- **In progress:** Nothing (awaiting decision to start Phase 0 investigation).
- **Blockers:** Phase 0 report not yet produced/approved; no implementation authorized.
- **Next steps:** Start Phase 0 read-only audit of repo/deps/runtime/patches and document findings + GO/NO-GO in this file.
### 2026-11-17 — PRE — Add before/after logging rule to journal
- **Phase/task:** Docs/journal process (all phases)
- **What:** Add a mandatory PRE/POST logging protocol so actions are documented both before starting and after finishing/attempting.
- **Result/expectation:** Journal gains a "Logging Protocol (Before & After Every Action)" section; future work logs a PRE entry first and a POST entry after.
- **Files touched:** `opencode.md` (purpose rule + new logging protocol section)
- **Blockers/notes:** None
- **Next:** Apply POST entry confirming the change.

### 2026-11-17 — POST — Before/after logging rule added
- **Phase/task:** Docs/journal process (all phases)
- **What:** Updated the purpose rule at the top and inserted the "Logging Protocol (Before & After Every Action)" section with the required entry format and the rule to never start without a PRE entry and never finish without a POST entry (plus updating Current Status).
- **Result/expectation:** Success. Protocol now documented in `opencode.md`.
- **Files touched:** `opencode.md`
- **Blockers/notes:** None
- **Next:** Start Phase 0 read-only audit, beginning with a PRE journal entry.

### 2026-11-17 — PRE — Record no-device/no-emulator development constraint
- **Phase/task:** Docs/journal (affects Phase 0–1 execution)
- **What:** Document that no physical Android phone and no emulator are available yet, so all work must be doable without them (desk research/static analysis/host-side tooling/CI).
- **Result/expectation:** Constraint added to non-negotiables/constraints section; Phase 0/1 validation strategy adjusted to defer on-device behavioral testing; open question logged.
- **Files touched:** `opencode.md`
- **Blockers/notes:** On-device runtime/behavioral validation cannot be performed until a device or emulator is available.
- **Next:** Apply edits, then POST entry.

### 2026-11-17 — POST — No-device/no-emulator constraint recorded
- **Phase/task:** Docs/journal (affects Phase 0–1 execution)
- **What:** Added "Development Environment Constraints" (section 3b) and updated Current Status + Open Questions to reflect that no phone/emulator exists yet and only host-side/static/CI work is currently possible.
- **Result/expectation:** Success. Constraint is now part of the project source of truth; device-dependent validation items are explicitly deferred and must not be claimed as validated.
- **Files touched:** `opencode.md`
- **Blockers/notes:** Phase 1 on-device exit criteria cannot be fully met until hardware/emulator is available; plan must split "provable now" vs "pending device".
- **Next:** Phase 0 audit (read-only, no device needed), starting with a PRE entry; flag each finding as host-verifiable or device-pending.

### 2026-11-17 — PRE — Begin Phase 0 investigation (read-only)
- **Phase/task:** Phase 0 — Scope & Dependency Inventory
- **What:** Audit repo structure, versions, dependency classification, external tools, Baileys patches, Linux/path/env assumptions, writable dirs, and lifecycle; determine ARM64 compatibility per dep; compare embedded Node runtimes; list blockers; produce deliverables + GO/NO-GO.
- **Result/expectation:** Read-only findings only; no production files modified. Output recorded as a Phase 0 report section in this file.
- **Files touched:** `opencode.md` only (report/journal)
- **Blockers/notes:** No phone/emulator, so runtime behavior claims stay "device-pending"; env secrets will not be copied into the report (keys only).
- **Next:** Inspect structure/versions, then deps, patches, paths, lifecycle.

### 2026-11-17 — POST — Phase 0 investigation complete (report below)
- **Phase/task:** Phase 0 — Scope & Dependency Inventory
- **What:** Read-only audit of structure, versions, deps, external tools, patches, paths/env, lifecycle, Android compatibility, and embedded runtimes. No production files changed.
- **Result:** Success. Only native addon is `sharp`; `whatsapp-rust-bridge` is WASM; `child_process` unsupported on `nodejs-mobile` (yt-dlp/WARP out); `.play` already disabled; QR pairing not implemented; many `process.cwd()`/`/tmp` assumptions; Node 24 `nodejs-mobile` build with 16 KB pages exists. **GO (conditional)** for Phase 1 prep; runtime proof requires a device or emulator.
- **Files touched:** `opencode.md` only
- **Blockers/notes:** No device/emulator; `whatsapp-rust-bridge` 0.5.4 vs 0.5.5 drift; ARM32-vs-ARM64 baseline conflict; Nigeria-only number regex.
- **Next:** User review + approval of Phase 0 report, then Phase 1 prep in CI/host.

---

## 10) Phase 0 Report — Scope & Dependency Inventory (2026-11-17)

> Reference section. Journal entries after the "POST — Phase 0" entry continue **below** this report (append at bottom).

**Scope:** Read-only investigation. No production files modified. No bot rewrite. No runtime cloud installs assumed.
**Repo:** `C:\cypher-md-main` @ `23402b7` (clean except untracked `deploy/`, `opencode.md`).
**Constraint:** No physical Android phone and no emulator available → on-device claims are marked *device-pending*.

### 10.1 Baseline environment

| Item | Finding |
|---|---|
| Dev host | Windows x64, Node `v24.15.0`, npm `11.12.1` |
| Container build | `Dockerfile`: `node:20-slim`; installs `python3 make g++ curl ca-certificates`; downloads WARP + `yt-dlp_linux` |
| Deploy | Fly.io (`fly.toml`), port 3000, `/status` keep-warm cron |
| Entrypoints | `npm start` → `src/server.js`; `npm run pair` → `src/pair.js` |
| Code size | `src/bot.js` 2,209 lines / ~101 KB; `server.js` 240 lines; `session-store.js` 21 KB |
| Installed tree | `node_modules` 89.4 MB, 237 top-level dirs, 310 lockfile packages |
| Prior research | Untracked `deploy/proot/` (Termux+PRoot Debian runtime, ARM32 baseline + ARM64, Node 22.23.4 pinned, sharp linux prebuilds). Incomplete (`start-cypher.sh` missing, `bin/` empty) and **conflicts with "no PRoot as mandatory"** — treat as reference/fallback. |
| Sensitive local state (must NOT ship) | `.env`, `auth_info/` (2 paired numbers), `vv_data.json`, `allowed_numbers.json`, `warp.conf`, 4× `*-player-script.js` (2.5 MB each) |

### 10.2 Exact versions

| Component | Version | Notes |
|---|---|---|
| `@lordmega/baileys` | **0.3.26** | Primary runtime import (`bot.js`, `storage.js`). ESM (`type: module`), engines `node >=20` |
| `@whiskeysockets/baileys` | **7.0.0-rc13** | Used by `pair.js`, `db.js`, `redis.js`, `session-store.js`. ESM, engines `node >=20` |
| Node target | no `engines` in root; Docker `node:20-slim`; proot pins **22.23.4** | Both Baileys are **ESM required from CJS** → use Node **≥20.19 / ≥22.12 / 24** (`require(esm)`). Recommend Node 24. |
| `sharp` | 0.34.5 | Only native module |
| `whatsapp-rust-bridge` | **0.5.4 installed** (declared 0.5.5) | WASM; **version drift — reconcile before packaging** |
| `libsignal` | 6.0.0 | Pure JS |
| `pg`, `@upstash/redis` | 8.22.0 / 1.38.0 | Pure JS; cloud backends |

### 10.3 Dependency inventory (classification)

**Direct dependencies**

| Package | Class | Android ARM64 |
|---|---|---|
| `express` 5.2.1, `socket.io` 4.8.3 (`socket.io-adapter`, `socket.io-parser`) | Pure JS | ✅ |
| `pino` 10.3.1 (+`sonic-boom`, `thread-stream`) | Pure JS (worker thread) | ✅ |
| `dotenv` 17.4.2 | Pure JS | ✅ |
| `pg` 8.22.0 | Pure JS (`pg-native` not installed) | ✅ but cloud DB — not MVP |
| `@upstash/redis` 1.38.0 | Pure JS | ✅ but cloud — not MVP |
| `@hapi/boom` 10.0.1 | Pure JS | ✅ |
| `yt-search` 2.13.1 (+`cheerio`, `jsonpath-plus`) | Pure JS | ✅ |
| `qrcode-terminal` 0.12.0 | Pure JS | ⚠️ **declared but unused** (no QR anywhere) |
| `@lordmega/baileys` 0.3.26 | Pure JS + **WASM** (`whatsapp-rust-bridge`) | ✅ |
| `@whiskeysockets/baileys` 7.0.0-rc13 | Pure JS + WASM | ✅ |
| `sharp` 0.34.5 | **Native (N-API + libvips)** | ❌ as-is (glibc/musl/darwin/win prebuilds, not Android/Bionic) |
| `youtube-dl-exec` 3.1.9 | JS wrapper + **external binary** (`bin/yt-dlp.exe`, 18.2 MB) | ❌ (`child_process`) |

**Notable transitive:** `libsignal` (JS), `music-metadata`/`strtok3`/`token-types` (JS), `protobufjs` (JS), `ws` (JS; `bufferutil`/`utf-8-validate` not installed), `fflate`, `@cacheable/node-cache`, `async-mutex`, `p-queue`, `lru-cache`, `@adiwajshing/keyed-db`, `whatsapp-rust-bridge` (WASM, 1.9 MB JS with inlined base64 WASM + SIMD probe/fallback).

**Counts:** 310 lock packages; **exactly 1 native addon** (`sharp` → `@img/sharp-win32-x64/sharp-win32-x64.node` on this host, plus 2 libvips DLLs); **1 WASM** package; **0 Python runtime deps**; **2 external-binary toolchains**.

**External tools**

| Tool | Where | Status |
|---|---|---|
| `yt-dlp` | `node_modules/youtube-dl-exec/bin/yt-dlp.exe`; Docker downloads `yt-dlp_linux` | `.play/.song` **disabled unless `YT_DLP_ENABLED`** (`bot.js:1398`) — safe for MVP |
| `wgcf` / `wireproxy` (WARP) | `scripts/download-warp.js` postinstall → `bin/` (currently empty); skips non-Linux/Win | Only if `ENABLE_WARP` (`server.js:61`) — off by default |
| `ffmpeg` / `ffprobe` | **not bundled, not invoked** anywhere in `src/` | No current dependency (yt-dlp may want it for some formats; `.play` writes `-o -`) |
| Python | Docker build only (`python3 make g++` for node-gyp fallback) | Not a runtime dependency |

**Install scripts (build-time only, never runtime):** `@lordmega/baileys` & `@whiskeysockets/baileys` (`preinstall → engine-requirements.js`), `protobufjs` (postinstall CLI stub), `sharp` (`install/check.js`), `youtube-dl-exec` (postinstall binary download), root `postinstall → scripts/download-warp.js`. A packaged app must **not** run `npm install`.

### 10.4 Android ARM64 compatibility matrix

| Feature / dep | ARM64 result | Action |
|---|---|---|
| Express + Socket.IO localhost server | ✅ | Bind to `127.0.0.1` (currently binds all interfaces, `server.js:235`) |
| Baileys (both) + `libsignal` + `protobufjs` + `ws` | ✅ (pure JS, Node ≥20.19) | Use Node 24 runtime |
| `whatsapp-rust-bridge` WASM (app-state, md5/hkdf, LT-hash) | ✅ (V8 WASM JIT on Android) | Keep; SIMD fallback exists |
| `music-metadata`, `yt-search`, `pino`, `pg`, `@upstash/redis` | ✅ | — |
| File storage (`auth_info/`, `auth_sessions/`, `vv_data_*.json`, `licenses.json`, `allowed_numbers.json`) | ✅ **with writable app dir** | Launcher `chdir()` + `TMPDIR` |
| `sharp` features (`.sticker` webp, `.toimage` png, `.testimg` svg→png, VV monitor JPEG) | ❌ native; ✅ via `@img/sharp-wasm32` (slower) | MVP: gate/defer; Phase 3: WASM sharp |
| `.play/.song` (yt-dlp + `execFile`) | ❌ `child_process` unsupported on `nodejs-mobile` | Already disabled; Phase 3 alternative |
| WARP (`spawn`, Linux/Win binaries) | ❌ | Disabled (`ENABLE_WARP` unset) |
| QR pairing | ⚠️ **not implemented** — code pairing only (`requestPairingCode`) | Phase 1: capture `connection.update.qr`, render in UI |
| `Intl`/`toLocale*` | ⚠️ display-only (`bot.js:519,1506,1515`) | Full flavor, or accept lite fallback |
| Phone validation `^234\d{10}$` (`server.js:184`) | ⚠️ product scope | Decide global vs Nigeria-only |
| 16 KB page size (Play, targetSdk 35+) | ❌ official nodejs-mobile v18; ✅ Node 24 build | Use/bake Node 24 16 KB `libnode.so` |

### 10.5 Existing Baileys patch report (verified present)

| Patch | File | Verified |
|---|---|---|
| LID 1:1 send `addressing_mode: 'lid'` + resolved `recipient_pn` (+ fallback) | `@lordmega/baileys/lib/Socket/messages-send.js` ~592–604 | ✅ present |
| Group `addressing_mode` attribute | same file `:583`, `:613` | ✅ present |
| VV send: unwrap `viewOnceMessage*` in `getMediaType` | same file `:989–990` | ✅ present |
| VV detect on Stanza 1 (`enc`) for linked devices | `lib/Utils/decode-wa-message.js` `:291–294` | ✅ present |
| VV `key.isViewOnce` early set | same file `:224` | ✅ present |

**Packaging rule:** these live only in `node_modules`; `preinstall` scripts only check engine version, they do **not** re-apply patches. Freeze patched files into the shipped bundle; re-verify after any dep update.

### 10.6 Filesystem & writable-path report

| Path | Used for | Source |
|---|---|---|
| `process.cwd()/auth_info/<num>` | WhatsApp creds/keys (file backend) | `storage.js:51,60,68`; `bot.js:433,2162`; `session-store.js:491,542` |
| `process.cwd()/auth_sessions/` | SessionStore base (sessions + phone_index) | `session-store.js:12,46-47` |
| `process.cwd()/vv_data_<num>.json` | Bot state persistence | `storage.js:85,96`; `bot.js:2180` |
| `process.cwd()/licenses.json` | License keys | `storage.js:112,123,131` |
| `<app>/../allowed_numbers.json` | Allowed/paired numbers | `server.js:10` |
| `os.tmpdir()/wa_mon_*.jpeg` | VV monitor image temp file | `bot.js:280` |
| `/tmp/yt-cookies.txt`, `/etc/secrets/cookies.txt` | yt-dlp cookies | `bot.js:1416-1417` (disabled) |
| `/tmp/warp-data`, `/etc/secrets/warp.conf`, `./warp.conf` | WARP | `warp.js:7,21-22` (disabled) |
| `assets/banner.jpg` / `public/*` | Read-only assets | `bot.js:101`, `server.js:119-163` |

**Required writable at runtime (MVP):** `auth_info/`, `auth_sessions/`, `vv_data_*.json`, `licenses.json`, `allowed_numbers.json`, and a temp dir.
**Adaptation:** launcher sets `process.chdir(<filesDir>)` and `TMPDIR=<cacheDir>` before requiring `src/server.js`; never rely on `/tmp` or `/etc/secrets` on device. `nodejs-mobile` v24 honours `TMPDIR` (confirmed in release notes).

### 10.7 Startup / stop / reconnect / session lifecycle

**Startup (`server.js:main`):** `storage.initBackend()` → optional WARP → **auto-start stored numbers** (up to `MAX_NUMBERS`, default **6**) → populate `allowed_numbers.json` → Express/Socket.IO listen (`PORT` default **10000**, all interfaces).
**Pairing:** UI `request-code` → validates `^234\d{10}$` → cap check → wipes old auth → `pairWithWhiskey` (`@whiskeysockets`, pairing code after 3 s; 515 restart; 120 s timeout) → `startBot` handoff.
**Runtime (`startBot` `bot.js:1610`):** `makeWASocket` (`@lordmega`) → `connection.update` close: 428×3 purge, `connectionReplaced` step aside, 408/503 transient reconnect, 515 tracking, `loggedOut` purge unless recent 515; `scheduleReconnect` exponential 10 s base, 5 attempts, 300 s cap, 60 s cooldown (`bot.js:357-407`).
**Persistence:** `loadSessionData` at start; `saveSessionData` on ~40 command paths; prune every 5 min (`bot.js:2124`); stale cleanup every 6 h (`bot.js:2158`).
**Stop:** **no graceful shutdown** (no SIGINT/SIGTERM handlers). Android stop = process kill. Add controlled shutdown in the Phase 2 service design (not a Phase 0/1 production change).
**Other:** hardcoded admin credentials and open `/status` (`server.js:35-36,164`); localhost binding mitigates. `connections`/`sessions`/`startTime`/`isConnecting` exported.

### 10.8 Embedded runtime comparison

| Option | Verdict |
|---|---|
| **`nodejs-mobile` Node 24.18.0-0** (community/gmaclennan fork, recipe-based) | **Recommended.** `arm64-v8a`/`armeabi-v7a`/`x86_64`; **16 KB pages**; full ~83 MB / lite ~65 MB per ABI; `TMPDIR`/`NODE_OPTIONS` honoured; single instance; no `child_process`; N-API addons cross-compile on **Linux/macOS only**; WASM via V8 JIT on Android. |
| Official `nodejs-mobile` releases (v18.20.4) | ❌ Node 18 (Baileys needs ≥20) and 4 KB-aligned `libnode.so` (Play targetSdk 35+ blocker). |
| Build `nodejs-mobile` recipe yourself (CI) | ✅ fallback if no suitable release asset; needs Linux + NDK r27d/r28. |
| **PRoot + Debian rootfs** (existing `deploy/proot`) | ⚠️ Fallback/reference only. Solves glibc sharp, ffmpeg, `child_process`; but "no PRoot mandatory" rule, 60–120 MB/ABI, proot complexity, GPLv2, device quirks. |
| Termux bootstrap / `libnode` package embedding | ❌ Violates no-Termux direction; large/complex; licensing/maintenance. |
| Node.js official Android build | ❌ Does not exist. |
| Deno / Bun / QuickJS | ❌ Node-API/ESM compatibility + Android maturity. |

### 10.9 Technical blockers (ranked)

1. **No device/emulator** — Phase 1 exit cannot be claimed. Workaround: CI emulator (Linux/KVM) with `x86_64` build, or provision a device.
2. **`sharp` on Android** — use `@img/sharp-wasm32` (and `npm install --cpu=wasm32 sharp`), or feature-gate the 4 call sites (`bot.js:600,623,1127,2001`).
3. **`child_process` unsupported** — `.play/.song` (already disabled) and WARP are out; Phase 3 needs a pure-JS/Kotlin-side downloader.
4. **Writable paths** — `process.cwd()`/`os.tmpdir()`/`/tmp`/`/etc/secrets` assumptions; needs launcher `chdir` + `TMPDIR`.
5. **Node/ESM requirement** — both Baileys are ESM required from CJS; official nodejs-mobile v18 is unusable; must ship Node ≥20.19/24.
6. **16 KB page size (Play)** — must build/use Node 24 `libnode.so` aligned to 16 KB.
7. **Build host** — Android/Node builds require Linux (Windows host) → use GitHub Actions/WSL for builds.
8. **Bundle size** — 89 MB `node_modules` + 65–83 MB `libnode` + assets; two Baileys copies (`@lordmega` 13.2 MB + `@whiskeysockets` 9.0 MB) + 18 MB `yt-dlp.exe`; needs ABI splits + pruning + drop yt-dlp.
9. **QR pairing missing** — MVP says QR; only pairing code exists.
10. **Lifecycle/background** — no graceful shutdown; Android doze/OEM/service behavior unvalidated (device-pending).
11. **Product scope** — Nigeria-only number regex; `MAX_NUMBERS` default 6 vs MVP 1.
12. **Security posture** — hardcoded admin creds, open `/status`, no auth on local server (acceptable if loopback-only; Firebase later).
13. **Version drift** — `whatsapp-rust-bridge` 0.5.4 vs required 0.5.5.

### 10.10 Bundle hygiene (exclude from APK/bot payload)

`.env`, `auth_info/`, `auth_sessions/`, `vv_data*.json`, `allowed_numbers.json`, `licenses.json`, `warp.conf`, `*-player-script.js`, `deploy/`, `.git/`, `opencode.md`, `Dockerfile`, `fly.toml`, `.github/`, `scripts/download-warp.js` runtime path, `bin/` (WARP), `node_modules/youtube-dl-exec/bin/*` (unless `.play` is re-enabled), sharp platform binaries not matching the runtime (`@img/sharp-win32-x64`). Keep `src/`, `public/`, `assets/`, and production `node_modules` (patched).

### 10.11 Recommended Phase 1 implementation plan

1. **Runtime:** vendor **nodejs-mobile `v24.18.0-0`** for **both `arm64-v8a` and `armeabi-v7a`** (+ `x86_64` for emulator). Verified assets: `nodejs-mobile-android-24.18.0-0.zip` (77,000,040 B, sha256 `ceb86b0b…3be28`) and `nodejs-mobile-android-lite-24.18.0-0.zip` (57,092,341 B, sha256 `1f2b27ac…d524e`). Builds `libnode.so` with NDK r27d, 16 KB pages, min target SDK 24; verify `readelf -l libnode.so` shows `0x4000` **per ABI**.
2. **Payload build (Linux CI):** `npm ci --ignore-scripts` (avoids WARP/yt-dlp downloads), then re-apply/verify the 3 Baileys patches, `npm install @img/sharp-wasm32` (or defer sharp), prune dev/docs/tests, and emit a deterministic bot bundle. Reconcile `whatsapp-rust-bridge` to 0.5.5.
3. **Launcher (`android-entry.js`, new file, no bot rewrite):** set env (`DATABASE_URL`/`UPSTASH_*` unset, `STORAGE_MODE=file`, `MAX_NUMBERS=1`, `YT_DLP_ENABLED` unset, `TMPDIR`), `process.chdir(filesDir)`, then `require('./src/server.js')`; bind loopback.
4. **Minimal validation harness:** local Express/socket routes or a tiny test page to start bot, capture `connection.update.qr` (new capture in launcher layer/wrapper) and show pairing code, persist session, send/receive a text.
5. **Sharp:** either run with WASM sharp from the start (verify `.sticker`/`.toimage`), or gate the 4 call sites behind a capability flag for the POC.
6. **Validation:** CI `x86_64` emulator (approved) for Phase 1 exit — boot, pairing, send/receive, restart persistence, reconnect after network toggle. **32-bit `armeabi-v7a` cannot be proven on an `x86_64` emulator**; needs a 32-bit-capable device, an ARM emulator, or a real 32-bit phone (marked device-pending until then).
7. **Exit evidence:** logs (no raw terminal exposure), session files in private storage, documented pass/fail per item, and a list of device-pending items.

### 10.12 GO / NO-GO + feasibility update

- **GO (conditional) for Phase 1 preparation/build** on host + CI.
- **NO-GO for declaring Phase 1 complete** until a device/emulator runs it; runtime exit criteria are device-pending.
- **Conditions:** Node 24 16 KB runtime; `arm64-v8a` primary **+ `armeabi-v7a` built and supported**; file storage only; `.play`/WARP stay off; sharp via WASM or gated; QR capture added in launcher/minimal UI; bundle hygiene enforced.
- **Feasibility update (post-Phase 0):** Phase 1 POC **~65–75%**; scoped MVP release **~55–60%**; full parity **~30–40%**. Main risk has shifted from "will Node/Baileys run" to "runtime packaging + Android lifecycle + device validation". 32-bit adds risk (address space ~3 GB, memory pressure with WASM sharp/Node heap).

### 10.13 Phase 1 prep plan (approved 2026-11-17)

**Decisions:** Phase 0 accepted · CI `x86_64` emulator validation · `arm64-v8a` primary + `armeabi-v7a` required · user wants 32-bit phones supported.

**Prep artifacts (non-production, under `poc/`):**
1. `poc/scripts/fetch-nodejs-mobile.sh` — download + sha256 verify Android full/lite zip; extract; locate `libnode.so` per ABI.
2. `poc/scripts/check-16kb.sh` — assert every `libnode.so` LOAD segment is 4 KB- or 16 KB-aligned (`0x1000`/`0x4000`).
3. `poc/scripts/build-payload.sh` — `npm ci --ignore-scripts`, verify the 3 Baileys patches, prune, emit `poc/out/bot-payload.zip` + manifest.
4. `poc/android-entry.js` — env hardening + `chdir(filesDir)` + `TMPDIR`, then `require('./src/server.js')`.
5. `poc/ci/phase1-payload.yml` — GitHub Actions (Linux) manual workflow: fetch runtime, build payload, verify alignment, upload artifacts, host-side require smoke.
6. `poc/README.md` — how to run, ABI matrix, exit criteria, known gaps.

**Execution order (Phase 1 proper):** payload CI green → minimal Android host app (`NodeService` + 16 KB `libnode.so` + WebView) → CI emulator `x86_64` smoke → arm64/armeabi-v7a APK artifacts → device validation when available.

**Exit criteria:** CI-built payload boots under Node 24 with patched Baileys; emulator runs bot, pairing (code now, QR after minimal patch), send/receive, persistence across restart, reconnect; both `arm64-v8a` and `armeabi-v7a` `libnode.so` pass 16 KB check; 32-bit runtime behavior marked device-pending.

**Not in Phase 1:** Firebase auth, Compose UI, sharp parity, yt-dlp/WARP/ffmpeg, multi-number (`MAX_NUMBERS=1`), Play upload.

### 2026-11-17 — PRE — Phase 1 prep: record approval + draft plan
- **Phase/task:** Phase 1 (prep only)
- **About to do:** Record user approval (Phase 0 accepted; CI x86_64 emulator validation; arm64-v8a primary), check local build tool availability, verify `nodejs-mobile` Node 24 release assets, then write the Phase 1 plan section.
- **Why:** Phase 0 gate passed; establish verifiable prep before any code.
- **Files expected to change:** `opencode.md` (then possibly new `poc/` prep files)

### 2026-11-17 — POST — Phase 1 prep started (approval, tooling, runtime assets verified)
- **Phase/task:** Phase 1 (prep)
- **What:** Recorded approval (Phase 0 accepted; CI `x86_64` emulator; `arm64-v8a` primary). Checked host tools. Verified `nodejs-mobile` Node 24 release assets. Recorded user requirement: **must also work on 32-bit phones** → `armeabi-v7a` is now a supported target (both ABIs built from Phase 1).
- **Findings:** Host has Node `24.15.0`, npm `11.12.1`, Git Bash `5.2.37`, Java `21`, WSL Debian (stopped); **no Docker, Gradle, adb, or Android SDK**. `gmaclennan/nodejs-mobile` `v24.18.0-0` (prerelease, 2026-08-11) ships `nodejs-mobile-android-24.18.0-0.zip` (77,000,040 B, sha256 `ceb86b0b8130006195a60cd37393ebe0fd665b644ce8d5674dfba1da65d3be28`) and lite zip (57,092,341 B, sha256 `1f2b27ac4953c8dbac9cd47a366df35e18f8622a6b1c523eb5dabee08ddd524e`). Builds `libnode.so` for `arm64-v8a`, `armeabi-v7a`, `x86_64`; NDK r27d; 16 KB pages; min target SDK 24; `TMPDIR`/`NODE_OPTIONS` honoured; Android cross-build Linux-only; lite drops ICU/inspector/sqlite/amaro.
- **Files touched:** `opencode.md` (decisions, Phase 1 plan §10.13, open questions resolved)
- **Blockers/notes:** Official `nodejs-mobile` v18.20.4 remains unusable (Node 18 + 4 KB). 32-bit runtime proof needs 32-bit hardware/ARM emulator. Runtime assets are a **prerelease** — pin `v24.18.0-0` plus sha256.
- **Next:** Create `poc/` prep artifacts (fetch/check-16kb/build-payload scripts, launcher, CI workflow, README), syntax-check them, then start Phase 1 execution.

### 2026-11-17 — PRE — Create `poc/` Phase 1 prep artifacts
- **Phase/task:** Phase 1 (prep)
- **About to do:** Add non-production `poc/` files: runtime fetch + 16 KB check + payload build scripts, launcher, CI workflow (manual), README. Syntax-check shell/JS locally.
- **Why:** Turn the approved §10.13 plan into executable prep; no bot source changes.
- **Files expected to change:** new files under `poc/`; `opencode.md` POST entry after.

### 2026-11-17 — POST — `poc/` Phase 1 prep artifacts created
- **What:** Added `poc/scripts/fetch-nodejs-mobile.sh`, `poc/scripts/check-16kb.sh`, `poc/scripts/build-payload.sh`, `poc/android-entry.js`, `poc/ci/phase1-payload.yml` (manual workflow), `poc/README.md`. No bot source touched.
- **Result:** Success (static). `bash -n` passes on all 3 scripts; `node --check` passes on `android-entry.js`. Scripts were **not executed** — they require Linux tooling (`unzip`, `readelf`, `zip`) and no Docker/Android SDK exists on this host.
- **Notes:** `check-16kb.sh` uses bash arithmetic (avoids gawk-only `strtonum`). `build-payload.sh` defaults `SHARP_MODE=skip` (removes `sharp`/`@img`), verifies the 3 Baileys patch markers, prunes docs/tests/maps, and emits `poc/out/bot-payload.zip` + manifest. CI workflow must be copied to `.github/workflows/` to run (left inactive on purpose).
- **32-bit status:** runtime ships `armeabi-v7a`; scripts already handle it. Proof still requires 32-bit hardware/ARM emulator.
- **Next:** Enable/run the CI payload workflow; then create the minimal Android host app (foreground `NodeService` + 16 KB `libnode.so` + WebView) and the two minimal bot patches (loopback `HOST`, QR emit).

### 2026-11-17 — PRE — Scaffold minimal Phase 1 Android host app
- **Phase/task:** Phase 1 (prep/execution)
- **About to do:** Research the exact `nodejs-mobile` v24 JNI/embedding API, then add a minimal POC Android app (`com.cypher.md`, minSdk 24, compileSdk/targetSdk 35, classic views — **no Compose**, respecting the Phase 2 UI gate): foreground `NodeService`, `libnode.so` in `jniLibs`, payload extraction, WebView to `127.0.0.1`.
- **Why:** Phase 1 exit needs a host app; UI design remains gated to Phase 2.
- **Files expected to change:** new files under `poc/android/`; `opencode.md` POST after.

### 2026-11-17 — POST — Minimal Phase 1 Android host app scaffolded
- **What:** Added `poc/android/` (Kotlin, `com.cypher.md`, minSdk 24, compile/targetSdk 35, **framework views only — no Compose**): `MainActivity` (status + WebView polling `127.0.0.1:10000`), `NodeService` (foreground `specialUse`, payload extraction, data/payload split), `NodeBridge` + `native-lib.cpp` (JNI `configure`/`startNodeWithArguments`, `setenv`, logcat stdio redirect, 16 KB link flag), `CMakeLists.txt`, Gradle files, manifest/resources. Added `poc/ci/phase1-apk.yml` and `.gitignore`.
- **Also changed:** `poc/android-entry.js` now uses `CYPHER_APP_ROOT` (payload) + `CYPHER_DATA_DIR` (persistent) so app updates do not wipe `auth_info/`; payload is `files/bot`, data is `files/data`, temp is `cache/node-tmp`. README updated.
- **Verification:** `node --check` passes on the launcher; both XML files parse; JNI signature matches `Java_com_cypher_md_NodeBridge_*`. **Not compiled** — no Gradle/Android SDK/NDK locally, so Kotlin/C++/Gradle correctness is CI-pending.
- **Risks:** `node::Start(int, char**)` signature under Node 24 headers; AGP 8.7.3/Gradle 8.9/NDK r27d combination; `specialUse` FGS policy (POC only); `native-lib.so` 16 KB verification; first-run asset extraction time on low-end devices; payload still cannot boot until `sharp` is gated (bot requires it at top level).
- **Next:** Apply the three minimal bot patches (sharp gate, loopback `HOST`, QR emit), then enable/run the two CI workflows.

### 2026-11-17 — PRE — Apply three minimal bot patches
- **Phase/task:** Phase 1 (execution, minimal adaptations)
- **About to do:** (1) make `sharp` optional in `src/bot.js`, (2) add loopback `HOST` support in `src/server.js` (+ launcher default `127.0.0.1`), (3) emit the Baileys QR from `connection.update` and surface it in the existing web UI.
- **Why:** payload cannot boot without `sharp`; Android must not expose the server to the LAN; MVP wants QR pairing.
- **Note:** user can attach an Android device when needed (none attached right now).
- **Files expected to change:** `src/bot.js`, `src/server.js`, `public/index.html`, `poc/android-entry.js`, `opencode.md` POST.

### 2026-11-17 — POST — Minimal bot patches applied (pairing code retained)
- **Scope change:** user explicitly wants to **keep pairing-code flow** → the planned QR emit/render patch was **dropped**. QR stays out of MVP.
- **Changes:**
  - `src/bot.js`: `sharp` is now optional (`let sharp = null; try { require('sharp') } catch { warn }`); sticker/toimage throw a user-facing error when absent; ghost falls back to text; monitored-media thumbnail conversion skipped when absent.
  - `src/server.js`: `const HOST = process.env.HOST || '0.0.0.0'`; listen on `${HOST}:${PORT}` (desktop unchanged).
  - `poc/android-entry.js`: defaults `HOST=127.0.0.1`; `fail()` now throws instead of `process.exit(1)` (nodejs-mobile limitation).
- **Verification:** `node --check` passes for `src/bot.js`, `src/server.js`, `poc/android-entry.js`; with `sharp` load intercepted, `bot.js` loads and logs `[IMG] sharp native module unavailable`; normal load also succeeds.
- **Not changed:** `public/index.html` (pairing-code UI already sufficient).
- **Next:** get an APK built (CI or local SDK install), then test on a device with the pairing-code flow.

### 2026-11-17 — PRE — Local Android SDK install + first APK build
- **Phase/task:** Phase 1 (build/validation). User chose **local Android SDK**; test phone is **64-bit** (arm64-v8a).
- **About to do:** install cmdline-tools, then `platform-tools`, `platforms;android-35`, `build-tools;35.0.0`, `ndk;27.2.12479018`, `cmake;3.22.1` into `.android-sdk/`; fetch `nodejs-mobile` 24.18.0-0; build payload; stage; generate Gradle wrapper; `assembleDebug`.
- **Script prep:** `build-payload.sh` no longer runs `npm ci` (would wipe the Baileys patches) — it now requires an existing patched `node_modules`; zip/unzip fall back to Windows `bsdtar`; `.gitignore` covers `.android-sdk/`, `poc/.runtime/`, `poc/out/`.
- **Risks:** NDK download size/time; JDK 21 vs sdkmanager/AGP; 16 KB checks; `node::Start` signature.
- **Next:** extract cmdline-tools → install packages.

### 2026-11-17 — POST — Local Android SDK installed; runtime download interrupted
- **Done:** `sdkmanager` licenses accepted; installed `platform-tools`, `platforms;android-35`, `build-tools;35.0.0`, `ndk;27.2.12479018`, `cmake;3.22.1` under `.android-sdk/`. `adb version` 1.0.41 / 37.0.1 works.
- **Interrupted:** user aborted the `nodejs-mobile` download at ~49%; partial zip is invalid and will be deleted before retry.
- **Script prep:** payload script no longer runs `npm ci` (would wipe Baileys patches); zip/unzip fall back to Windows `bsdtar`; `.gitignore` updated.
- **Next:** fresh runtime fetch, 16 KB check, payload build, staging, Gradle 8.9 + `assembleDebug`.

### 2026-11-17 — PRE — Resume runtime + Gradle downloads, then build APK
- **About to do:** delete partial zips; re-download `nodejs-mobile` 24.18.0-0 (77 MB) and Gradle 8.9 (~130 MB) with silent curl; verify sha256; extract; 16 KB check; build payload; stage into `poc/android/`; `assembleDebug`.
- **User decision:** continue with local SDK and all 3 ABIs (estimated APK 170–200 MB). Device: 64-bit phone.
- **Next:** downloads first, then build steps.

### 2026-11-17 — PRE — Resume Gradle build with device attached
- **Status:** runtime verified (all 3 ABIs 16 KB PASS), payload built (10.3 MB zip), staged into `poc/android/`; Gradle build was aborted before completion but its dependency cache is retained.
- **About to do:** verify `adb devices` / device ABI, rerun `assembleDebug`, then `adb install` and test pairing code on the phone.
- **Next:** check device connection, then build.

### 2026-11-17 — POST — First `assembleDebug` failed (C++ standard)
- **Result:** 23 tasks ran in 24m14s; `buildCMakeDebug[arm64-v8a]` failed. All errors are V8/cppgc headers requiring C++20 (`concept`, `requires`, `std::ranges`, `v8config.h:13 "C++20 or later required."`). No `node::Start` signature error reached yet.
- **Fix:** set `CMAKE_CXX_STANDARD 20` and `target_compile_features(native-lib PRIVATE cxx_std_20)` in `poc/android/app/CMakeLists.txt`; rebuild incrementally.

### 2026-11-17 — PRE — Install APK on device and smoke-test boot
- **About to do:** check APK size / embedded libs, `adb install -r`, launch `com.cypher.md`, capture logcat for `android-entry`, `NodeService`, `SRV`, `IMG`.
- **Device:** Infinix X6728B (`147334056P010689`), 64-bit (`arm64-v8a` target).
- **Next:** if runtime boots, user tests pairing code in WebView.

### 2026-11-17 — POST — APK installed; Node runtime boots on device
- **Build:** `assembleDebug` succeeded after CMake C++20 fix; APK **193.3 MB**. `adb install -r` succeeded on Infinix X6728B (64-bit).
- **Boot proof:** WebView successfully loaded `http://127.0.0.1:10000/` (HTML/JS served by embedded Node); `NodeService` and WebView processes running.
- **Bug found:** WebView console shows `socket.io/socket.io.js` fetch failure via `sw.js` and `Uncaught ReferenceError: io is not defined` → PWA service worker must be disabled in the Android WebView.
- **Fix plan:** add `?android=1` to WebView URL; skip service-worker registration in `public/index.html` when that flag is present.

### 2026-11-17 — PRE — Disable service worker in Android WebView, rebuild
- **About to do:** `MainActivity` loads `?android=1`; `index.html` skips SW registration when present; rebuild/reinstall/retest socket.io connection.
- **Evidence:** direct `adb forward` check: `/status` returns `{"uptime":"44s","connections":[]}`, `/socket.io/socket.io.js` returns 200 — server itself is healthy.

### 2026-11-17 — POST — Fresh-install smoke test passes on device
- **Fixes:** `?android=1` in WebView URL; `index.html` skips SW registration; `versionCode` bumped 1→2 so payload is re-extracted; device app data cleared to remove the stale SW from the earlier install.
- **Result:** no WebView console errors after restart; `/status` returns `{"uptime":"25s","connections":[]}`; served `index.html` contains the SW-skip flag and pairing-code UI.
- **Next:** user enters a Nigerian number in the WebView and tests pairing-code flow; then send/receive + restart persistence.

### 2026-11-17 — PRE — Fix keyboard: stop WebView reload loop
- **Bug:** `MainActivity.poll` calls `webView.loadUrl(URL)` every 2 s (90 times), reloading the page while the user types → keyboard/input lost.
- **Fix:** poll `/status` over HTTP on a background thread, load WebView once when ready; add `windowSoftInputMode="adjustResize"`.
- **Next:** rebuild, reinstall, user retests pairing-code input.

### 2026-11-17 — POST — WebView reload loop fixed
- **Changes:** `MainActivity` now polls `/status` on a background thread and calls `loadUrl` once; added `windowSoftInputMode="adjustResize"`.
- **Verified:** rebuilt/reinstalled; UI dump shows `Runtime ready`, `CYPHER MD`, `CONNECT`, `Enter your number to get started`; no WebView console errors.
- **Next:** user retests keyboard + pairing-code entry.

### 2026-11-17 — PRE — Diagnose failed pairing on device
- **Symptom:** pairing code appears, but WhatsApp refuses login and UI stays loading.
- **About to do:** capture `/status`, UI text, and logcat around `[SRV] pair error`, `pairWithWhiskey`, `connection.update` to identify exact failure.
- **Note:** `preparePayload` deletes the payload dir on version bump, so `allowed_numbers.json` under `files/bot` is wiped on app updates — session auth under `files/data` survives; needs fix later.

### 2026-11-17 — PRE — Add runtime log file; persist allowed_numbers outside payload
- **Symptom:** after pairing code is shown and user tries to log in, `/status` stops responding (event loop stall); `CYPHER-NODE` logcat lines absent.
- **Fixes:** override `console.log/warn/error` in `android-entry.js` to append to `files/data/logs/runtime.log` plus `uncaughtException`/`unhandledRejection` hooks; move `ALLOWED_NUMBERS_FILE` from payload dir to `process.cwd()` (Android data dir) so app updates don't wipe it; bump versionCode to 3 for payload refresh.
- **Next:** rebuild/reinstall, ask user to retry pairing, pull log.

### 2026-11-17 — POST — Runtime file logging working; server healthy after restart
- **Verified via `run-as`:** `files/data/logs/runtime.log` contains boot logs: Node `v24.18.0`, mobile `24.18.0-0`, sharp unavailable (expected), `[STORAGE] file-based`, `[SRV] listening on 127.0.0.1:10000`, frontend connected.
- **Fix also applied:** `allowed_numbers.json` now lives in `process.cwd()` (Android data dir), not the replaceable payload.
- **Next:** user retries pairing with a fresh code; pull log to see exact failure.

### 2026-11-17 — POST — Pairing failure identified: 120s timeout
- **Log:** code emitted at `20:24:42`; `[PAIR] closed reason=408` at `20:26:42` (exactly +120 s), then `[SRV] pair error: Connection closed`. No `connection opened` — the app closed the socket itself.
- **Fix:** extend `pair.js` timeout 120 s → 300 s; bump versionCode to 4 and rebuild payload.
- **Also noted:** `/status` stops responding after the failed pairing attempt; will recheck after restart.

### 2026-11-17 — PRE — Monitor live pairing attempt
- **About to do:** poll `files/data/logs/runtime.log` via `run-as` and `/status` through `adb forward` while user enters the pairing code.
- **Watch for:** `connection opened`, `registered`, `connected:true`, or `closed reason=...` / `pair error`.

### 2026-11-17 — POST — Background freeze identified; wake lock + whitelist applied
- **Proof:** after WhatsApp link failed, `/status` timed out for 4+ min while the phone showed WhatsApp; one `am start` bringing CYPHER MD back to foreground instantly returned `{"uptime":"313s"}` and the pairing socket closed with 408. Conclusion: OEM freezes the backgrounded app process, pausing Node's event loop.
- **Fixes:** `NodeService` acquires `PARTIAL_WAKE_LOCK` (permission added); device whitelisted via `dumpsys deviceidle whitelist +com.cypher.md`, appops `RUN_IN_BACKGROUND`/`WAKE_LOCK` allowed, `am set-inactive false`; versionCode 5.
- **Next:** user retries pairing; monitor `/status` while app is backgrounded (do NOT foreground it during the test).

### 2026-11-17 — POST — OEM freeze confirmed; wake lock/whitelist insufficient
- **Test:** app foreground `/status` OK; pressing HOME → `/status` TIMEOUT twice. Disabled Doze (`dumpsys deviceidle disable`), allowed `RUN_ANY_IN_BACKGROUND`, `always_finish_activities=0`, wake lock held — background `/status` still TIMEOUT. Transsion/Infinix freezer kills the Node event loop regardless.
- **Implication:** pairing code cannot be entered on the same phone by switching apps, because the pairing socket is paused. Workarounds: split-screen (both apps resumed) or a second device / WhatsApp Web for code entry.
- **Next:** user chooses workaround; long-term add OEM battery/unfrozen guidance in app.

### 2026-11-17 — PRE — Pairing flow: generate code, then reconnect on return
- **Why:** OEM freeze pauses Node while user is in WhatsApp, killing the pairing socket (408). No split-screen or second device available.
- **Design:** `pairWithWhiskey` emits code, saves creds, closes socket after ~10 s, resolves with `{state, saveCreds}`. `server.js` stores pending pairing and waits for `confirm-code`; UI shows "I've entered the code" and auto-confirms when app becomes visible. `startBot` then reconnects with saved keys after WhatsApp has linked them.
- **Files:** `src/pair.js`, `src/server.js`, `public/index.html`, versionCode bump.
- **Next:** rebuild payload/APK, user tests same-phone flow.

### 2026-11-17 — POST — Reconnect-on-return pairing flow built
- **Changes:** `pair.js` resolves after code emission (10 s grace) with saved creds; `server.js` holds `pendingPairings` and handles `confirm-code`; `index.html` adds "I've entered the code" button + auto-confirm on visibility return; versionCode 6.
- **Verified:** `node --check` on both JS files; payload + APK rebuilt and installed.
- **Next:** user tests: request code → enter in WhatsApp → return to app (auto-confirm) → check `connected:true`.

### 2026-11-17 — PRE — Active monitoring of pairing attempt
- **About to do:** watch runtime log and `/status` continuously (up to 6 min) without foregrounding the app; report state changes and final outcome.
- **Watch for:** `pair request`, `[PAIR] code`, `confirm-code`, `connection opened`, `connected:true`, or `401/408`.

### 2026-11-17 — POST — Reconnect flow works, but WhatsApp returns 401
- **Log:** `pair request 20:54:19`, `[PAIR] code 20:54:25`, `[DATA] no persisted state 20:54:50` (confirm-code triggered reconnect), then `[CONN] closed reason=401`, `loggedOut, purging session` at 20:55:15.
- **Interpretation:** code display + return-triggered reconnect works; WhatsApp rejects the saved credentials as logged out → code/keys were not linked, likely number mismatch or socket closed before linking completed.
- **Next:** confirm the WhatsApp account number matches `2348126159499` exactly and how quickly the code was entered.

### 2026-11-17 — PRE — Keep Whiskey pairing socket alive until code entry (dual-Baileys split retained)
- **Correction:** user clarified the design: `@whiskeysockets/baileys` creates/registers the session, then `@lordmega/baileys` consumes it for bot features. Do NOT unify the fork.
- **Root cause:** new 10 s `finishTimer` closed the Whiskey socket before the user entered the code, so no device was registered and Lordmega reconnect returned 401.
- **About to do:** revert import to `@whiskeysockets/baileys`/`fetchLatestBaileysVersion`; extend socket grace to 120 s; only resolve with creds when `registered` is true, otherwise fail clearly.

### 2026-11-17 — POST — Whiskey socket grace restored (dual-Baileys split intact)
- **Changes:** `pair.js` again uses `@whiskeysockets/baileys` + `fetchLatestBaileysVersion`; code socket stays alive 120 s; resolve only when `creds.registered` is true (otherwise clear error). versionCode 7; payload/APK rebuilt and installed.
- **Next test:** request code → switch to WhatsApp **immediately** and enter within ~10 s → return; watch for `connection opened` instead of 401.

### 2026-11-17 — POST — Pairing succeeded on device
- **Log:** code `ND1R-D994`; Whiskey socket later closed `428` and the pending handler reported "Session closed before WhatsApp accepted the code", but Lordmega `startBot` then loaded the saved session and `/status` returned `connected:true` for `2348126159499`.
- **Interpretation:** saved Whiskey creds were accepted despite `registered` flag not being set on the Whiskey socket; the error message is premature/misleading.
- **Next:** verify message send/receive + restart persistence.

### 2026-11-17 — PRE — Test visibility overlay against OEM background freeze
- **Observation:** code `ND1R-D994` → brief `connected:true` → 7 s later `401 loggedOut`, session purged; Whiskey closed `428` before registration was acknowledged.
- **Hypothesis:** Infinix freezes/network-isolates the app when it leaves the screen, killing the pairing socket before WhatsApp confirms registration.
- **About to do:** add a tiny (2x2 px) `TYPE_APPLICATION_OVERLAY` window in `NodeService`, grant via adb for the test, and retry pairing to see if the socket survives the WhatsApp switch.

### 2026-11-17 — PRE — Add terminal-first diagnostic tracing
- **Feedback:** ad hoc `tail` was inadequate; need a repeatable terminal trace showing where the session handoff fails.
- **About to do:** add stage-tagged logs across `pair.js`, `server.js`, `bot.js`, `storage.js`; add `poc/scripts/trace.ps1` that dumps runtime log, auth creds, `/status`, appops/Doze/process state, and logcat in one command.

### 2026-11-17 — POST — Terminal trace tooling installed
- **Added:** `[TRACE]` stage logs in `pair.js` (start/auth/code/creds/close/finish/fail), `server.js` (request/pending/confirm/started), `bot.js` (start/open/close with registered + me), `storage.js` (auth folder); versionCode 8 rebuilt and installed.
- **Added:** `poc/scripts/trace.ps1` dumps status, numbered runtime log, trace-only lines, auth files, process/OEM/power state, and filtered logcat. `-Follow` streams new log lines to terminal.
- **Verified:** JS syntax checks; Gradle build/install; script parse OK; `-Follow` starts cleanly.

### 2026-11-17 — PRE — Drive same-phone pairing via adb
- **User instruction:** "do it yourself your connected to the phone" — automate UI with adb: open app, enter number, request code, navigate WhatsApp Linked Devices, enter code, then run terminal trace to verify handoff.
- **About to do:** dump UI hierarchy, locate controls by resource-id/text, drive taps/input, and monitor `[TRACE]` output throughout.

### 2026-11-17 — PRE — Passive trace: wait for bot handoff
- **User instruction:** stop driving WhatsApp UI; user will do UI. I only listen to runtime trace and report where the handoff starts/fails.
- **About to do:** stream new runtime log lines every 5 s, flag `[TRACE] server.confirm` / `[TRACE] bot.start` / `bot.open` / 401, and follow ~25 s after bot start.

### 2026-11-25 — PRE — Check second pairing attempt outcome
- **About to do:** one-shot status + log tail to see whether code `EMFQ-RTLP` ever produced `creds.update registered=true`, `server.confirm`, or `bot.start`.

### 2026-11-25 — POST — Pairing never reaches bot handoff
- First attempt: `registered=false me=none` → `creds.update registered=false me=2348126159499@s.whatsapp.net` → code `KHFC-JEK6` → 16 s later `428 Connection Terminated`, still `registered=false`; `pair.fail` fired. No `server.confirm` / `bot.start`.
- Second attempt: identical through code `EMFQ-RTLP`; then `/status` TIMEOUT and no further log lines (app backgrounded/frozen).
- **Conclusion:** WhatsApp never acknowledges the code on the Whiskey socket; Lordmega is never handed a registered session.

### 2026-11-25 — PRE — Fix 428 handoff failure with visibility overlay + tolerant handoff
- **Failure:** code path closed the Whiskey socket on `428 Connection Terminated` and called `pair.fail`, so `server.confirm` / `bot.start` never ran.
- **Fix 1:** add a small `TYPE_APPLICATION_OVERLAY` chip from `NodeService` so the OEM keeps the app visible/active while the user is in WhatsApp.
- **Fix 2:** on transient close (`408/428/503`) with a code already emitted, still hand saved creds to the bot (resolve) instead of rejecting; keep `[TRACE]` logs to see whether Lordmega registers or gets 401.

### 2026-11-25 — PRE — Listen for pairing on overlay build (v9)
- **About to do:** stream new runtime log lines; watch for `pair.code`, `pair.handoff`, `server.confirm`, `bot.start`, `bot.open`, and 401. Stay passive; user drives UI.

### 2026-11-25 — PRE — Resume listen, ignore auto-start bot.start
- **Correction:** previous monitor stopped on boot auto-start `bot.start` (stale session 401) before the user requested a code.
- **About to do:** arm monitor only after `pair.code` is seen; then watch `pair.handoff` → `server.confirm` → `bot.start` → `bot.open`/401.

### 2026-11-25 — PRE — Confirm successful pairing handoff lines
- **About to do:** read log lines 270-300 to capture the exact `pair.handoff` → `server.confirm` → `bot.start` → `bot.open` sequence from the successful attempt.

### 2026-11-25 — POST — Pairing success confirmed on v9 overlay build
- **Sequence:** code `HRMD-HJH1` → `creds.update registered=true` at 06:28:01/06:28:04 → Whiskey `515 Stream Errored (restart required)` → `pair.handoff registered=true` → `server.pending` → `server.confirm` → `bot.start preloaded=true` → `bot.open` → `ready — listening for commands` at 06:28:19.
- **Verified:** messages received; `ping` command executed and succeeded at 06:29:47; later 428/408 drops auto-reconnected and returned ready at 06:29:43 and 06:30:59.
- **Minor remaining:** `FATAL TypeError: terminated` from undici fetch is logged by `uncaughtException` but does not stop the bot; overlay chip remains visible and can be hidden after first successful registration.

### 2026-11-25 — PRE — Hide overlay after registration + silence undici noise
- **About to do:** `NodeService` checks `auth_info/*/creds.json` for `registered:true`; skip overlay when already registered and remove it as soon as registration appears. `android-entry.js` downgrades the harmless `TypeError: terminated` undici fetch error to a WARN. Bump v10, rebuild/install, verify.

### 2026-11-25 — PRE — Verify v10 build/install result
- **About to do:** check APK timestamp and installed package version because the previous build command returned no output.

### 2026-11-25 — PRE — Check adb device presence
- **About to do:** `adb devices` after install failed with "no devices/emulators found"; determine whether phone dropped USB/adb.

### 2026-11-25 — POST — v10 built, device unavailable for install
- **Built:** v10 APK at `poc/android/app/build/outputs/apk/debug/app-debug.apk` with overlay auto-hide and undici WARN filter.
- **Blocker:** `adb devices` shows no device; install/start could not run. Waiting for phone USB/adb reconnect.

### 2026-11-25 — PRE — Retry v10 install after device reconnect
- **About to do:** check `adb devices`; if the phone is back, install v10, grant overlay permission, start app, verify `session already registered, skipping overlay` in logcat and runtime health.

### 2026-11-25 — PRE — Stop 401-conflict from purging a valid session
- **Observation:** v10 overlay skipped correctly and bot opened, but 33 s later `401 err=Stream Errored (conflict)` hit the `loggedOut` branch and purged `registered=true` creds.
- **About to do:** treat `conflict` like `515`: keep session and schedule reconnect instead of deleting auth. Bump v11, rebuild/install, verify.

### 2026-11-25 — PRE — Listen for v11 re-pair and conflict handling
- **About to do:** user already requested a code on v11; stream new log lines armed after `pair.code`, watch for handoff, `bot.open`, and any `conflict` / 401 to confirm session is preserved.

### 2026-11-25 — PRE — Check syncing state after 428
- **About to do:** read latest runtime log to see whether the bot reconnected after `428 Connection Terminated`, and inspect the 428 purge guard in `bot.js`.

### 2026-11-25 — PRE — Stop 428 from deleting valid sessions
- **Observation:** after sync, bot opened at 07:24:38, then 428 again at 07:24:41. Current code deletes auth after 3 consecutive 428s, which would destroy a valid registered session.
- **About to do:** force-stop app to preserve creds, remove 428 purge branch, classify 428 as transient, bump v12, rebuild/install/start, and verify reconnects keep `registered=true`.

### 2026-11-25 — PRE — Listen for v12 re-pair and 428 persistence
- **About to do:** user is pairing again on v12 (code `E6PQ-8TVL`); stream trace until `bot.open`, then watch subsequent 428/401 for whether auth folder survives.

### 2026-11-25 — PRE — Final v12 health check
- **About to do:** one-shot check of auth directory, latest connection state, and `/status` after the user stopped the monitor.

### 2026-11-25 — POST — v12 validated before device dropped
- **Success:** pairing produced `registered=true me=2348126159499:97@s.whatsapp.net`; `server.confirm` → `bot.start preloaded=true` → `bot.open` → `ready — listening for commands`; messages received.
- **428 fix:** two subsequent `428 Connection Terminated` events were logged as transient and reconnected (`RECON in 13s`) without `purging session` or auth deletion.
- **Blocker:** phone dropped off adb before final one-shot health check; last observed state was reconnect-ready with creds preserved.

### 2026-11-25 — PRE — Resume final validation when device is back
- **About to do:** check `adb devices`; if present, verify auth folder survives, `/status` health, restart persistence, and a fresh reconnect cycle on v12.

### 2026-11-25 — PRE — Retry final validation with adb wait-for-device
- **About to do:** wait up to 90 s for the phone to reappear, then run auth/status/restart verification in one shell invocation to avoid the device dropping between calls.

### 2026-11-25 — POST — Restart persistence validated on v12
- Auth folder `2348126159499` survived force-stop/restart; auto-start reopened `bot.open user=2348126159499:97@s.whatsapp.net` and `ready — listening for commands`.
- `STATUS TIMEOUT` remains only the local HTTP probe while backgrounded; WhatsApp connection itself is alive/reconnects. v12 is the current installed build.

### 2026-11-25 — PRE — Trace slow WhatsApp sync
- **About to do:** find Baileys sync/history events, add lightweight counters for `messaging-history.set`, `messages.upsert`, contacts/chats, and reconnect gaps; rebuild/install and capture which phase stalls.

### 2026-11-25 — PRE — Stop registered-session 401 purge, then trace sync
- **Trace finding:** on v13 boot, `401 err=Connection Failure registered=true` purged a valid session before any `messaging-history.set`/status event; re-pair then hit 408/401. Sync instrumentation is installed but never got a chance to run.
- **About to do:** preserve creds for stream-style 401 (`Connection Failure|conflict|Stream Errored`), rebuild/install, then re-pair and capture `[SYNC]` history batch sizes.

### 2026-11-25 — PRE — Capture sync telemetry on v14 re-pair
- **About to do:** monitor from `pair.code` onward, printing `[SYNC] status`, `[SYNC] set` batch sizes, 10-second upsert stats, and reconnect events to identify the slow phase.

### 2026-11-25 — PRE — Diagnose UI connected but WhatsApp device offline
- **About to do:** check `/status`, recent `[SYNC]`/`[CONN]`/`[TRACE]` logs, and auth folder to see whether the Socket.IO UI flag is stale while the Baileys socket is actually down.

### 2026-11-25 — PRE — Watch active sync after reconnect
- **About to do:** stream only `[SYNC]`, `[TRACE]`, `[CONN]`, `RECON`, and `ready` lines for ~3 min to see whether history batches arrive and whether the next drop stalls reconnect.

### 2026-11-25 — PRE — Keep tiny overlay + fix stale connected UI
- **Trace:** no `messaging-history.set`; only `append` upserts with ~195 s lag at ~2 msgs/10s, interrupted by `428` every few minutes. Overlay is removed after registration, so OEM freezes the process again and reconnect timers stall.
- **About to do:** keep a 2x2 px overlay after registration (chip before), emit `disconnected` from `bot.js` on close and handle it in the UI, bump v15, rebuild/install, and watch for uninterrupted sync.

### 2026-11-25 — POST — Sync trace complete on v15
- **Trace confirmed:** syncType=5 (1000 contacts) then syncType=3 RECENT chunks with ~5,000 messages each (chunks 1–7, ~35k messages), followed by `messaging-history.status INITIAL_BOOTSTRAP complete` and syncType=0 latest 840 messages; live notify/append traffic resumed with low lag.
- **Fix validated:** tiny overlay survives registration, so no 428 stalls during this sync; UI also now shows `disconnected` when Baileys drops instead of staying falsely "connected".
- **Current build:** versionCode 15 / `0.2.4-poc`, installed and syncing normally.

### 2026-11-25 — PRE — Former-session reload banner + cancel
- **Requirement:** when the app starts with a saved session, show "former session reloading" with a **Cancel former session** button; cancelling asks for the number again and starts fresh pairing.
- **About to do:** emit `session-reloading` from server auto-start; add UI banner/button; add `cancelFormerSession` in bot.js to stop socket, clear timers, delete auth; wire server `cancel-former-session` handler.

### 2026-11-25 — PRE — Use user-added image as app icon
- **Requirement:** replace the default Android launcher icon with the image the user added.
- **About to do:** locate the added image, generate/copy `mipmap` launcher icon assets, update `AndroidManifest.xml` `android:icon`/`android:roundIcon`, rebuild and install v19.

### 2026-11-25 — POST — App icon set
- **Done:** root `Cyber Orange WhatsApp Bot Emblem.png` (1254×1254) resized into `mipmap-mdpi/hdpi/xhdpi/xxhdpi/xxxhdpi` as `ic_launcher.png` + `ic_launcher_round.png`; manifest uses both; v19 built and installed.

### 2026-11-25 — PRE — Slow sync after reconnect
- **Observed:** `/status` connected=true, auth intact, device awake with wake lock held, Doze ACTIVE, network reachable (71–715 ms RTT jitter).
- **Cause:** repeated `408` drops (`ENOTFOUND web.whatsapp.com`, handshake timeout) force reconnects; WhatsApp replays missed messages in bursts — 26 appends @ ~17.7 min lag, then 31 @ ~28.5 min. No bulk `messaging-history.set` in these reconnects.
- **About to do:** harden DNS/keepalive around `web.whatsapp.com` and reduce 408 reconnect churn so backlog replay stays small.

### 2026-11-25 — PRE — Diagnose .vv failure
- **Requirement:** find out why the `.vv` view-once command failed.
- **About to do:** trace `.vv` handler and VV send/receive patches, correlate with runtime logs, identify exact failing step.

### 2026-11-25 — PRE — Research OutlawV1 Baileys replacement
- **Requirement:** user was asked to replace only `@lordmega/baileys` with OutlawV1 Baileys; investigate package/repo, view-once handling, API compatibility, and migration risk before changing code.
- **About to do:** research npm/GitHub/docs, compare `rvo`/VV patch behavior and patched LID/VV fixes, then report recommendation.

### 2026-11-25 — POST — OutlawV1 research complete; package swap not recommended
- **Package identity:** `@outlawv1/baileys` does not exist (`npm view` returned `E404 Not Found`). The real package is `@outlaw1/baileys`, versions `0.0.1`–`0.0.4`, latest `0.0.4`.
- **Claimed features:** README/pkgstats advertise `sock.rvo()`, "Android browser support to receive view-once messages", automatic E2EE edit decryption, `messageSecret` support, interactive messages/albums, and newsletter-media fixes.
- **Security blocker:** `LWA-2026-14334` confirms `@outlaw1/baileys@0.0.4` as malicious; `lib/Utils/messages.js` and `lib/Socket/newsletter.js` are obfuscated with hidden strings/control flow; related advisory `LWA-2026-14325` flags `0.0.3`; Corgea/pkgwarden report forced WhatsApp channel follows in the Outlaw/Lordmega fork family and advise never installing/executing `@outlaw1/baileys` or `@lordmega/baileys`.
- **VV root cause:** WhiskeySockets issue #2930 and PRs #2201/#2393 show November 2026 WhatsApp server behavior withholds VV content from web-class companions; full VV delivery requires an Android-class companion (`Browsers.android()`), usually a full re-pair; `sock.rvo()` cannot recover content that was never delivered. Business accounts have extra caveats.
- **Decision:** do **not** replace `@lordmega/baileys` with OutlawV1. Recommended safe path is to keep a trusted Baileys source, set Android-class browser identity in pairing/bot sessions, re-pair the number, then retry `.vv`.
- **Next:** report this to the user and wait for approval before changing browser identity/re-pairing; no code or dependency was changed by this research.

### 2026-11-25 — PRE — Android-class companion pairing for VV
- **Approved:** user chose "Use Android-class" after OutlawV1 research; do not install `@outlaw1/baileys`.
- **Requirement:** make the pairing/bot sessions register as Android-class so November 2026 WhatsApp VV fanout delivers media, then rebuild and validate `.vv`.
- **About to do:** inspect `Browsers` support in installed Baileys packages, patch `src/pair.js` and `src/bot.js` browser identities, rebuild/install, and guide re-pairing.

### 2026-11-25 — POST — Android-class identity built; install blocked by missing device
- **Inspected:** `@whiskeysockets/baileys` had no `Browsers.android()` and always used web-class UserAgent; `@lordmega/baileys` already had `Browsers.android()` with `ANDROID_PHONE` registration.
- **Patched:** Whiskey `browser-utils.js` (`Browsers.android`, `isAndroidBrowser`, `ANDROID_PHONE` map), `validate-connection.js` (`MACOS` UserAgent for Android + `ANDROID_PHONE` registration), and `socket.js` (pair code id `1`, display `Chrome (Mac OS)`). Documented in `AGENTS.md` and added payload marker checks in `poc/scripts/build-payload.sh`.
- **App code:** `src/pair.js` and `src/bot.js` now use `Browsers.android('14')`; version bumped to v24 / `0.3.3-poc` with UI cache-bust `?android=1&v=24`.
- **Verified:** `node --check src/pair.js src/bot.js` passed; Whiskey registration payload decoded as `userAgent.platform=24`, `webSubPlatform=0`, `platformType=16`, `os=14`; Lordmega payload decoded as `userAgent.platform=0`, no `webInfo`, `platformType=16`, `os=14`.
- **Built:** payload `poc/out/bot-payload.zip` = 4003 files / 42,446,921 bytes; Gradle `assembleDebug` succeeded; APK at `poc/android/app/build/outputs/apk/debug/app-debug.apk`.
- **Blocker:** `adb devices -l` showed no device; old wireless ports `37167`, `45871`, `33239` all failed. v24 not installed yet, so re-pair and `.vv` validation are still pending.
- **Next:** user must connect USB or provide the current wireless debugging connect port; then install v24, cancel/delete the existing web-class session, re-pair, and send a VV from another account.

### 2026-11-27 — POST — v24 installed; stale web-class session purged
- **Device:** USB adb device `147334056P010689` connected; v24 installed successfully; package reports `versionCode=24`, `versionName=0.3.3-poc`.
- **Startup:** app launched; server auto-started saved `2348144951254`, then Baileys returned `401 Connection Failure`; bot logged out and purged that auth folder. This is expected for the old web-class registration and leaves a clean state for re-pairing.
- **Next:** user enters the number and requests a fresh pairing code in the app; then confirm in WhatsApp and send a view-once message from another account while watching `[VV]` diagnostics.

### 2026-11-27 — PRE — Re-pair v24 as Android-class and validate `.vv`
- **About to do:** monitor pairing-code trace for Android-class registration (`pair.code`, `pair.handoff`, `bot.open`), then test `.vv` delivery with a fresh VV from another account.
- **Success criteria:** Linked Devices shows Android-class companion, incoming VV has media/full message in cache, and `.vv` reuploads normal media instead of `No valid media URL or directPath present in message`.

### 2026-11-27 — PRE — Fix stale "former session reloading" banner
- **Observed:** after v24 startup, old session got `401`, was purged, and auth files are empty, but UI can remain stuck on "Former session reloading" because `reloadingSessions` is never cleared.
- **About to do:** derive connecting state from live `isConnecting`/`connections` maps instead of stale `reloadingSessions`, rebuild payload/APK with version bump, install, and re-check UI state.

### 2026-11-27 — POST — Reload banner hardened; user input was actual delay cause
- **User clarification:** the long "former session reloading" state was caused by the user entering a wrong number, not by a runtime hang.
- **Code changed anyway:** removed stale `reloadingSessions` from `src/server.js`; `connection-state` and `session-reloading` now derive from live `isConnecting`/`connections`, so a purged/failed former session cannot keep the banner active.
- **Version bumped in source:** v25 / `0.3.4-poc`, UI cache-bust `?android=1&v=25`; `node --check src/server.js` passed.
- **Build state:** payload rebuild was attempted but did not complete before the user clarification; `poc/out/bot-payload.zip` is currently absent, assets still contain the v24 payload, and v25 APK is not built/installed.
- **Next:** if v25 is still wanted, rebuild payload + APK, install, and continue Android-class re-pair/VV validation; otherwise keep installed v24.

### 2026-11-27 — PRE — Build/install v25
- **Requirement:** user wants v25 built despite the wrong-number clarification.
- **About to do:** rebuild payload from current source, copy into Android assets, assemble debug APK, install over v24 on USB device, and verify versionCode 25.

### 2026-11-27 — POST — v25 built, installed, connected
- **Built:** payload rebuilt from current source (4003 files / 42,446,802 bytes), copied to Android assets, and Gradle `assembleDebug` succeeded.
- **Installed:** APK installed over v24 on USB device `147334056P010689`; package reports `versionCode=25`, `versionName=0.3.4-poc`.
- **Runtime:** app launched and `/status` showed `connections":[{"number":"2348144951254","connected":true}]`; trace showed `bot.start` → `bot.open user=2348144951254:64@s.whatsapp.net` → `ready — listening for commands`.
- **Session:** saved creds show `registered=true`, `me.id=2348144951254:64@s.whatsapp.net`, `platform:"smba"` (Business Android-class registration).
- **Next:** test `.vv` with a fresh view-once media message from another account and inspect `[VV]`/`[VVD]` diagnostics.

### 2026-11-27 — PRE — Diagnose false connected after failed link
- **Reported:** WhatsApp shows "couldn't link device" after code entry, but app shows connected.
- **About to do:** inspect pair/bot trace, status, creds state, and determine whether the app is reporting an old saved session rather than the failed new pairing.

### 2026-11-27 — POST — Fix false connected and align runtime identity
- **Trace:** code flow wrote `registered=true` creds and advanced device JID to `:65` then `:66`, but runtime immediately closed with `reason=401 err=Connection Failure`; server-side creds alone were not a usable WhatsApp link.
- **UI bug:** `request-code` killed the old socket via `removeAllListeners()` without emitting a reset, and `/status` polling skipped while status had `success`, so the frontend kept showing "✅ WhatsApp Connected Successfully!" after a failed re-pair.
- **UI fix:** added `pairing-started` and `checking-code` socket events, gated `confirm-code` on `creds.registered` with a 30s wait, made unregistered pairing timeout/fail purge auth, and made `/status` polling clear stale success when no live connection exists.
- **Identity bug:** Whiskey pairing registered Android-class with UserAgent `MACOS` and `webInfo.webSubPlatform=0`; Lordmega runtime login used UserAgent `ANDROID` and omitted `webInfo`, causing the runtime socket to be rejected even with `registered=true`.
- **Identity fix:** patched `node_modules/@lordmega/baileys/lib/Utils/validate-connection.js` so Android-class runtime login uses `MACOS` and always includes `webInfo`; documented in `AGENTS.md` and added build-marker checks in `poc/scripts/build-payload.sh`.
- **Verified:** both WhiskeySockets and Lordmega now generate `{ platform: 24, webSubPlatform: 0, hasWebInfo: true }` for `Browsers.android('14')`.
- **Build:** v26 (UI/state fixes) was built, installed, launched, and reproduced the 401. v27 adds the runtime identity patch; payload rebuilt (4003 files / 42,448,934 bytes), assets updated, and Gradle `assembleDebug` succeeded.
- **Runtime check:** after v26 launch, `bot.start` with saved `:66` creds still closed with `reason=401`, confirming the identity mismatch rather than a stale banner alone.
- **Blocked:** v27 install pending because USB device disconnected before `adb install -r`.
- **Next:** reconnect USB, install v27, launch app, confirm `/status` shows a live connection and `bot.open` succeeds with `user=2348144951254:66@s.whatsapp.net` (or a fresh code if re-paired), then test `.vv`.

### 2026-11-27 — PRE — Diagnose VV failure after successful Android-class pair
- **Observed:** v27 installed and paired fresh as `2348144951254:68@s.whatsapp.net`; runtime connected, sync and `.ping` worked.
- **Failure:** incoming VV logged `[VVD] unavailable attrs={"type":"view_once"}` and `[VV] upsert isViewOnce=true url=false directPath=false`; `.vv` failed with `No valid media URL or directPath present in message`.
- **About to do:** determine whether Business/`smba` companion requires SMB Android identity, and whether any server-sent VV media content can be recovered from another stanza or sync record.

### 2026-11-27 — PRE — Add SMB Android Business companion identity for `.vv`
- **Research:** WhiskeySockets issue #2782 reports WhatsApp Business companions need `UserAgent.Platform.SMB_ANDROID=10` plus `webInfo` and `companion_platform_id=1`; `MACOS=24` pairs but VV stays empty. DeviceProps must remain `ANDROID_PHONE=16`.
- **About to do:** add explicit `Browsers.androidBusiness('14')` opt-in to Whiskey and Lordmega, use it in `src/pair.js` and `src/bot.js`, rebuild/install v28, re-pair fresh, and test `.vv`.
- **Expected:** fresh Business registration sends SMB Android identity at link time; incoming VV includes media/`directPath` or a full cached stanza, allowing `.vv` to reupload.

### 2026-11-27 — POST — v28 built/installed with SMB Business identity; re-pair pending
- **Code patch:** added `Browsers.androidBusiness('14')` to Whiskey and Lordmega; both `getUserAgent()` implementations emit `SMB_ANDROID` for that flavor while `getPlatformType()`/`getPlatformId()` still emit `ANDROID_PHONE`. Whiskey `isAndroidBrowser()` recognizes both Android and AndroidBusiness so pairing still uses `companion_platform_id=1` / `Chrome (Mac OS)`.
- **App patch:** `src/pair.js` and `src/bot.js` now use `Browsers.androidBusiness('14')`; `AGENTS.md` documents the Business patch; `build-payload.sh` verifies SMB/Business markers.
- **Verified identity:** Whiskey and Lordmega both produced `browser=["14","AndroidBusiness",""]`, `loginPlatform=10`, `loginWebInfo.webSubPlatform="WEB_BROWSER"`, `regPlatform=10`, `regWebInfo.webSubPlatform="WEB_BROWSER"`, `platformType=16`, `os="14"`; Whiskey companion platform id remained `"1"`.
- **Build:** payload rebuilt (4003 files / 42,449,837 bytes), Gradle `assembleDebug` succeeded, APK installed on USB device `147334056P010689`; package reports `versionCode=28`, `versionName=0.3.4-poc`.
- **Runtime state:** v28 launch auto-started the existing v27 `:68@s.whatsapp.net` session, so the active companion is still the old `MACOS`/`smba` registration. Fresh pairing is required to apply SMB Android Business identity.
- **Next:** user removes old linked device from WhatsApp, requests a new pairing code in v28, confirms it, then sends a view-once and runs `.vv` while logs are monitored.

### 2026-11-27 — PRE — Check VV failure after v28 install
- **Reported:** user says view-once still failed after v28 install.
- **About to do:** inspect live status, active creds, and recent `[VV]`/`[VVD]`/pair logs to determine whether the v28 SMB Business identity was actually exercised.

### 2026-11-27 — POST — Failure was on stale v27 session; v28 re-pair not done
- **Status:** `/status` showed one live connection for `2348144951254`, uptime `140s`.
- **Creds:** active session is still `2348144951254:68@s.whatsapp.net`, `platform=smba`, `pairingCode=EGK1H1Z6` — the old v27 pairing. There was no new `server.request` / `pair.code` after v28 install at `10:32`.
- **Logs:** `.vv` at `10:33:07` used `fullCached=false media=no-url` and failed with `No valid media URL or directPath present in message`; no new `[VVD]` stanza from a fresh v28-linked session.
- **Conclusion:** SMB Android Business patch was not exercised. `.vv` still fails only because runtime is using the old `MACOS` registration.
- **Next:** user must remove the old linked device in WhatsApp, request a fresh v28 pairing code, confirm it, then send a view-once and reply `.vv`.

### 2026-11-27 — PRE — Fix pairing confirm race and premature close
- **Reported:** user says the bot closes the pairing attempt before they return from WhatsApp and shows `No pending pairing. Please request a new code.`
- **Observed:** v28 pairing attempts at `10:36`–`10:39` produced several codes, but `pendingPairings` is only set after `pairWithWhiskey()` resolves; the frontend can emit `confirm-code` earlier, and the 120s `pair.timeout` closes the attempt too soon.
- **About to do:** track in-flight pairing promises, make `confirm-code` wait for them instead of immediately erroring, extend the pairing window to match the UI's 5-minute message, and rebuild/install v29.
- **Expected:** user can leave the app, enter the code in WhatsApp, return, and confirm without a false `No pending pairing` error or premature close.

### 2026-11-27 — POST — v29 built/installed; pairing confirm race fixed
- **Server fix:** added `pendingPairingPromises` so `confirm-code` waits for an in-flight `pairWithWhiskey()` promise instead of immediately emitting `No pending pairing. Please request a new code.`
- **Confirm wait:** after the pairing promise resolves, confirm now waits up to 120s for `creds.registered` and `creds.me.id` before starting the bot.
- **Pair fix:** pairing timeout raised from 120s to 300s to match the UI message that says the code has a 5-minute window.
- **Verification:** `node --check src/server.js` and `node --check src/pair.js` passed.
- **Build/install:** payload rebuilt (4003 files / 42,450,506 bytes), Gradle `assembleDebug` succeeded, APK installed on USB device `147334056P010689`; package reports `versionCode=29`, `versionName=0.3.4-poc`.
- **Next:** user removes the old linked device, requests a fresh v29 code, enters it in WhatsApp at their own pace, returns to confirm, then retests `.vv`.

### 2026-11-27 — PRE — Diagnose WhatsApp "couldn't link device" after v29
- **Reported:** WhatsApp rejected the latest pairing attempt with "couldn't link device".
- **About to do:** inspect the newest pairing trace, auth state, and socket error reason to determine whether SMB Android registration was rejected or the app started the wrong session.
- **Expected:** identify whether the failure is registration identity, stale linked-device state, or UI confirm/runtime handoff.

### 2026-11-27 — POST — v29 SMB pairing incomplete; wrong number used in latest attempts
- **Logs:** latest pairing attempts were for `2348126159499` (the `.vv` target), not the usual Business number `2348144951254`.
- **Failure shape:** code `9TY4-KC5N` generated at `10:42:10`, `creds.registered=true` at `10:42:26` but `me` stayed `2348126159499@s.whatsapp.net` with no `:device` JID; timeout fired at `10:44:10`, then runtime got `401 Connection Failure`.
- **Second attempt:** code `6792-FQN7` at `10:51:39` repeated the same incomplete registration (`registered=true`, no device JID).
- **Requests for `2348144951254` at `10:51:18`/`10:51:33`/`10:51:34` never reached `pair.start`; no code was generated for the intended Business number.
- **Conclusion:** the visible "couldn't link device" is consistent with an incomplete/failed registration for the wrong number and/or SMB Android identity rejection. v27's MACOS Android identity linked successfully on `2348144951254`; SMB Android identity has not produced a successful link.
- **Next:** clarify the intended number and choose whether to revert to known-working MACOS Android identity or add an automatic SMB→MACOS fallback.

### 2026-11-27 — PRE — Revert to known-working MACOS Android pairing identity
- **User decision:** "yes please we can find new ways for .vv just need to study why this one is failing".
- **About to do:** switch `src/pair.js` and `src/bot.js` back from `Browsers.androidBusiness('14')` to `Browsers.android('14')`, keep the SMB patch available in node_modules for later study, rebuild/install v30, and restore stable linking.
- **Expected:** WhatsApp pairing succeeds again with the v27 identity; `.vv` remains under investigation.

### 2026-11-27 — POST — v30 built with MACOS identity; install blocked by disconnected USB
- **Reverted:** `src/pair.js` and `src/bot.js` use `Browsers.android('14')` again; SMB Business patch remains available in `node_modules` for later `.vv` study. `build-payload.sh` source markers updated accordingly.
- **Docs:** `AGENTS.md` now records that the SMB flavor rejected this project's Business account (`smba`) and was reverted.
- **Verification:** `node --check src/pair.js` and `node --check src/bot.js` passed.
- **Build:** payload rebuilt (4003 files / 42,450,490 bytes), Gradle `assembleDebug` succeeded.
- **Blocker:** `adb install -r` failed with `no devices/emulators found` because USB disconnected before install. v30 APK is built at `poc/android/app/build/outputs/apk/debug/app-debug.apk` but not installed.
- **Next:** user reconnects USB; install v30, remove the bad partial auth folder `files/data/auth_info/2348126159499`, launch, pair the intended Business number with the known-working identity, then continue studying `.vv` without changing runtime identity.

### 2026-11-27 — PRE — Study latest global Baileys view-once access methods
- **Requested:** research the newest ways people access view-once media in newer Baileys versions and report findings before choosing the next `.vv` approach.
- **About to do:** search GitHub issues/PRs/discussions and current code references for 2026 view-once receive behavior, companion identity changes, `rvo`, `viewOnceMessageV2`, and server-side withholding.
- **Expected:** produce a concise evidence-based summary with viable paths and rejected/dead paths for this project.

### 2026-11-27 — POST — View-once study complete: server-side withholding, phone-class path only
- **Sources checked:** npm dist-tags (`latest=7.0.0-rc14`, `legacy=6.7.24`), WhiskeySockets issues #2930 / #2907 / #2782, PRs #2201 / #2393, whatsmeow #1362, whatsapp-web.js #3275 / #3349, and Android WhatsApp 2.26.41.6 view-once reverse-engineering notes.
- **Installed vs current:** project has `@whiskeysockets/baileys@7.0.0-rc13` and `@lordmega/baileys@0.3.26`; current upstream Baileys latest is still rc14. rc14 contains `Browsers.android()` from PR #2201; project already carries equivalent local Android/browser patches.
- **Main finding:** since Nov 2026 WhatsApp intentionally withholds view-once media from web-class companions. Web sessions receive empty VV envelopes / `messageStubParameters: ["Message absent from node"]` / `view_once_unavailable_fanout`; rc14 acknowledges and skips placeholder resend for that type. PDO cannot recover it.
- **Dead path:** quote/reply recovery is broken because quoted VV messages are stripped of `mediaKey`, hashes, and `directPath`; result is `cannot derive from empty media key`. Local caching cannot recover media that was never delivered.
- **Viable path:** fresh phone-class Android companion pairing (`Browsers.android('13'/'14')`, re-pair required) restores delivered VV content for normal accounts; confirmed in PR #2201 reports and issue #2930 reproduction. Runtime identity must match registration identity.
- **Business caveat:** `SMB_ANDROID` with `webInfo` + Chrome `companion_platform_id=1` restored VV on a Business primary `smbi` in issue #2782, but stock `Browsers.android()` gives `ANDROID` and is rejected by Business accounts. This project's Business primary is `smba`; SMB pairing was rejected, so source remains reverted to the stable MACOS-compatible Android identity.
- **Protocol change:** WhatsApp Android 2.26.41.6 uses inline `viewOnce` fields under flag 8784 (`imageMessage.viewOnce`, `videoMessage.viewOnce`, `audioMessage.viewOnce`) and can stop wrapping media in `viewOnceMessageV2`. Installed Lordmega decode patch only detects wrapper-inner VV, so adding inline-field detection is the cheapest local improvement; it will not recover media from stubs.
- **Cross-stack:** whatsmeow maintainer says linked-device omission is expected behavior; whatsapp-web.js users reported Web VV downloads blocked since 2025. This is not a single-library regression and has no known country-specific bypass.
- **Next:** keep current stable identity, add inline VV detection on receive/cache paths, emit a graceful unavailable placeholder when only stubs arrive, and only test fresh phone-class/SMB pairing with an account where that identity is accepted.

### 2026-11-27 — PRE — Apply true Android identity fix with trace logging
- **Requested:** implement the researched phone-class Android identity fix and add enough logging to trace pairing/login/VV problems later.
- **About to do:** change Whiskey and Lordmega UserAgent handling from MACOS/web-class to true Android, keep `DeviceProps.ANDROID_PHONE` and Chrome companion id, add inline VV detection, add non-secret identity/pairing/VV logs, update docs/build markers, then verify/build.
- **Expected:** a fresh pair with a normal account should be registered as phone-class Android and should receive VV media; if it fails, logs should show exactly which identity fields were sent and where VV content was lost.

### 2026-11-27 — POST — v31 built with true Android identity and VV trace logging
- **Identity changed:** both `@whiskeysockets/baileys` and `@lordmega/baileys` `validate-connection.js` now emit `ANDROID` for `Browsers.android('14')`, omit `webInfo`, keep `DeviceProps.ANDROID_PHONE`, and log `[BAILEYS-IDENTITY]`. `Browsers.androidBusiness('14')` still emits `SMB_ANDROID` with `webInfo` as an opt-in.
- **Runtime:** `src/pair.js` logs `[TRACE] pair.identity` / `pair.open`; `src/bot.js` logs `[TRACE] bot.identity` / `bot.creds` / richer `bot.open` including account platform.
- **VV handling:** added inline `viewOnce` detection in the Lordmega decode patch and in `src/bot.js` (`getViewOnceInner`, `hasInlineViewOnce`, `getViewOnceMedia`), plus `[VVD] decode`, `[VV] upsert`, `[VV] unavailable`, `.vv`, `???`, and monitored-forward logs with booleans/key byte counts only.
- **Docs/build:** `AGENTS.md` and `poc/scripts/build-payload.sh` updated for true Android identity and logging markers.
- **Verification:** `node --check` passed for `src/pair.js`, `src/bot.js`, both `validate-connection.js` files, and `decode-wa-message.js`. Payload rebuilt (4003 files / 42,455,447 bytes), copied to Android assets, Gradle `assembleDebug` succeeded.
- **Blocker:** `adb devices` shows no device, so v31 is built but not installed. Current Business `smba` may reject true Android; test with a normal WhatsApp account or an account that accepts the chosen phone-class identity.
- **Next:** reconnect USB, install v31, clear old auth, pair `Browsers.android('14')` fresh, then use `[BAILEYS-IDENTITY]` / `[VV]` logs to confirm delivery path.

### 2026-11-27 — PRE — Add .removeunreact group cleanup command
- **Requested:** when replying/tagging a message with `.removeunreact`, list everyone who reacted to that message using LID or JID identity, then remove group members who did not react.
- **About to do:** inspect existing command/reaction/group-admin/kick patterns, implement the command with LID/JID normalization, add trace logs, verify syntax, and rebuild.
- **Expected:** trusted senders can reply to a reacted message and remove non-reactors from the group without failing on LID-addressed reactions.

### 2026-11-27 — POST — .removeunreact added; v32 built
- **Implemented:** `.removeunreact` in `src/bot.js` for admin-only group use. Reply to a message; bot lists tracked reactors first, then removes group members who did not react.
- **Identity:** `buildReactionAliasMap()` canonicalizes LID/JID reactor keys using group metadata (`p.id`, `p.phoneNumber`, `p.lid`, digit aliases); removals use `p.id`, mentions prefer phone JID when available.
- **Reaction tracking:** added `messages.reaction` listener with `reactionStore` keyed `<group>:<message-id>`, cleared reactions remove stored entries, store prunes at 24h/20k entries. Only reactions seen while bot is online are known; no public historical reaction query exists.
- **Safety:** owner/sender and bot are protected; if zero reactions were tracked, command aborts unless `.removeunreact force` / `.removeunreact all` is used. Admin + bot-admin + premium checks included.
- **Logs:** `[REACT]` for tracked/cleared reactions; `[UNREACT]` for each removal and final summary. Help/menu updated.
- **Verification:** `node --check src/bot.js` passed. Payload rebuilt (4003 files / 42,465,005 bytes), Gradle `assembleDebug` succeeded for versionCode 32.
- **Blocker:** `adb devices` shows no connected phone, so v32 is built but not installed.
- **Next:** reconnect USB, install v32, then test by reacting to a fresh message in a group before running `.removeunreact` on that reply.

### 2026-11-27 — POST — v32 installed
- **Device:** `147334056P010689` connected via adb.
- **Action:** `adb install -r poc/android/app/build/outputs/apk/debug/app-debug.apk` succeeded.
- **Next:** launch v32; test `.removeunreact` by replying to a fresh message after members react while the bot is online. For true Android/VV testing, clear old auth and pair fresh first.

### 2026-11-27 — PRE — Fix `.removeunreact` false removals
- **Observed logs:** runtime had one tracked reaction on `3EB005F742105542FD1A41@120363434224607256@g.us`, from the bot/owner LID `97947316420818@lid`; no reaction events were seen for the four members removed. A second message had no `[REACT]` events at all, so a forced run removed ten members.
- **Root cause/limit:** Baileys has no historical reaction query; only reactions seen live after the bot starts can be counted. Immediate removal from incomplete data can remove members who reacted before tracking started.
- **Fix plan:** change `.removeunreact` to preview-only by default, list both reactors and targets, require a second `.removeunreact confirm` within 5 minutes, protect owner/bot, reject when only protected/self reactions were seen unless `force` is used, and log `preview` with human/pending counts.

### 2026-11-27 — POST — v33 installed: `.removeunreact` now preview/confirm
- **Logs checked:** v32 runtime showed only one reaction on the tested message, from the linked account's own LID `97947316420818@lid`; no `[REACT]` events existed for removed members. A second run had no reaction events at all.
- **Fix:** `.removeunreact` is now preview-only. It lists reactors and planned removals, then requires `.removeunreact confirm` on the same reply within 5 minutes. It refuses when only protected/self reactions are visible unless `force` is used, and aborts if membership changed after preview.
- **Safety:** `removeUnreactPending` snapshots targets; no removal happens during preview. Help/menu, AGENTS.md, and build markers updated.
- **Build/install:** payload rebuilt (4003 files / 42,467,718 bytes), Gradle `assembleDebug` succeeded for versionCode 33; `adb install -r` succeeded and app launched. Runtime reached `server.started` with `user=2348126159499:6@s.whatsapp.net lid=97947316420818:6@lid platform=android`.
- **Trace hardening:** `poc/scripts/trace.ps1` previously printed entire single-line `creds.json` when matching fields; it now prints only `registered`, `me.id`, `me.lid`, and `platform`.
- **Next:** test preview only: reply to a message with `.removeunreact`, inspect reactor/target lists, then only send `.removeunreact confirm` if the target list is correct.

### 2026-11-27 — POST — Current sync payload checked
- **Status:** `/status` reports `2348126159499` connected.
- **Initial sync:** `messaging-history.status` complete (`syncType=0`, explicit), `messaging-history.set` with `chats=400 contacts=400 messages=853 isLatest=true`; earlier v32 run had 847 messages.
- **Follow-up sync:** `syncType=4 chunkOrder=1 contacts=1000 messages=0`, then `syncType=5` completion marker.
- **Live traffic:** repeated 10s windows show small `upserts/notify/append` counts (e.g. `upserts=13 notify=12 append=1`) with no active full resync.
- **Reaction implication:** history sync contains chats/contacts/messages only; Baileys event buffer has no historical reaction restoration, so `.removeunreact` still depends on live `messages.reaction` events observed while the bot is online.

### 2026-11-27 — POST — Report: 32-bit pairing refusal vs 64-bit Infinix success
- **Scope:** stopped `.removeunreact` work and analyzed the reported v32 pairing failure on a 32-bit device while the same flow works on a 64-bit Infinix.
- **Device check attempted:** no adb device is currently attached (`adb devices` empty), so no 32-bit runtime log was available.
- **APK check:** `app-debug.apk` contains `lib/arm64-v8a`, `lib/armeabi-v7a`, and `lib/x86_64` copies of `libc++_shared.so`, `libnative-lib.so`, and `libnode.so`. Gradle `abiFilters` includes all three ABIs; `minSdk=24`, `targetSdk=35`.
- **16KB check:** `llvm-readelf -l` shows all vendored `libnode.so` files use `Align=0x4000`; `armeabi-v7a/libnode.so` is 78,645,932 bytes. Packaging and 16KB alignment are not missing.
- **Identity check:** the 64-bit Infinix logs show successful true Android registration (`userAgentPlatform=0`, `hasWebInfo=false`, `devicePlatformType=16`) and successful runtime login (`platform=android`). v32/v33 share the same pairing JS; v33 only changed `.removeunreact`.
- **Conclusion:** the pairing refusal is not explained by APK ABI support or Baileys companion identity. It is most likely device-local/session state: stale `auth_info` for the same number, an existing linked-companion slot conflict, WhatsApp link limit, low memory/process kill on 32-bit, date/time/TLS issues, or unsupported Android < API 24.
- **Next diagnostic:** reconnect the 32-bit device, capture `getprop ro.product.cpu.abi`, `ro.product.cpu.abilist`, Android version, RAM, and `files/data/logs/runtime.log` around the failed pairing attempt before clearing app data or re-pairing.

### 2026-11-28 — POST — Root cause: Windows sees ADB Interface but `adb devices` empty
- **Symptom:** Windows shows `Infinix SMART 9 HD`, `USB Composite Device`, and `ADB Interface`; `adb devices -l` remains empty after killing all adb.exe processes and restarting `C:\cypher-md-main\.android-sdk\platform-tools\adb.exe` v37.0.1.
- **USB identity:** current ADB instance `USB\VID_0E8D&PID_201D&MI_01\6&3495FED6&0&0001`; hardware IDs include `USB\VID_0E8D&PID_201D&REV_0223&MI_01`; driver service `WINUSB`, provider Microsoft, device desc `WinUsb Device`.
- **Key evidence:** current instance `Device Parameters` has no `DeviceInterfaceGUID`. A previous working instance `USB\VID_0E8D&PID_201D&MI_01\7&c051d7&0&0001` has `DeviceInterfaceGUID = {F72FE0D4-CBCB-407D-8814-9ED673D0DD6B}`. Current instance token `3495FED6` appears only under MI_00 MTP-related interface GUIDs, not the ADB GUID.
- **Why:** ADB on Windows enumerates devices through ADB interface GUID `{F72FE0D4-CBCB-407D-8814-9ED673D0DD6B}`. A WinUSB device can show as "ADB Interface" and still be invisible to adb if this interface GUID is missing.
- **Fix options:** reinstall/update the MediaTek/Google ADB driver for `VID_0E8D&PID_201D&MI_01`, or from elevated PowerShell add `DeviceInterfaceGUID = {F72FE0D4-CBCB-407D-8814-9ED673D0DD6B}` under the current instance's `Device Parameters`, then unplug/replug. Current shell is not admin, so no registry change was made.
- **Scope:** this is a host USB driver/enumeration fault, not the APK, Node 32-bit ABI, Baileys identity, or pairing-code logic.

### 2026-11-28 — POST — 32-bit pairing failure root cause from device logs
- **Device now attached and authorized:** `1323945536007749 device product:X6532C-OP model:Infinix_X6532C device:Infinix-X6532C`; `ro.product.cpu.abi=armeabi-v7a`, ABI list `armeabi-v7a,armeabi`, Android 14 / SDK 34, RAM 2,831,852 kB, clock matched host.
- **Installed app:** `versionCode=33`, `versionName=0.3.7-poc`; Node `v24.18.0`; app/server started normally.
- **Runtime log evidence:** four pairing attempts for `2348106017215`. Codes generated: `KSH9-RMPN`, `73AN-S5BH`, `ZM1W-144A`; all closed with `reason=428 err=Connection Terminated` / `Pairing closed before code was accepted`. No `pair.open`, no `registered=true`, no `pair.handoff`.
- **Network evidence:** one attempt closed early with `408 getaddrinfo ENOTFOUND web.whatsapp.com`; earlier startup had `[NET] web.whatsapp.com -> 57.144.31.32`. Network/DNS is unstable on that device.
- **Code evidence:** `src/pair.js:74-93` requests the pairing code after a fixed 3-second timer. Installed `@whiskeysockets/baileys@7.0.0-rc13` `Socket/socket.js:593-654` sends `link_code_companion_reg` immediately and sets `creds.me` before confirmation; `Socket/socket.js:694` handles `pair-device` separately, but there is no `pairingReady` gate in the installed package.
- **Upstream confirmation:** WhiskeySockets PR #2409 states this exact 428/401/400 class is caused by sending `link_code_companion_reg` before the server signals readiness via `pair-device`, and by setting `creds.me` before server confirmation. Patch queues pairing requests until `pair-device`, guards concurrency, and defers `creds.me`.
- **Conclusion:** pairing failed because the code request was sent too early/not readiness-gated, aggravated by unstable DNS/network. It is not an arm64/32-bit APK issue; the 64-bit Infinix simply hit a favorable timing/network path.
- **Recommended fix:** backport PR #2409 behavior to `node_modules/@whiskeysockets/baileys/lib/Socket/socket.js` (and `Utils/browser-utils.js` if needed), or minimally add a `pair-device` readiness gate/longer delay in `src/pair.js`; then rebuild v34 and test on the 32-bit device.

### 2026-11-28 — PRE — v34 pairing readiness gate + same-code 3-trial retry
- User approved applying the pairing timing fix and adding same-code retries.
- Planned: `src/pair.js` waits for `CB:iq,type:set,pair-device`, retries up to 3 total trials on readiness timeout/close/code-request failure, wipes auth between trials, and reuses first code via `requestPairingCode(phone, customCode)`.
- Then syntax check, build v34 payload/APK, install on connected 32-bit Infinix X6532C, and monitor a fresh pairing attempt.

### 2026-11-28 — POST — v34 built and installed on 32-bit Infinix X6532C
- `src/pair.js` patched; `node --check src/pair.js` passed.
- `poc/scripts/build-payload.sh` markers updated for `[TRACE] pair.ready` and `MAX_PAIR_TRIALS`; payload built with `4003` files / `42,469,223` bytes.
- Android version bumped to `versionCode=34`, `versionName=0.3.8-poc`; UI URL `?android=1&v=34`.
- Gradle `assembleDebug --no-daemon` succeeded; `adb install -r` succeeded on `1323945536007749` (`Infinix X6532C`, `armeabi-v7a`).
- App launched; `/status` returned `{"uptime":"5s","connections":[]}` then `{"uptime":"24s","connections":[]}`; runtime log shows fresh start at `06:55:11Z` and `[NET] web.whatsapp.com -> 57.144.31.32`.
- Awaiting user-initiated pairing attempt to verify `[TRACE] pair.ready`, `[PAIR] code: ... trial=1/3`, and same-code retry logs.

### 2026-11-28 — POST — v34 pairing accepted, runtime login failed
- Fresh v34 attempt with code `SEQ4-1YWL` genuinely reached WhatsApp acceptance: `06:56:19Z pair.creds registered=true`, then `06:56:37Z pair.handoff reason=428 registered=true`, `server.confirm`, `bot.start`.
- Runtime immediately failed: `BAILEYS-IDENTITY node=login kind=android userAgentPlatform=0 hasWebInfo=false devicePlatformType=n/a`, then `CONN closed reason=401 err=Connection Failure`; retries also 401.
- Auth summary at that moment showed `registered=True id=2348106017215@s.whatsapp.net lid= platform=`; no LID was saved. The earlier 64-bit successful runtime had saved `lid=97947316420818:6@lid platform=android`.
- Bot treated the 401 as stream-level while `registered=true` and kept retrying; at `06:59:28Z` a retry saw `registered=false` and purged the session. A later pairing save hit `ENOENT ... creds.json` / `[FATAL]`, so that attempt was not viable.
- Likely mismatch: `@whiskeysockets/baileys@7.0.0-rc13` pairing login sends `lidDbMigrated: false`, but installed `@lordmega/baileys` runtime login hardcodes `lidDbMigrated: true`. A fresh no-LID pairing can therefore be accepted but rejected on first runtime login.

### 2026-11-28 — PRE — v35 runtime lidDbMigrated fix
- Patch `node_modules/@lordmega/baileys/lib/Utils/validate-connection.js`: `lidDbMigrated: !!config.auth?.creds?.me?.lid`.
- Add patch marker to `poc/scripts/build-payload.sh` and document in `AGENTS.md`.
- Bump to `versionCode=35`, `versionName=0.3.9-poc`, UI URL `?android=1&v=35`; rebuild payload/APK, install, and re-test pairing on the 32-bit Infinix.

### 2026-11-28 — POST — v35 built and installed with runtime lidDbMigrated fix
- Patched `node_modules/@lordmega/baileys/lib/Utils/validate-connection.js`: login now sends `lidDbMigrated: !!config.auth?.creds?.me?.lid`.
- Added build marker for the patch and documented it in `AGENTS.md`.
- `node --check` passed; `build-payload.sh` succeeded with `4003` files / `42,469,248` bytes.
- Gradle `assembleDebug --no-daemon` succeeded; installed `versionCode=35`, `versionName=0.3.9-poc` on `1323945536007749`.
- App launched; `/status` returned `{"uptime":"20s","connections":[]}` then `{"uptime":"32s","connections":[]}`.
- Awaiting a fresh pairing attempt to confirm `pair.creds registered=true` is followed by `bot.open`/`connected` instead of `401 Connection Failure`.

### 2026-11-28 — PRE — restore v33-style pairing flow
- User chose to restore the earlier pairing connection after v34 readiness/retry and v35 `lidDbMigrated` fixes still failed.
- Reverting `src/pair.js` to fixed 3-second code request, `Browsers.android('14')`, 515 same-code restart, and 120-second timeout; removing readiness gate, 3-trial retry, and custom-code reuse.
- Reverting `@lordmega/baileys` login payload to `lidDbMigrated: true`.
- Build markers, `AGENTS.md`, and app version will be updated accordingly; build/install as v36 to avoid Android version downgrade.

### 2026-11-28 — POST — v36 built, install blocked by unauthorized ADB
- Restored `src/pair.js` to v33-style flow: fixed 3-second pairing-code request, `Browsers.android('14')`, 515 same-code restart, 120-second timeout, no readiness gate/retry/custom-code reuse.
- Reverted Lordmega login payload to `lidDbMigrated: true`; removed stale patch docs/markers and documented restored behavior in `AGENTS.md`.
- `node --check` passed for `src/pair.js` and Lordmega `validate-connection.js`; `build-payload.sh` succeeded with `4003` files / `42,466,886` bytes.
- Gradle `assembleDebug --no-daemon` succeeded; app bumped to `versionCode=36`, `versionName=0.3.10-poc`, UI URL `?android=1&v=36`.
- Install attempt blocked: `adb devices -l` showed `1323945536007749 unauthorized transport_id:5`; need user to accept "Allow USB debugging?" prompt, then install/launch.

### 2026-11-28 — POST — logo replacement and unreact robustness, source only
- User reported: `.vv` works; unreact/`.removeunreact` does not; old logo deleted/new logo added; startup logo appears in a white box; item 4 unspecified.
- Added generated logo assets from `file_000000002a80821097d193337afdc719.png`: transparent `public/logo.png`, `public/icon.png`, `public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png`, and all Android mipmap launcher/round icons.
- Replaced deleted `/icon.svg` references in `public/index.html`, `public/manifest.json`, `public/sw.js`, and `README.md`.
- Front page now displays `<img class="logo-img" src="/logo.png?v=36">` with transparent background; MainActivity root/status/WebView backgrounds set to black/orange to remove white startup box.
- `src/bot.js` now finds reply `contextInfo` across common message types and normalizes the confirm snapshot key by sender digits; `node --check src/bot.js`, `node --check public/sw.js`, and manifest JSON parse all passed.
- User explicitly said not to build yet; no payload/APK build was run.

### 2026-11-28 — POST — unreact detects reactions delivered with history
- User reported `.removeunreact` says no one reacted even when people reacted, and said it should see reactions already attached to messages even if the bot came online later.
- Added stored-reaction ingestion: `messaging-history.set` and `messages.upsert` now read `msg.reactions` / `message.reactions` and feed the same `reactionStore` used by `.removeunreact`.
- Centralized reaction updates in `rememberReaction()`; live `messages.reaction` events and stored/history reactions now share tracking/removal behavior.
- Added alias-based comparison (`identityAliases()` / `sharesAlias()`) so unresolved raw LID/JID reactors still count and protected sender/bot/owner identities are still excluded.
- Reply `contextInfo` lookup now works across text/media/button/template/list/poll/event messages, and confirm snapshots use normalized sender aliases.
- Updated `AGENTS.md`; `node --check src/bot.js` passed. No payload/APK build was run per user instruction.

### 2026-11-28 — POST — ??? now uses .vv reveal path
- User confirmed `???` is the existing bare command and asked it to work like `.vv` while still sending reveals only to owner DM.
- `src/bot.js` `???` now uses `getCommandContextInfo()`, checks `viewOnceCache`/`globalThis.__CYPHER_VV_CACHE`, uses `conn.rvo(rvoSource, ownerJid)`, and falls back to `downloadMediaMessage()` with `reuploadRequest: conn.updateMediaMessage`.
- Stub messages still trigger the quoted `?` prompt and `pendingReveals` re-send flow; re-send reveals now use the same owner-DM fallback path/captions.
- Updated `AGENTS.md`; `node --check src/bot.js` passed. No payload/APK build was run per user instruction.

### 2026-11-28 — POST — restore original logo colors
- User asked why generated logo/icon were black and white instead of original colors.
- Cause: initial converter set every non-black source pixel to white with alpha derived from brightness; it preserved shape only and discarded source hue.
- Rewrote `C:\Users\HP\AppData\Local\Temp\opencode\make-logo.ps1` to preserve source color by treating the source black background as premultiplied black: alpha = max(R,G,B), RGB unpremultiplied back to full intensity.
- Regenerated `public/logo.png`, PWA icons, apple icon, and Android mipmap launcher/round icons. Sampled generated logo: many colored pixels, top colors include `255,0,0`, `255,255,0`, `255,127,0`, `255,85,0`.
- No payload/APK build was run per user instruction.

### 2026-11-28 — PRE — build v37
- User approved build after source-only work on logo colors, startup background, `.removeunreact` history/alias fixes, private `self` mode, and `???` reveal path.
- Bumping versionCode 36→37, versionName 0.3.10-poc→0.3.11-poc, WebView URL v36→v37, logo cache query v36→v37, service worker cache v2→v3.
- Next: build payload with patch markers, build Android debug APK, verify APK metadata, journal result.

### 2026-11-28 — POST — v37 APK built, payload build aborted
- Version bumped to `versionCode=37`, `versionName=0.3.11-poc`, WebView URL `v=37`, logo query `v=37`, service worker cache `cypher-md-v3`.
- Added payload patch markers for stored reaction ingestion, `self` mode, and VV cache path.
- Gradle `assembleDebug --no-daemon` succeeded.
- `aapt dump badging` confirmed APK `versionCode='37' versionName='0.3.11-poc'`, label `CYPHER-MD POC`.
- Payload script was started twice but both runs were aborted for taking too long. Rewrote `poc/scripts/build-payload.sh` to create the zip directly from source with bsdtar exclusions, avoiding the full staging copy; fixed WSL/Windows path conversion and restored `node_modules` in the direct archive.
- Fast payload build succeeded: `poc/out/bot-payload.zip`, `11,812,314` compressed bytes, `4696` entries; verified it contains `src/bot.js`, `src/pair.js`, `android-entry.js`, `package.json`, `public/logo.png`, and both Baileys patched files.

### 2026-11-28 — PRE — v38 borderless full-logo splash
- User wants the launch splash to show only the app logo, large, with no large white border/mask.
- Added `drawable-nodpi/splash_logo.png` from `public/logo.png`, `values/styles.xml` with black splash background, `windowSplashScreenAnimatedIcon=@drawable/splash_logo`, and transparent `windowSplashScreenIconBackgroundColor`.
- Manifest now uses `@style/AppTheme`; MainActivity now shows a full-screen `ImageView` splash logo until runtime is ready, then switches to the WebView.
- Bumped to `versionCode=38`, `versionName=0.3.12-poc`, WebView URL `v=38`, logo query `v=38`.
- Next: rebuild payload, copy into APK assets, rebuild APK, stream-install, verify splash/runtime.

### 2026-11-28 — POST — v38 borderless full-logo splash installed
- Rebuilt payload with `v=38` assets: `poc/out/bot-payload.zip` = `11,812,313` bytes, copied to `poc/android/app/src/main/assets/bot-payload.zip`.
- Gradle `assembleDebug --no-daemon` succeeded; streamed install succeeded on `147334056P010689`.
- Device confirms `versionCode=38`, `versionName=0.3.12-poc`.
- App launched; runtime healthy: `/status` showed connected `2348126159499`, creds `registered=True id=2348126159499:8@s.whatsapp.net lid=97947316420818:8@lid platform=android`.
- Splash now uses `values/styles.xml` with black background + transparent icon background, `windowSplashScreenAnimatedIcon=@drawable/splash_logo`, and an in-app full-screen `ImageView` logo until WebView is ready.

### 2026-11-28 — PRE — v39 rotation stability
- User wants auto-rotate/physical rotation not to disturb what is on screen; app should remain stable while rotating.
- Added `android:screenOrientation="portrait"` and `android:configChanges="orientation|screenSize|screenLayout|keyboardHidden|density|uiMode"` to `MainActivity` to prevent rotation-triggered recreation/reload.
- Bumped to `versionCode=39`, `versionName=0.3.13-poc`, WebView URL `v=39`, logo query `v=39`.
- Next: rebuild payload, copy into APK assets, rebuild APK, stream-install, then force rotation states and verify PID/status stay stable.

### 2026-11-28 — POST — v39 rotation stability verified
- Rebuilt payload with `v=39` assets: `poc/out/bot-payload.zip` = `11,812,314` bytes, copied into APK assets.
- Gradle `assembleDebug --no-daemon` succeeded; streamed install succeeded on `147334056P010689`; device confirms `versionCode=39`, `versionName=0.3.13-poc`.
- Forced system rotation through `0,1,2,3,0` with auto-rotate initially on; app PID stayed `16354`, runtime uptime increased continuously, and connection `2348126159499` stayed connected.
- Original device settings restored: `accelerometer_rotation=1`, `user_rotation=0`.
- Rotation no longer recreates/reloads the app screen.

### 2026-11-28 — PRE — App name cleanup
- User wants the app name to be exactly `CYPHER MD`, not `CYPHER-MD POC`.
- Changed `app_name` and `notification_title` in `poc/android/app/src/main/res/values/strings.xml` to `CYPHER MD`.
- Keeping version at v39 because only display strings changed; no payload rebuild needed.
- Next: rebuild APK, stream-install, verify label with aapt.

---

### 2026-11-28 — PRE — Research phones with no 32-bit app support
- User asked which phones no longer support 32-bit apps, to guide APK ABI strategy.
- Research is read-only; no app code/build changes.
- Sources expected: official Android Developers 64-bit requirement docs and Android Developers Blog.
- Result needed: concrete device examples, what "64-bit-only" means, and what it implies for CYPHER MD APK packaging.

### 2026-11-28 — POST — 64-bit-only phone research complete
- Official Android Developers Blog (2022-10-28, "Pixel 7, the first 64-bit-only Android phone") says Pixel 7 and Pixel 7 Pro were the first Android phones to support only 64-bit apps; OS support for 32-bit code was dropped. Google expected this configuration to become commonplace.
- Official docs note Pixel 7/7 Pro launched with Android 13 system images that still include a 32-bit file system and 32-bit system libraries for compatibility edge cases, but app ABI support is 64-bit-only.
- Official docs list strict 64-bit-only developer images for Pixel 4a (5G), Pixel 5, Pixel 6, and Pixel 6 Pro on Android 13/14; these are developer/test images, not normal retail stock.
- Android Emulator system images starting at Android 12 (API 31) are 64-bit only.
- Implication: a 32-bit-only APK will not work on true 64-bit-only devices, and Play requires 64-bit support for native code. For sideloaded phone distribution, safest packaging is both `armeabi-v7a` and `arm64-v8a`, preferably as two APKs if size matters; `x86_64` is not needed for normal phones.
- Next: user must choose one universal `arm64-v8a + armeabi-v7a` APK or two split APKs; then rebuild with app label `CYPHER MD` when user says they are done giving instructions.

---

### 2026-11-28 — PRE — Remove bot-owned premium system from architecture
- User reminded: do not forget to remove CYPHER MD bot's own local premium system.
- Need identify existing premium/license/access checks in current source and mark them for removal from the app/bot runtime.
- Target: Vercel/Firebase/Paystack becomes the only source of truth for plans, premium access, expiry, promo, and payment status; APK/bot only consumes server decisions.
- Result needed: locations in code and architecture rule recorded for later implementation.

### 2026-11-28 — POST — Existing bot-owned premium system located
- Main local premium system is in `src/bot.js`:
  - State fields: `premiumTrialUses`, `premiumTrialUsed`, `premiumKey`, `premiumExpiresAt` at lines 235-238.
  - Load/save persistence at lines 453-456 and 478-481.
  - `.premium key/status` command at lines 1874-1914.
  - `.genkey` owner key generator with hardcoded password at lines 1915-1931.
  - `assertPremiumAccess()` trial/key enforcement at lines 1940-1955.
  - Command gating via `premium: true` on many commands plus dispatch at lines 1967-1969.
  - `???` owner-send premium gate at line 2265.
- Local license storage also exists in `src/storage.js` (`loadLicenses`, `saveLicenses`, `redeemLicense`, `licenses.json`) and backend license tables/logic in `src/db.js` and `src/redis.js`.
- Architecture rule: remove these local/self-owned premium/license paths from APK/bot. Vercel/Firebase/Paystack is the only source of truth for plans, premium access, expiry, promo, and payment status. APK/bot may only consume a server-issued entitlement decision/cached signed entitlement.
- No code removal performed yet; app remains on v39.

### 2026-11-28 — PRE — Define handling for users downloading both ABI APKs
- User asked how to handle users who download both 32-bit and 64-bit APKs to "play smart".
- Need record architecture rule that prevents dual install, dual accounts, or access duplication through ABI variants.
- Result needed: clear APK identity/signing/version rule plus server-side entitlement/device-binding rule.

### 2026-11-28 — POST — Both-APK abuse handling rule recorded
- Both ABI APKs must use the same `applicationId`, same signing key/certificate, and same release `versionCode`; only native ABI differs.
- Android will not keep both installed: installing the other APK replaces the first. App data/session continuity is preserved because package identity and signing identity match.
- Never publish ABI variants with different package names; that would create two independent apps and allow duplicate local state/device confusion.
- ABI variant grants no access. Entitlement comes only from Vercel/Firebase/Paystack and is bound to Firebase UID + hashed Android ID + active-device rules.
- Block same Android ID + different account; new device still needs recovery/admin approval and logs out old device.
- Optional hardening: app self-checks signing certificate and sends ABI/app version for server logs; access is never trusted from APK variant alone.
- Downloading both files is treated as a normal ABI switch, not abuse; duplication is prevented by Android package identity and server-side state.

### 2026-11-28 — PRE — Store deferred online architecture plan
- User wants to work on `.play` before implementing the Vercel/Firebase/Paystack split-APK/account architecture.
- Need persist all agreed architecture decisions in a project file so implementation can resume later without losing context.
- Expected result: a dedicated architecture plan file under `poc/`, plus journal POST entry. No runtime code changes yet.

### 2026-11-28 — POST — Deferred architecture stored; focus switching to `.play`
- Created `poc/ONLINE_ARCHITECTURE.md` with the full agreed online architecture, split-APK/ABI fallback rules, account/device binding, plan/payment rules, premium removal list, profile/admin/update flows, APK size notes, and implementation order.
- Added pointer section to `AGENTS.md` so future sessions see that this architecture is deferred and `.play` work comes first.
- No online backend/auth/payment code implemented; app remains v39/local-only.
- Next: work on `.play` command only. Current `src/bot.js:1776-1859` still gates `.play` behind `YT_DLP_ENABLED` and sends “temporarily unavailable” when disabled; need user goal/fix target before changing.

### 2026-11-28 — PRE — Research `.play` alternatives from two repos
- User says current `.play` does not work without YouTube cookies and cookies are no longer usable.
- User was asked to look into `ozodbek-bosimov/Music_Downloade_bot` and `EternityBots/Nezuko` to build a combined replacement.
- Need research both repos: stack, download method, cookie/API requirements, dependencies, licensing, and reusable ideas for CYPHER MD Android runtime.
- Expected result: recommendation/plan, no code changes yet.

### 2026-11-28 — POST — `.play` alternative repo research complete
- First repo name was corrected: `ozodbek-bosimov/Music_Downloader_bot`; the user-typed `Music_Downloade_bot` returns 404.
- `Music_Downloader_bot` is Python/aiogram/PostgreSQL, not directly portable to CYPHER MD Android:
  - Uses yt-dlp with a bgutil-ytdlp-pot-provider Docker sidecar on `127.0.0.1:4416` for cookieless YouTube.
  - Uses `ytmusicapi` for accurate song search, SoundCloud fallback, PostgreSQL queue/cache, file_id cache, faststart remux with FFmpeg, size/duration checks, and clean typed errors.
  - Requires Python 3.12+, PostgreSQL, Deno, Docker, FFmpeg; unsuitable for direct APK payload use.
- `EternityBots/Nezuko` is TypeScript/Bun/Node/Baileys rc14 and closer to CYPHER MD:
  - Uses `youtubei.js@18.2.0` for search and audio/video downloads.
  - Uses `bgutils-js` + BotGuard to auto-generate PO tokens without `YT_COOKIE`; supports `MWEB`, `WEB_EMBEDDED`, `IOS`, `ANDROID_VR`, optional `TV`.
  - Has optional yt-dlp fallback, YouTube Music song search, Spotify oEmbed/API metadata, progress handling, size/duration limits, and m4a audio for WhatsApp.
  - Its PO-token helper imports `jsdom` and `@napi-rs/canvas`, which are heavy/native and likely problematic inside Android nodejs-mobile; will need replacement/testing.
- Recommended combination for CYPHER MD `.play`:
  - Port Nezuko's JS download strategy into a new `src/youtube.js`.
  - Reuse Music_Downloader's product strategy: YouTube Music metadata, SoundCloud fallback idea, cache, max size/duration checks, and specific error messages.
  - Do not copy Python/Telegram/PostgreSQL/Docker/ffmpeg service layers.
  - First implementation decision: attempt on-device PO-token generation with browser-like shims, or later move a small token/download helper to Vercel if Android cannot support it.
- No CYPHER MD code changed yet.

### 2026-11-28 — PRE — Implement cookieless `.play` helper and WebView PO-token bridge
- Goal: replace the disabled yt-dlp/cookie `.play` path with a cookieless path that can run on the Android phone.
- Added `youtubei.js@18.2.0` and `bgutils-js@4.0.3` to `package.json` and `package-lock.json` with `--ignore-scripts`.
- Created `src/youtube.js`:
  - CommonJS wrapper around dynamic ESM imports.
  - YouTube Music/video search (`searchSong()`), URL parsing, audio download (`downloadAudio()`), size/duration limits, client fallback list, and stream buffering.
  - Manual `YOUTUBE_PO_TOKEN`, experimental Node-side `YOUTUBE_AUTO_PO_TOKEN`, and Android WebView `YOUTUBE_WEBVIEW_PO_TOKEN` paths.
  - WebView bridge state for session tokens and per-video content-bound tokens.
- Rewired `src/bot.js` `.play`:
  - Removed the hard `YT_DLP_ENABLED` "temporarily unavailable" gate.
  - Uses `src/youtube.js` search/download first.
  - Keeps `yt-search` and yt-dlp as fallbacks only.
  - Updated menu text to show `.play` as available.
- Added local server endpoints in `src/server.js`:
  - `GET /api/youtube/po-challenge`
  - `POST /api/youtube/po-integrity`
  - `GET /api/youtube/po-request`
  - `POST /api/youtube/po-token`
- Created `poc/youtube-po.browser.js` and bundled it to `public/youtube-po.bundle.js` with esbuild.
  - WebView mints session tokens on `?android=1` load and polls for per-video bindings.
  - Bundle is 5.9 KB.
- `public/index.html` now loads `/youtube-po.bundle.js`.
- `poc/android-entry.js` now sets `CYPHER_ANDROID=1` and `YOUTUBE_WEBVIEW_PO_TOKEN=1`.
- `poc/scripts/build-payload.sh` now verifies the new `.play` markers and the browser bundle before packaging.

### 2026-11-28 — POST — Cookieless `.play` implementation staged, device test pending
- Syntax checks passed for:
  - `src/bot.js`
  - `src/youtube.js`
  - `src/server.js`
  - `poc/android-entry.js`
  - `poc/youtube-po.browser.js`
  - `public/youtube-po.bundle.js`
- Live host tests:
  - `searchSong('bohemian rhapsody queen')` succeeded cookieless and returned `BSTsnWoslP4`, Queen, 355 seconds.
  - `downloadAudio()` without PO token failed: `IOS: HTTP 403`, `MWEB: No valid URL to decipher`, `ANDROID_VR: HTTP 403`, `WEB_EMBEDDED: This video is unavailable`.
  - Node-side `YOUTUBE_AUTO_PO_TOKEN=1` failed with `No integrity token in the response`; minimal shim is not enough.
  - Individual client checks also failed for `ANDROID`, `ANDROID_VR`, `YTMUSIC_ANDROID`, `TV_EMBEDDED`, `WEB_CREATOR`, `IOS`.
  - `getPoChallenge()` succeeded: visitor data present, BotGuard challenge present, interpreter script 63,451 bytes.
- No APK build/install performed; user still said not to build until done.
- Next: rebuild payload/APK when authorized, then test `.play` on the Android device. If WebView PO token is rejected, move the small token minting helper to a server endpoint or revisit an alternative source.

---

### 2026-11-28 13:19 — PRE — Add exact GenerateIT diagnostics and v43 diagnostic build
- Phase/task: YouTube PO token debugging on Android v42.
- What: Replace generic `No integrity token in the response` with per-attempt endpoint/URL/status/response-shape/exception logging in `src/youtube.js`; persist the exact-diagnostics rule in `AGENTS.md` and `opencode.md`; bump to v43 and rebuild for device logs.
- Result/expectation: Runtime log and WebView console show exactly what `jnn-pa` and YouTube `GenerateIT` endpoints returned, including status, types/lengths, and fallback presence, without logging token values.
- Files touched: `src/youtube.js`, `AGENTS.md`, `opencode.md`, `poc/android/app/build.gradle.kts`, `MainActivity.kt`, `public/index.html`, `public/sw.js`.
- Blockers/notes: v41 showed `No integrity token in the response`; v42 endpoint fallback did not fix it, and previous logging hid per-endpoint detail.
- Next: Build/install v43, pull logs, and fix based on exact failures.

---

### 2026-11-28 13:25 — PRE — Move attestation into WebView and mirror exact diagnostics
- Phase/task: Fix `GenerateIT` fallback-token response from v43 logs.
- What: Replace Node-proxied challenge/`GenerateIT` with browser-side `getChallenge()` + `GenerateIT` so WAA sees Chromium TLS/HTTP fingerprints; keep Node only for visitor data and final token intake. Add `/api/youtube/po-diagnostic` so browser console errors are mirrored to the server runtime log.
- Result/expectation: WebView obtains a real integrity token instead of fallback token; exact challenge/snapshot/GenerateIT diagnostics appear in both browser console and runtime log; final session/binding tokens reach Node.
- Files touched: `src/youtube.js`, `src/server.js`, `poc/youtube-po.browser.js`, `public/youtube-po.bundle.js`, version/cache markers.
- Blockers/notes: v43 exact logs showed both endpoints HTTP 200 with `fallback=true` and `tokenType=object`, `ttlType=number`, `mintType=object`.
- Next: Build bundle, payload, APK v44; install; verify token mint and exact logs.

---

### 2026-11-28 13:33 — PRE — Add exact per-client download diagnostics for v45
- Phase/task: Verify why `.play` still fails after WebView PO token minting works.
- What: Log PO source/token length/session application plus each client's token source, playability status, format count, direct-URL flag, and exact rejection reason in `withStreamingInfo()`; bump to v45 and rebuild.
- Result/expectation: Runtime log shows whether WebView binding tokens are used and why MWEB/WEB_EMBEDDED/IOS/ANDROID_VR fail, with no raw token values.
- Files touched: `src/youtube.js`, version/cache markers.
- Blockers/notes: v44 logs showed `session token minted`, `binding token minted`, and Node received both, but `.play` still failed with all clients.
- Next: Build/install v45, trigger/read `.play` logs, and fix based on exact per-client failures.

---

### 2026-11-28 13:40 — PRE — Add format-level diagnostics and URL fallback for v46
- Phase/task: Fix MWEB `No valid URL to decipher` after v45 proved playable formats exist.
- What: Log exact selected format shape/URL/cipher counts and 403 response metadata; if chosen MP4 audio format has no URL/cipher, retry download with another playable MP4 audio itag. Bump to v46 and rebuild.
- Result/expectation: Runtime log shows which format is broken and whether another playable itag can be downloaded; no raw signed URLs or tokens logged.
- Files touched: `src/youtube.js`, version/cache markers.
- Blockers/notes: v45 exact logs showed `MWEB status=OK formats=26 direct=true` then `No valid URL to decipher`; IOS/ANDROID_VR `status=OK formats=20/23 direct=true` then HTTP 403.
- Next: Build/install v46, trigger/read `.play` logs, and fix based on exact format/response details.

---

### 2026-11-28 13:46 — PRE — Apply binding PO token to stream URLs for v47
- Phase/task: Fix media-fetch HTTP 403 after player requests succeed.
- What: Apply per-video binding token to `yt.session.player.po_token` before `info.download()`, log stream `pot` length and URL parameter shape without values. Bump to v47 and rebuild.
- Result/expectation: `googlevideo.com` requests carry the binding `pot`; IOS/ANDROID_VR direct formats and MWEB fallback can download.
- Files touched: `src/youtube.js`, version/cache markers.
- Blockers/notes: v46 exact logs showed `player request OK` but all fetches got `403 Forbidden host=rr1---sn-huoob-5ccs.googlevideo.com`; youtubei.js `Player.decipher()` adds `pot` from `player.po_token`, which was still the session token.
- Next: Build/install v47, trigger/read `.play` logs, and fix based on exact 403/URL diagnostics.

---

### 2026-11-28 13:50 — PRE — Add 403 body diagnostics and WEB client for v48
- Phase/task: Identify exact media-fetch rejection and test token-client match.
- What: Log sanitized 403 response body/header names, and try `WEB` first because the WebView PO token is WEB-class. Bump to v48 and rebuild.
- Result/expectation: Exact 403 reason is visible; WEB client may accept the WebView-minted binding token.
- Files touched: `src/youtube.js`, version/cache markers.
- Blockers/notes: v47 exact logs showed `streamPotLength=116` but every stream still got `403 Forbidden host=rr1---sn-huoob-5ccs.googlevideo.com`.
- Next: Build/install v48, trigger/read `.play` logs, and fix based on exact body/reason.

---

### 2026-11-28 13:55 — PRE — Probe pot modes and YTMUSIC client for v49
- Phase/task: Determine whether 403 is token mismatch or range gating, and whether a video-bound YTMUSIC client works.
- What: Add direct-format probes for no `pot`, session `pot`, and binding `pot` at small and >1MiB ranges; add `YTMUSIC` client first in token-backed client list. Bump to v49 and rebuild.
- Result/expectation: Exact statuses show which token/range combination is accepted and whether YTMUSIC provides usable formats.
- Files touched: `src/youtube.js`, version/cache markers.
- Blockers/notes: v48 exact logs showed empty 403 body and normal headers for all clients; WEB returned only SABR/no direct formats.
- Next: Build/install v49, trigger/read `.play` logs, and fix based on probe results.

---

### 2026-11-28 13:38 — POST — v45 per-client diagnostics
- Result: Built/installed v45; exact logs showed `po source=webview tokenLength=700 sessionApplied=true`, then binding token length 116 for every client.
- Exact failures: `MWEB status=OK formats=26 direct=true` then `No valid URL to decipher`; `IOS status=OK formats=20 direct=true` then HTTP 403; `ANDROID_VR status=OK formats=23 direct=true` then HTTP 403; `WEB_EMBEDDED: This video is unavailable`.
- Blocker: Diagnostics only; no fix.

---

### 2026-11-28 13:43 — POST — v46 format diagnostics/itag fallback
- Result: Built/installed v46; exact format logs showed MWEB selected itag 140 with `hasUrl=false hasSignatureCipher=false hasCipher=false`, `urlFormats=0 cipherFormats=1`.
- Exact fallback: MWEB retried itag 18 (`hasSignatureCipher=true signatureLength=1469`) and got `HTTP 403 ... host=rr1---sn-huoob-5ccs.googlevideo.com`; IOS/ANDROID_VR selected itag 140 with direct URLs and also got 403.
- Blocker: No fix; proved issue was media fetch, not playability.

---

### 2026-11-28 13:48 — POST — v47 binding token applied to stream URLs
- Result: Built/installed v47; `streamPotLength=116` confirmed binding token was applied before download.
- Exact failures: All clients still returned `HTTP 403 ... host=rr1---sn-huoob-5ccs.googlevideo.com`; MWEB selected itag 140 with no URL/cipher and fell back to itag 18.
- Blocker: Binding `pot` alone did not lift the 403.

---

### 2026-11-28 13:52 — POST — v48 403 body and WEB client
- Result: Built/installed v48; exact 403 diagnostics showed `responseHeaders=access-control-allow-credentials,...,x-content-type-options responseBody=empty`.
- Exact failures: `WEB status=OK formats=22 direct=false` → `WEB: no downloadable formats`; MWEB/IOS/ANDROID_VR still 403 with empty body.
- Blocker: WEB client is SABR-only here; no fix.

---

### 2026-11-28 14:05 — POST — v49 YTMUSIC success
- Result: Built/installed v49 after an ADB reconnect; re-pairing occurred (`4SLC-BVN8`) before the successful test.
- Exact success: `getInfo client=YTMUSIC status=OK formats=17 direct=true`, `selected itag=140 ... hasSignatureCipher=true signatureLength=1481`, `urlFormats=0 cipherFormats=17`, then `[CMD] "play" succeeded` and `finished in 7508ms`.
- Notes: No raw tokens or signed URLs logged. Diagnostic probes were skipped for YTMUSIC because it has no direct `format.url`; existing direct-client probes remain for future failures.
- Blocker: None for this `.play` test.

---

### 2026-11-28 14:07 — PRE — Add audio buffer diagnostics for v50
- Phase/task: Diagnose WhatsApp "something wrong with file" after `.play` reports success.
- What: Log exact buffer byte count, head hex/ascii, `ftyp`/`moov`/`mdat` offsets, chosen itag, and send mimetype. Bump to v50 and rebuild.
- Result/expectation: Determine whether the YTMUSIC audio payload is a valid MP4 or whether WhatsApp needs a different codec/container/path.
- Files touched: `src/youtube.js`, `src/bot.js`, version/cache markers.
- Blockers/notes: v49 logs show `[CMD] "play" succeeded`, so `sendMessage()` did not throw; rejection appears client-side.
- Next: Build/install v50, ask user to retry `.play`, and pull exact buffer/send logs.

---

### 2026-11-28 14:14 — PRE — Pass MP4 duration to WhatsApp for v51
- Phase/task: Fix WhatsApp "something wrong with file" despite valid MP4 audio.
- What: Parse `mvhd` timescale/duration directly from MP4 and pass `seconds` to Baileys `sendMessage()` so it skips unavailable ffprobe duration computation. Bump to v51 and rebuild.
- Result/expectation: WhatsApp receives audio metadata and can play the file.
- Files touched: `src/bot.js`, version/cache markers.
- Blockers/notes: v50 exact buffer logs showed valid MP4 (`ftypOffset=4`, `moovOffset=28`, `mdatOffset=2875`, 3499652 bytes) and `play succeeded`; failure is missing/invalid metadata, not download.
- Next: Build/install v51, ask user to retry `.play`, and verify playback.

---

### 2026-11-28 14:19 — POST — v51 duration metadata sent
- Result: Built/installed v51; exact logs show valid MP4 and parsed duration: `bytes=3499652`, `ftypOffset=4`, `moovOffset=28`, `mdatOffset=2875`, `[PLAY] send ... mimetype=audio/mp4 seconds=216`, then `[CMD] "play" succeeded`.
- Blocker: Awaiting user confirmation that WhatsApp can now actually play the received audio.

---

### 2026-11-28 14:22 — PRE — Prefer Opus audio for v52
- Phase/task: Fix WhatsApp playback rejection of valid AAC/MP4 audio.
- What: Log all usable audio formats; prefer itag 251 Opus sent as `audio/ogg; codecs=opus`, keep itag 140 MP4 fallback, and pass video duration as `seconds`. Bump to v52 and rebuild.
- Result/expectation: WhatsApp accepts the audio message using its native Opus path; if not, exact fallback logs show itag 251 outcome.
- Files touched: `src/youtube.js`, `src/bot.js`, version/cache markers.
- Blockers/notes: v51 sent valid MP4 with `seconds=216`, but user still cannot play.
- Next: Build/install v52, ask user to retry `.play`, and verify playback.

---

### 2026-11-28 14:25 — POST — v52 Opus format selected
- Result: Built/installed v52; exact logs show usable audio formats 18/140/249/250/251 and candidates `[251 audio/ogg; codecs=opus, 140 audio/mp4]`.
- Exact send: itag 251 downloaded (`bytes=3681874`, WebM/Opus head `1a45dfa3...webm`) and sent as `mimetype=audio/ogg; codecs=opus seconds=216`; `[CMD] "play" succeeded`.
- Blocker: Awaiting user confirmation that WhatsApp can play the Opus-sent audio.

---

### 2026-11-28 14:28 — PRE — Remux WebM Opus to Ogg for v53
- Phase/task: Fix playback rejection caused by sending WebM bytes with `audio/ogg` mimetype.
- What: Add pure-JS EBML/WebM Opus packet extraction and Ogg/Opus page muxing; normalize MP4 `ftyp` brand to `M4A ` as a fallback; log exact conversion and brand changes. Bump to v53 and rebuild.
- Result/expectation: WhatsApp receives a real Ogg/Opus file matching its declared mimetype, or a normalized M4A fallback.
- Files touched: `src/youtube.js`, version/cache markers.
- Blockers/notes: v52 downloaded itag 251 WebM/Opus (`headHex=1a45dfa3...webm`) and mislabeled it as Ogg; research confirms `audio/webm` is unsupported by WhatsApp.
- Next: Build/install v53, ask user to retry `.play`, and verify playback.

---

### 2026-11-28 14:42 — POST — v53 real Ogg still unplayable
- Result: Exact logs show `webm-to-ogg packets=10804 laced=0 channels=2 preSkip=312`, OggS/OpusHead bytes `4f676753...4f707573`, and send `mimetype=audio/ogg; codecs=opus seconds=216`; `[CMD] "play" succeeded`.
- Blocker: User still reports the audio file is unplayable. Likely causes: Ogg/Opus must be mono, or Android WhatsApp requires normalized M4A/AAC path.
- Next: Try normalized M4A first with exact brand-change logs before adding native re-encoding.

---

### 2026-11-28 14:43 — PRE — Try normalized M4A first for v54
- Phase/task: Test WhatsApp-compatible MP4 brand before adding Opus re-encoding.
- What: Reorder audio candidates so normalized itag 140 `audio/mp4` (`ftyp` major brand rewritten from `dash` to `M4A `) is tried before Ogg/Opus. Keep exact transform/send logs. Bump to v54 and rebuild.
- Result/expectation: WhatsApp accepts the M4A-branded AAC file; if not, exact logs still confirm M4A was attempted first.
- Files touched: `src/youtube.js`, version/cache markers.
- Blockers/notes: v53 Ogg was valid but stereo; user still says unplayable.
- Next: Build/install v54, ask user to retry `.play`, and verify playback.

---

### 2026-11-28 14:51 — POST — v54 normalized M4A sent
- Result: Exact logs show candidates `[140 audio/mp4, 251 audio/ogg]`, M4A brand changed `dash->M4A`, head `00000018667479704d3441...`, and send `mimetype=audio/mp4 seconds=216`; `[CMD] "play" succeeded`.
- Blocker: Awaiting user confirmation that WhatsApp can play the normalized M4A file.

---

### 2026-11-28 14:52 — POST — v54 M4A also unplayable
- Result: User reports the same failure after normalized M4A was sent.
- Blocker: Audio format alone is not the root cause; need isolate media-send pipeline vs audio codec/size.
- Next: Ask user to test `.testimg` in the same chat and to report whether the audio bubble shows a download icon, then branch on LID/media transport vs size/auto-download.

---

### 2026-11-28 14:55 — PRE — Encode mono MP3 for v55
- Phase/task: Fix WhatsApp audio playback after confirming image display and audio download work.
- What: Decode WebM/Opus frames with `opus-decoder`, downmix stereo to mono PCM, encode MP3 with `lamejs`, and send `audio/mpeg` first. Keep M4A and real Ogg as fallbacks with exact logs. Bump to v55 and rebuild.
- Result/expectation: WhatsApp plays a supported mono MP3 file; exact logs confirm frame/sample/byte counts.
- Files touched: `src/youtube.js`, `package.json`, `package-lock.json`, version/cache markers.
- Blockers/notes: User confirmed `.testimg` displays, audio bubble shows play button, download works, but play fails for M4A and Ogg.
- Next: Install dependencies, syntax check, build/install v55, ask user to retry `.play`.

---

### 2026-11-28 14:07 — PRE — Research WhatsApp audio presentation
- Phase/task: Stop format guessing; determine exactly how WhatsApp clients present/validate audio messages.
- What: Research WhatsApp client/Baileys audio send semantics, mime/container/codec requirements, `ptt`, `seconds`, download icon vs play icon, and known "audio file isn't available" failures. Compare with local Baileys send code.
- Result/expectation: Evidence-backed next action or blocker.
- Files touched: none yet.
- Blockers/notes: v55 mono MP3 path failed due `MPEGMode is not defined` and fell back to unplayable M4A; user requested research before more changes.
- Next: Report findings and only then decide the next implementation.

---

### 2026-11-28 14:09 — POST — WhatsApp audio presentation research
- Result: Exact error matches WhiskeySockets issues #1797/#1833; Android clients reject improperly formatted audio even when Web/iOS accept it. Fixes reported: `ptt:true` with OGG/Opus mono, or non-PTT MP3 with `audio/mpeg`.
- Presentation: Voice notes (`ptt:true`) require OGG/Opus; play icon only for <=512KB, otherwise download icon. Basic audio (`ptt:false`) supports AAC/AMR/MP3/M4A/OGG-Opus-mono; play icon appears when auto-download conditions are met. Play icon does not prove decode compatibility.
- Local Baileys confirms: `messages-send.js:1001` sets stanza mediatype `ptt` or `audio`; `messages.js:158/160` computes duration only when `seconds` is absent and waveform only when `ptt:true`.
- v55 clarification: mono MP3 candidate never sent; exact failure was `MPEGMode is not defined`, then fallback M4A was sent. Need fix lamejs before testing MP3.
- Next: Replace `lamejs` with fixed fork `@breezystack/lamejs` (or patch missing requires), then send true mono MP3 `audio/mpeg` with `ptt:false`; optionally add mono OGG/Opus `ptt:true` as second path.

---

### 2026-11-28 14:35 — PRE — Add ptt/both audio test modes
- Context: User wants `.play <song> <ptt type>` so basic audio (`ptt:false`) and voice note (`ptt:true`) can be compared in one run.
- Plan: Replace broken `lamejs` with `@breezystack/lamejs`, add `libopus-wasm` mono Opus encoder, add `mp3|ogg|mp4` format selection to `youtube.downloadAudio()`, parse trailing mode token in `.play`, and default to `both`.

### 2026-11-28 14:52 — POST — ptt/both audio test modes implemented in source
- Result: `.play <song> [ptt|audio|both]` implemented; omitted type defaults to `both`, sending two labeled audios: mono MP3 `ptt:false`, then mono OGG/Opus `ptt:true`.
- Aliases accepted: `ptt|voice|true|1`, `audio|mp3|false|0`, `both|test|compare`.
- `src/youtube.js`: added real mono MP3 encode via `@breezystack/lamejs`, real mono Opus encode via `libopus-wasm`, reusable Ogg page builder, 64-point waveform generation, and mode-specific download candidates.
- `src/bot.js`: added per-variant exact logs `[PLAY-TEST]`, waveform passing for `ptt:true`, partial-failure reporting, and updated usage/menu.
- Dependencies: removed broken `lamejs`; installed `@breezystack/lamejs@1.2.7` and `libopus-wasm@0.4.1`.
- Validation: `node --check src/youtube.js` and `node --check src/bot.js` passed; module import/export loaded successfully.
- Version markers bumped to v56: `versionCode=56`, `versionName=0.3.30-poc`, WebView URL `v=56`, logo `v=56`, cache `cypher-md-v20`.
- Not yet done: payload rebuild, Gradle assemble, install, and on-device listen test.

---

### 2026-11-28 14:56 — PRE — Build/install v56 ptt test build
- Context: User explicitly asked `hbuild and install`.
- Plan: rebuild payload with `@breezystack/lamejs` and `libopus-wasm`, assemble debug APK, install on connected phone, launch via monkey, verify v56 identity/version and capture exact startup errors.

---

### 2026-11-28 14:59 — PRE — Correct v56 payload copy and rebuild
- Exact finding: runtime log showed old v55 behavior (`MPEGMode is not defined`, labels `mp3|mp4|opus`, no `[PLAY-TEST]`, no `download requested mode`).
- Cause: `poc/out/bot-payload.zip` was rebuilt to `14984158` bytes, but `poc/android/app/src/main/assets/bot-payload.zip` was still `17774463` bytes from v55; Gradle asset merge was UP-TO-DATE.
- Plan: copy new v56 payload into Android assets, reassemble APK, reinstall, relaunch, verify exact v56 logs before further testing.

---

### 2026-11-28 15:02 — PRE — Force payload extraction with v57
- Exact cause: `preparePayload()` skips extraction when `installed == BuildConfig.VERSION_CODE && manifest.exists()` (`NodeService.kt:91`). Reinstalling v56 with corrected assets kept the old extracted v55 payload.
- Plan: bump all markers to v57, rebuild/copy payload, reassemble, install, and relaunch so `preparePayload()` extracts the corrected source.

---

### 2026-11-28 14:45 — POST — v56/v57 build/install corrected
- First v56 install used old v55 extracted payload because `app/src/main/assets/bot-payload.zip` was still `17774463` bytes; runtime log showed `MPEGMode is not defined` and no `[PLAY-TEST]`.
- Copied rebuilt payload (`14984158` bytes) into assets; same-code v56 reinstall did not re-extract due `NodeService.kt:91`.
- Bumped to v57 (`versionCode=57`, `versionName=0.3.31-poc`, WebView/logo `v=57`, cache `cypher-md-v21`) to force extraction.
- Gradle `assembleDebug` succeeded; `adb install -r` succeeded on `147334056P010689`; monkey launch succeeded.
- Runtime log `C:\Users\HP\AppData\Local\Temp\opencode\runtime-v57-start.log`: new startup at `2026-11-28T14:42:35Z`, node `v24.18.0`, `[BAILEYS-IDENTITY]` login `userAgentPlatform=0`, `[CONN] ✅ ready`.
- Device extracted source verified: `PLAY-TEST` count `2` in `files/bot/src/bot.js`; `libopus-wasm` count `1` in `files/bot/src/youtube.js`.
- Awaiting user retry of `.play <song> both` and exact listen result.

---

### 2026-11-28 14:48 — POST — v57 both-mode success
- User confirmed both audios played after `.play <song> both`.
- Working paths: true mono MP3 via `@breezystack/lamejs` sent as `audio/mpeg` with `ptt:false`; true mono OGG/Opus via `libopus-wasm` sent as `audio/ogg; codecs=opus` with `ptt:true` and 64-point waveform.
- Root fixes: decoded WebM/Opus source to PCM, downmixed to mono, re-encoded properly instead of relabeling/remuxing the original source; replaced broken `lamejs@1.2.1` that threw `MPEGMode is not defined`; copied rebuilt payload into Android assets and bumped v57 to force extraction.

---

### 2026-11-28 14:53 — PRE — Separate audio and vn play modes
- Context: User confirmed both formats play and wants explicit commands: `.play <song> audio` for mono MP3, `.play <song> vn` for OGG/Opus voice note.
- Plan: add `vn` alias to voice-note mode, make plain `.play <song>` default to `audio`, retain `both` only as explicit comparison mode, update usage/menu, bump version markers.

---

### 2026-11-28 14:57 — POST — Separate audio/vn play modes implemented
- `.play <song> audio` → mono MP3, `audio/mpeg`, `ptt:false`.
- `.play <song> vn` → mono OGG/Opus, `audio/ogg; codecs=opus`, `ptt:true`.
- Plain `.play <song>` now defaults to `audio`; `.play <song> both` remains explicit comparison.
- `ptt|voice|true|1` still map to `vn`; `mp3|false|0` map to `audio`; `test|compare` map to `both`.
- Usage/menu updated to `[audio|vn|both]`; version markers bumped to v58 (`versionCode=58`, `versionName=0.3.32-poc`, WebView/logo `v=58`, cache `cypher-md-v22`).
- `node --check src/bot.js` and `node --check src/youtube.js` passed; not built/installed yet.

---

### 2026-11-28 15:00 — PRE — Remove both play mode
- Context: User wants only `.play <song> audio` and `.play <song> vn`; no `both` mode.
- Plan: remove `both|test|compare` aliases and dual-variant branch, keep plain `.play <song>` defaulting to `audio`, update usage/menu, bump version markers, validate syntax.

---

### 2026-11-28 15:03 — POST — both mode removed
- `.play <song> audio` → mono MP3, `audio/mpeg`, `ptt:false`.
- `.play <song> vn` → mono OGG/Opus, `audio/ogg; codecs=opus`, `ptt:true`.
- Plain `.play <song>` defaults to `audio`; `both|test|compare` aliases and dual-send branch removed.
- Usage/menu updated to `[audio|vn]`; version markers bumped to v59 (`versionCode=59`, `versionName=0.3.33-poc`, WebView/logo `v=59`, cache `cypher-md-v23`).
- `node --check src/bot.js` and `node --check src/youtube.js` passed; not built/installed yet.

---

### 2026-11-28 15:06 — PRE — User-facing play mode label
- Context: User asked what flow they see; internal `ptt` mode would display `(ptt)` in the download status instead of the requested `(vn)`.
- Plan: display `vn` for voice-note mode and `audio` for MP3 mode, rerun syntax check.

---

### 2026-11-28 15:07 — POST — User-facing play mode label
- Download status now shows `(audio)` for `.play <song> audio` and `(vn)` for `.play <song> vn` instead of internal `(ptt)`.
- `node --check src/bot.js` passed.

---

### 2026-11-28 15:10 — PRE — Simplify play user flow
- Context: User wants no format-label message for either `audio` or `vn`; only `Fetching Audio .....` followed by the audio.
- Plan: remove variant label send, replace per-mode download status with one fixed status text, keep exact failure reporting.

---

### 2026-11-28 15:12 — POST — Reverted play flow simplification
- User said `no revert`.
- Restored prior flow: `⏳ Downloading *title* (audio|vn)...`, then format label message, then audio message.
- `node --check src/bot.js` passed.

---

### 2026-11-28 15:14 — PRE — Fetching Audio-only play flow
- Context: User wants no download-status and no format-label message for either command.
- Desired user flow: `Fetching Audio ..`, then audio on success or `❌ Playback failed: ...` on failure.
- Plan: remove both visible status messages, keep one fixed initial text, remove unused labels/visibleMode, validate syntax.

---

### 2026-11-28 15:16 — POST — Fetching Audio-only play flow applied
- Both `.play <song> audio` and `.play <song> vn` now send only `Fetching Audio ..` before the result.
- Format-label and download-title messages removed; success sends only the audio message, failure sends `❌ Playback failed: ...`.
- `node --check src/bot.js` passed; verified no `variant.label`, `visibleMode`, or old `Downloading *` text remains.

---

### 2026-11-28 15:20 — PRE — Remove bot-owned premium/license system
- Context: User asked to remove the internal premium system as agreed in the deferred online architecture.
- Scope: remove `.premium`/`.genkey`, trial/key state, all command gates, `???` gate, license helpers in storage/db/redis, license table/migration, and stale docs.
- Decision: until server-issued entitlement exists, previously gated commands are free; no local bot-owned plan/license decisions remain.

---

### 2026-11-28 15:26 — POST — Internal premium/license system removed
- Removed `.premium` and `.genkey` commands and all `premium: true` gates in `src/bot.js`.
- Removed `assertPremiumAccess()`, `???` premium gate, premium state defaults/load/save, and premium dispatch check.
- Removed license helpers from `src/storage.js`, `src/db.js`, and `src/redis.js`; removed Postgres `licenses` table setup and legacy license migration.
- Updated `AGENTS.md` and `poc/ONLINE_ARCHITECTURE.md` to state there is no bot-owned premium gate; server-issued entitlement remains deferred.
- Bumped source markers to v60 / `0.3.34-poc` / WebView `v=60` / cache `cypher-md-v24`; not built or installed yet.
- Verified: `node --check` passed for `src/bot.js`, `src/storage.js`, `src/db.js`, and `src/redis.js`; no premium/license identifiers remain under `src/`.

---

### 2026-11-28 15:35 — PRE — Dynamic two-number pairing slots with front-page session list
- Context: User clarified final behavior: any 2 connected numbers max, no fixed identities; UI under pairing box shows linked numbers, active/inactive state, count, and remove buttons.
- Plan: replace `MAX_NUMBERS`/allowlist gating with dynamic slot counting over live, connecting, and pending sessions; expose richer `connection-state`/`/status`; add front-page list and remove socket event; remove Android `MAX_NUMBERS=1` override; bump v61.

---

### 2026-11-28 15:42 — POST — Dynamic two-number slots and front-page session list applied
- Replaced `MAX_NUMBERS`/allowlist gating in `src/server.js` with fixed dynamic capacity of 2 via `MAX_CONNECTED_NUMBERS`.
- Slot counting now includes live connections, reconnecting/connecting sessions, pending pairings, and in-flight pair promises; same-number re-pair does not consume an extra slot.
- `allowed_numbers.json` is now a dynamic current-slot list capped at 2; startup trims stale/long lists to 2 and restores only those.
- Added `unpair-number` socket event with front-page REMOVE buttons; unpair tears down session, clears pending state, deletes auth, and emits updated `connection-state`.
- `/status` and `connection-state` now expose `{ max, numbers: [{number, connected, state}], connected, connecting }`.
- Front page under pairing box shows `CONNECTED NUMBERS active/2`, each stored/pending number, ACTIVE/CONNECTING/PAIRING/INACTIVE badge, and REMOVE button.
- Removed Android `MAX_NUMBERS=1` override; bumped source markers to v61 / `0.3.35-poc` / WebView `v=61` / cache `cypher-md-v25`; not built or installed yet.
- Verified `node --check src/server.js`, `node --check poc/android-entry.js`, and inline HTML script parsing passed.

---

### 2026-11-28 15:45 — PRE — Build v61 after premium removal and two-slot UI
- Context: User requested `build`.
- Plan: rebuild payload, copy `poc/out/bot-payload.zip` into Android assets, run `assembleDebug`, verify APK version metadata.
- Do not install; user asked build only.

---

### 2026-11-28 16:52 — POST — v61 build completed
- First payload attempt failed with exact error: `poc/scripts/build-payload.sh: line 98: /mnt/c/Windows/System32/tar.exe: No such file or directory`.
- Cause: script assumed WSL `/mnt/c` paths but current shell was Git Bash with `/c/...`; fixed `build-payload.sh` to detect `/mnt/c`, `/c`, `tar.exe`, then `tar`, and to use `cygpath` when `wslpath` is unavailable.
- Payload rebuilt: `poc/out/bot-payload.zip`, `14982890` bytes; copied to `poc/android/app/src/main/assets/bot-payload.zip`.
- Gradle wrapper/global Gradle were unavailable; used exact path `C:\cypher-md-main\.android-sdk\gradle-8.9\bin\gradle.bat assembleDebug`.
- Gradle tool wrapper reported `Unknown: ChildProcess.kill`, but APK was produced at `poc/android/app/build/outputs/apk/debug/app-debug.apk` with `LastWriteTime=28/11/2026 16:50:00`.
- Verified APK metadata with aapt2: `package: name='com.cypher.md' versionCode='61' versionName='0.3.35-poc'`.
- Verified embedded payload from APK asset: `14982890` bytes, `MAX_CONNECTED_NUMBERS` count `8`, `assertPremiumAccess` count `0`, front-page `CONNECTED NUMBERS` count `2`.
- Not installed; user requested build only.

---

### 2026-11-28 16:55 — PRE — Install v61 debug APK
- Context: User requested `install` after successful build.
- Plan: verify attached device, install `app-debug.apk` with `adb install -r`, launch app, verify installed version and runtime start.

---

### 2026-11-28 16:58 — POST — v61 installed and launched
- `adb devices` found `147334056P010689` (`Infinix_X6728B`).
- `adb install -r ...app-debug.apk` returned `Success`.
- Launched via monkey; install verified with `dumpsys package com.cypher.md`: `versionCode=61`, `versionName=0.3.35-poc`.
- After launch, first `dumpsys` hit transient exact error `adb.exe: no devices/emulators found`; immediate `adb devices -l` showed device online again.
- Runtime log shows v61 code active: `[SRV] unpair request`, `[TRACE] server.unpaired`, and no premium path.

---

### 2026-11-28 17:05 — PRE — Fix ??? re-send routing and stale pairing input
- Context: User reports `???` does not deliver promptly and the pair input keeps the old number when starting a new pairing.
- Plan: key pending `???` reveals by chat+sender as well as original stanza id; clear pairing input on successful `bot-started`/remove without poll overwriting it; add exact trace logs for pending/match/miss.
- Business pairing: no Business attempt appears in current runtime log; investigate/report known `smba` identity issue and request exact UI error if it persists.

### 2026-11-30 22:50 — POST — ??? re-send key + stale pairing input fixed
- Changed `src/bot.js`: pending stub reveals now stored by original stanza id **and** `<chat>|<sender digits>`; re-send match accepts either key but only when media content is present, so text replies do not consume the wait. Logs now show `pendingById`, `pendingByKey`, and unmatched waits.
- Changed `public/index.html`: `markConnected()` no longer repopulates `phoneInput`; `bot-started` clears the input and restore the success state; `number-removed` clears and focuses the input. The 3-second `/status` poll can no longer restore the old number.
- Checks: `node --check src\bot.js` passed; inline HTML script parsed OK via `vm.Script`.
- Business pairing: no Business attempt is present in `runtime-v61-business.log`; last entries are personal `2348106914512`. Current upstream reports: Business `smba` accounts can reject plain `ANDROID`, while `SMB_ANDROID` may link; a Nov 2026 server A/B path sends `pair-success` with `encryption-metadata` then `stream:error 516` ("Couldn't link device") even for current Baileys/whatsmeow. Official WhatsApp Web can still link. Need exact phone/UI error or a fresh attempt log to distinguish our identity rejection from the 516 rollout.
- Not built/installed; source is still v61 until the next version bump.

---

### 2026-11-30 23:05 — PRE — Per-number Normal/Business pairing selector
- Context: User wants both personal and WhatsApp Business accounts supported within the 2-slot limit.
- Plan: store `{ number, accountType }` per slot; route `normal` through `Browsers.android('14')` and `business` through `Browsers.androidBusiness('14')`; make the UI dashboard → account type → pairing with explicit `NORMAL WHATSAPP` / `BUSINESS WHATSAPP` buttons.
- Keep type fixed per registered slot; changing it requires remove/re-pair.

---

### 2026-11-30 23:10 — POST — Per-number Normal/Business selector applied in source
- `src/server.js`: slots now persist `{ number, accountType }` with legacy-string migration; `MAX_CONNECTED_NUMBERS` remains 2; `request-code` accepts `{ number, accountType }`; `confirm-code`, auto-restore, and reconnect preserve the type; connection state exposes each slot's type and separates `connecting` from `pairing`.
- `src/pair.js` / `src/bot.js`: `normal` uses `Browsers.android('14')`; `business` uses `Browsers.androidBusiness('14')`; reconnects carry the same type.
- `public/index.html`: dashboard → type → pairing flow; explicit `NORMAL WHATSAPP` / `BUSINESS WHATSAPP` buttons; type badges on session rows; pairing status names the selected app; pairing/type screens are no longer hijacked by status polling or connection updates; reload input is no longer restored into `phoneInput`.
- `AGENTS.md`: added selector behavior/identity note and upstream 516 caveat.
- Checks: `node --check src\server.js`, `src\pair.js`, `src\bot.js`; inline HTML script parse passed.
- Not built/installed; source remains v61. Business pairing is still unverified on-device and may fail with upstream `516`.

---

### 2026-11-30 23:14 — PRE — Automatic pairing-link detection
- Context: User reports the app only advances after leaving/reopening or tapping `CHECK LINK NOW`; it should notice the code was accepted while staying in the app.
- Plan: auto-complete the pending pairing from the server as soon as `pairWithWhiskey()` resolves with registered creds; keep confirm as a fallback; guard concurrent starts; update status text to say linking is automatic.

---

### 2026-11-30 23:15 — POST — Automatic pairing-link completion applied
- `src/server.js`: added `completePairing()` and `pairCompletions`; `request-code` calls it immediately after the pending pair resolves, so `startBot()` runs without a confirm click or app resume.
- `confirm-code` now delegates to `completePairing()`, reports in-progress completion instead of erroring, and avoids double-start when the auto path and button/resume path overlap.
- UI now says `Linking is detected automatically`; confirm button renamed `CHECK LINK NOW` as a fallback. `code-ready` now reports `WhatsApp link detected — starting bot...`.
- Checks: `node --check src\server.js`, `src\pair.js`, `src\bot.js`; inline HTML parse passed.
- Not built/installed.

---

### 2026-12-01 06:40 — PRE — Build/install fix for `???` owner DM reveal
- Context: `???` failed because `ownerJid` was referenced before declaration in the private view-once reveal path.
- Plan: declare `ownerJid` before the owner check in `src/bot.js`, syntax-check, bundle payload, build APK, install and confirm on-device.
- Files: `src/bot.js`, payload builder, Android APK.

---

### 2026-12-01 07:05 — POST — v63 installed and `???` confirmed working
- `src/bot.js`: added `const ownerJid = ownerNumber + '@s.whatsapp.net';` before the `???` owner check.
- Payload built with Git Bash (`C:\Program Files\Git\bin\bash.exe`) because WSL bash lacks `node`; payload bytes `14985307`, manifest builtAt `2026-11-30T22:38:03Z`.
- Bumped v63: `versionCode=63`, `versionName=0.3.37-poc`, WebView `?android=1&v=63`, SW cache `cypher-md-v27`, logo `v=63`.
- APK built (`207039781` bytes) and installed via `adb install -r`; app launched. Re-link code `S25G-GZ57` appeared, `515` same-code restart occurred, runtime came live as `platform=smba`.
- On-device payload verified to contain the `ownerJid` fix. User confirmed `???` now works.
- Decision: do not pursue JS/IP obfuscation; leave button/status automation untouched because it is unofficial.

---

### 2026-12-01 07:30 — PRE — Configurable welcome/farewell with profile pictures
- Context: User requested auto welcome/farewell that fetch the member's profile picture like `.getpp`, attach it as an image, and use exact custom captions; admins must be able to configure from group chat or self DM using group JID/LID.
- Plan: persist per-group welcome/farewell settings, add `.welcome`/`.farewell` commands, handle `group-participants.update`, render exact placeholder templates, fetch profile picture with resolve/LID fallback, then ship a new APK.

---

### 2026-12-01 08:02 — POST — v64 built with image/caption greeting pipeline
- `src/bot.js`: added `welcomeSettings`/`farewellSettings` maps with load/save, `.welcome` (alias `welcomemsg`) and `.farewell` (aliases `goodbye`, `byemsg`) commands with `on|off|set|reset|status`, help/menu text, `cleardb` clearing, and `group-participants.update` listener with 15-second dedupe and `[GREET]` logs.
- Defaults replaced with user's exact requested captions, including `And Another One BItes The Dust`, `FUn`, `youre`, `i peace`, and `good ridance`; placeholders `{BOT OWNER}`, `{NEW USER}`, `{LEFT MEMBER}` are normalized with optional whitespace.
- Event listener now fetches `conn.profilePictureUrl(participant, 'image')`, falls back through `resolveJid()` for LID participants, sends `{ image: { url }, caption, mentions }`, and falls back to text only when no profile URL is available with exact `pp failed ... attempts=...` logs.
- Bumped v64: `versionCode=64`, `versionName=0.3.38-poc`, WebView `?android=1&v=64`, SW cache `cypher-md-v28`, logo `v=64`.
- Payload built (`14987529` bytes, builtAt `2026-12-01T06:59:49Z`) and copied to `poc\android\app\src\main\assets\bot-payload.zip`; APK built successfully (`207041485` bytes) and installed successfully; app launched. On-device `files/bot/src/bot.js` contained `GREETING_DEFAULTS` and the exact farewell caption. USB later disconnected before the final verify grep.
- Checks: `node --check src\bot.js` passed.

---

### 2026-12-01 08:10 — PRE — Revise `.id`/`.jid` target selection
- Context: User specified `.id`/`.jid` must return bot ID in a private chat with no target, target ID for mention/tag/reply, and group ID in a group.
- Plan: use `getCommandContextInfo()` for mentions/replies across message shapes, add JID/LID detail formatting, use group metadata in groups, and use `conn.user.id`/`conn.user.lid` in DMs.

---

### 2026-12-01 08:20 — POST — v65 built with revised ID command; install pending USB
- `src/bot.js`: added `getIdDetails()` and `formatIdDetails()`; `.id`/`.jid` now prefer `ctx.mentionedJid`, then `ctx.participant`, then group ID when `from.endsWith('@g.us')`, then bot ID in private chat.
- Added LID/JID resolution via `resolveJid()`, `lidToPhone`, and `conn.findUserId()`; group output uses `groupMeta.id` and any exposed group LID; bot output uses `conn.user.id` and `conn.user.lid`; multiple mentions produce multiple ID blocks.
- Help text updated to describe group/target/bot behavior. `node --check src\bot.js` passed.
- Bumped v65: `versionCode=65`, `versionName=0.3.39-poc`, WebView `?android=1&v=65`, SW cache `cypher-md-v29`, logo `v=65`.
- Payload built (`14988205` bytes, builtAt `2026-12-01T07:17:37Z`) and copied into Android assets; APK built successfully (`207042181` bytes).
- Blocked: `adb devices` shows no connected device, so v65 is built but not installed/launched. Next: reconnect USB, install v65, and validate `.id`/`.jid` plus greeting configuration behavior.

---

### 2026-12-01 08:24 — POST — v65 installed and launched
- USB device `147334056P010689` reconnected. `adb install -r poc\android\app\build\outputs\apk\debug\app-debug.apk` returned `Success`; app launched with `monkey -p com.cypher.md`.
- APK metadata verified: `versionCode='65'`, `versionName='0.3.39-poc'`.
- On-device payload verified inside `files/bot/src/bot.js`: `getIdDetails`, `Group ID`, `Bot ID`, and the exact `BItes The Dust` farewell caption are present.
- Runtime log is live: `2348126159499 ready — listening for commands`, frontend connected, and creds show `registered=true`.
- Next: user-side validation of `.id`/`.jid` cases and `.welcome`/`.farewell` activation from self DM/group.

---

### 2026-12-01 08:35 — PRE — Diagnose welcome/farewell no-op
- Context: User reports auto welcome/farewell did not work after sending `.welcome <group-jid>` / `.farewell <group-jid>`.
- Exact runtime evidence: commands succeeded (`[CMD] Executing "welcome" args=[120363387448212831@g.us]`, `"welcome" succeeded`; same for farewell) but no `[GREET]` lines. After a kick, runtime threw `REJECT TypeError: jid.split is not a function` at `normalizeJid (bot.js:229:65)` from `EventEmitter.<anonymous> (bot.js:2774:22)`, then `[FATAL] jid.split is not a function`.
- Plan: log participant shape/types/keys at the event boundary, normalize string-or-object participant entries before `normalizeJid()`, and treat bare group JID/LID command args as ON because that is the observed user command form.

---

### 2026-12-01 08:42 — POST — v66 installed with greeting event normalization
- `src/bot.js`: `group-participants.update` now logs exact event shape (`group`, `action`, `count`, `parsed`, participant `types` and object `keys`) before any fallback, then normalizes string/object participant entries into JID strings before `normalizeJid()`/`areJidsSameUser()`/`profilePictureUrl()`.
- `src/bot.js`: bare `.welcome <group-jid|group-lid>` / `.farewell <group-jid|group-lid>` now means ON, matching the observed user command form from the runtime log; explicit `on|off|set|reset|status` still works.
- Bumped v66: `versionCode=66`, `versionName=0.3.40-poc`, WebView `?android=1&v=66`, SW cache `cypher-md-v30`, logo `v=66`.
- Payload built (`14988500` bytes, builtAt `2026-12-01T07:38:16Z`), copied into Android assets, APK built successfully, installed (`Success`), and launched. APK metadata verified `versionCode='66'`, `versionName='0.3.40-poc'`; on-device payload contains `bareTarget` and `participantTypes` code.
- Runtime log shows `2348126159499 ready — listening for commands` and frontend connected.
- Next: send `.welcome <group-jid>` again, add/remove a member, then inspect `[GREET] event ...` and subsequent `[GREET] kind=... image=...` lines.

---

### 2026-12-01 09:04 — PRE — Study reconnect command silence
- Context: User says the current reconnected session is not listening to commands.
- Plan: inspect runtime log for close/reconnect/open/ready, message upserts, command dispatch, and exact errors; compare handler registration in `src/bot.js` against reconnect flow.

---

### 2026-12-01 09:05 — POST — Reconnect reaches ready; no new command delivery observed
- Runtime log evidence:
  - `08:30:30 [CONN] closed reason=500 err=Stream Errored (ack)` → `08:30:42 bot.start` → `08:30:46 bot.open` + `[CONN] ready — listening for commands`. This reconnect was functional: `[GREET] event ...` and `[GREET] kind=farewell ... image=true` fired at `08:30:46` / `08:30:54`.
  - `08:50:30 [CONN] closed reason=408 err=Connection was lost` → `08:50:41 bot.start` → `08:50:49 bot.open` + `[CONN] ready — listening for commands`.
  - After `08:50:49`, only two stale/queued `MSG` lines were delivered (`recvLag=4209265ms`, `4225568ms`); no `[CMD] Executing`, `Unknown command`, or new live message lines after `08:51:12`. Frontend connected at `08:54:16` and disconnected at `08:55:51`; latest creds poll at `09:00:45`.
  - Device is alive at `09:03:49 UTC` and `com.cypher.md` process `27315` is running.
- Code review: `startBot()` registers fresh `connection.update`, `messages.upsert`, and greeting listeners on each new `conn`; `cleanupSocket()` removes listeners and closes the old socket before reconnect. The `messages.upsert` dispatcher logs every received message before deciding whether it is an owner command, so absence of `[MSG]` means delivery never reached the bot, not command parsing failure.
- Current conclusion: the current problem is not local command dispatch; the Baileys/WhatsApp socket reports `open`/`ready` but is not receiving new live message stanzas after the `408` reconnect. Need a fresh user `.ping` test with timestamp/chat to confirm whether this is a stuck socket/server push issue.
- Next: ask user to send `.ping`, then immediately inspect for a new `[MSG]` line; if absent, force a full app restart/fresh socket or add a watchdog that treats ready-but-no-live-traffic after reconnect as unhealthy.

---

### 2026-12-01 09:10 — PRE — Force fresh socket after half-open reconnect
- Context: User sent `.ping` at ~`09:08`; runtime at `09:09:10` shows no new `[MSG]`/`[CMD]` line, confirming the post-`408` socket is open/ready but not receiving live message stanzas.
- Plan: force-stop and relaunch the app to create a fresh Baileys socket from persisted creds, then verify `bot.open`/ready and ask the user to retest `.ping`.

---

### 2026-12-01 09:13 — POST — Fresh app/socket started after stale reconnect
- Force-stopped and relaunched `com.cypher.md`; new Node runtime started at `09:12:43Z`, auto-started `2348126159499`, and completed `bot.open` + `[CONN] ready — listening for commands` at `09:12:49Z`.
- Frontend connected and WebView PO token session initialized normally.
- Pending: user must send `.ping` again; if `[MSG]`/`[CMD]` now appears, the root cause is confirmed as a half-open Baileys socket after `408` reconnect, and the durable fix should be a stale-reconnect watchdog/full socket recycle.

---

### 2026-12-01 09:15 — PRE — Add raw frame diagnostics for missing delivery
- Context: Fresh restart reached `bot.open`/ready at `09:12:49Z`, but user sent `.ping` again and runtime has no new `[MSG]` or `[CMD]` line by `09:13:57Z`.
- Plan: attach a temporary `conn.ws.on('frame')` diagnostic that logs only stanza tag/from/type/id/t and binary length for message-bearing frames, then rebuild/install and retest `.ping`.
- Goal: distinguish `message` stanzas arriving but not reaching `messages.upsert` from no message stanzas arriving at all.

---

### 2026-12-01 09:20 — POST — v67 installed with raw frame diagnostics
- Bumped v67 (`versionCode=67`, `versionName=0.3.41-poc`, WebView `v=67`, SW `cypher-md-v31`, logo `v=67`); payload `14988750` bytes, builtAt `2026-12-01T09:17:19Z`; APK built, installed (`Success`), and launched.
- Fresh connection `09:19:54Z` → `bot.open`/ready `09:19:57Z`.
- New `[FRAME]` evidence:
  - `09:19:55 tag=success`; `09:19:56 tag=ib childTags=edge_routing`; `09:19:56 iq count|pq_count`; `09:19:57 iq digest`.
  - `09:19:58 tag=message from=120363283618508621@g.us type=media id=2A69440585BE7973A900 childTags=multicast|reporting|enc`.
  - `09:20:25 [MSG] type=append id=2A69440585BE7973A900 ... recvLag=5951042ms` (~99 minutes late).
- Conclusion: raw WhatsApp frames are arriving and `messages.upsert` fires for delayed/offline frames; the socket is open and decoding works. The missing `.ping` is therefore either a live-delivery stall or the test command was sent before v67 was installed. Need a fresh `.ping` on v67.

---

### 2026-12-01 09:24 — PRE — Test outbound kick after reconnect
- Context: v67 shows only 15s health `iq` frames; zero live `message`/`receipt`/`presence` frames after fresh restart. User suggested sending immediately after reconnect to establish routing.
- Plan: on `connection === 'open'`, after 3s send `presence available` and a short self-chat message to `2348126159499@s.whatsapp.net`, log the returned message id, then delete it after 5s.
- Goal: see whether an outbound stanza restores live delivery without re-pairing.

---

### 2026-12-01 09:32 — POST — v68 outbound kick works; inbound still pending test
- Built/installed v68 (`versionCode=68`, `versionName=0.3.42-poc`, WebView `v=68`, SW `cypher-md-v32`, logo `v=68`); payload builtAt `2026-12-01T09:29:15Z`.
- On open at `09:31:44Z`, kick ran:
  - `09:31:50 [CONN] kick sent id=3EB07E2172CE311ABA041B from=2348126159499@s.whatsapp.net fromMe=true`
  - `09:31:50 [FRAME] tag=ack from=2348126159499@s.whatsapp.net id=3EB07E2172CE311ABA041B ... childTags=message`
  - `09:31:55 [CONN] kick deleted id=3EB07E2172CE311ABA041B`
  - `09:31:55 [FRAME] tag=ack ... id=3EB0FEA9AA6676EDCC1F7E class=message`
  - `09:32:11 [MSG] type=append id=3EB0FEA9AA6676EDCC1F7E from=2348126159499@s.whatsapp.net fromMe=true recvLag=22521ms`
- Conclusion: outbound send/receive of own stanza works and returns server ack; socket write path is healthy. Still need a fresh inbound `.ping` test after this kick to see whether routing for other senders was restored.

---

### 2026-12-01 09:35 — PRE — Test runtime desktop identity with same session
- Context: Outbound self-chat kick works and is acked, self-delete works, but no inbound `message` frame arrives even from another WhatsApp account. The session is connected as `ANDROID/ANDROID_PHONE`, which WhatsApp may be treating as a passive phone-class companion after the `408`.
- Plan: temporarily connect the existing session as `Browsers.macOS('Desktop')` for `normal` accounts, rebuild/install v69, and check whether live inbound frames return without re-pairing.
- Fallback: if WhatsApp rejects the identity or delivery stays dead, revert to Android and re-pair once.

---

### 2026-12-01 09:49 — POST — Web identity test rejected; v70 restores Android runtime
- v69 test connected as `WEB/MACOS/DESKTOP`: log showed `[TRACE] bot.identity expected=WEB/MACOS/DESKTOP webInfo=false browser=["Mac OS","Desktop","14.4.1"]` and `[BAILEYS-IDENTITY] node=login kind=web userAgentPlatform=14 hasWebInfo=true`.
- WhatsApp rejected it immediately: `[CONN] closed reason=428 err=Connection Terminated`; subsequent reconnect attempts also failed.
- Reverted Android runtime via `CYPHER_RUNTIME_BROWSER='android'`; built/installed v70 (`versionCode=70`, `versionName=0.3.44-poc`, WebView `v=70`, SW `cypher-md-v34`, logo `v=70`).
- After install, no auto-start occurred (session appears removed/unpaired as user began re-pairing). Runtime is listening and ready for a fresh Android-class pairing.
- Next: user re-pairs `2348126159499`; pairing and runtime now both use `Browsers.android('14')`.

---

### 2026-12-01 10:04 — POST — Grammar fix + re-pair confirmed live delivery
- User re-paired `2348126159499`; runtime `bot.open` at `09:49:42Z` and `10:01:57Z`, both `ready — listening for commands`.
- Live command logs after re-pair: `[CMD] Executing "ping"` at `09:51:58Z` and `09:52:20Z`, both succeeded. `.welcome <group-jid>` and `.farewell <group-jid>` also executed.
- Root cause of “ready but no commands” was the stale companion registration; a single re-pair restored live message delivery. Keepalive/outbound kick alone did not.
- Grammar corrected in `GREETING_DEFAULTS`:
  - Welcome: `{BOT OWNER} uses CYPHER MD to welcome {NEW USER} to this Group Chat. Keep your bag of shit outside and have fun. We are one big family here, so we hope you are here to stay and have fun with us.`
  - Farewell: `And Another One Bites the Dust\n{BOT OWNER} uses CYPHER MD to acknowledge the removal or exit from the group chat of {LEFT MEMBER}. If they left in peace, we hope they find happiness. If they were removed, good riddance — don't spoil the fun for the others.`
- Added `LEGACY_GREETING_DEFAULTS` + `normalizeStoredGreeting()` so groups already enabled with the old default text render the corrected version without resetting custom messages.
- Built/installed v71 (`versionCode=71`, `versionName=0.3.45-poc`, WebView `v=71`, SW `cypher-md-v35`, logo `v=71`); bot reconnected ready and sent the post-open kick.

---

*End of current journal state. Add new entries below this line with date/time/context, actions, results, blockers, and next steps. Remember: PRE entry before starting, POST entry after finishing/attempting.*

### 2026-12-02 - POST - Remove annoying CYPHER MD health test; improve fresh-session welcome
- Removed `CYPHER MD online check` send/delete `kick` on `[CONN] ready`. Kept `sendPresenceUpdate('available')`.
- Removed `CYPHER MD - health test` `runHealthProbe`, `health-test` socket, `TEST` dashboard button, `health-test-result`, `session-test`, and `runHealthProbe` export. Internal stale-session recovery remains.
- Fresh `connectedNumbers` welcome now sends `public/logo.png` with caption `WELCOME TO CYPHER MD\nTHE BOT THAT MAKES A DIFFERENCE\n\nStart checking our wonderful features by sending .help and .menu now`.
- `node --check src/bot.js`, `node --check src/server.js`, restart passed.

### 2026-12-03 - PRE - Restore explicit health test, keep random online check removed
- User confirmed the annoying message was the `[CONN] ready` `CYPHER MD online check` kick, not `runHealthProbe`.
- Restore `runHealthProbe`, `health-test`, `TEST`, `health-test-result`, and exports.
- Keep the automatic `CYPHER MD online check` send/delete block removed.

### 2026-12-03 - POST - Restore explicit health test, keep random online check removed
- Restored `runHealthProbe`, `health-test`, `TEST`, `health-test-result`, `session-test`, and `runHealthProbe` export/import.
- Confirmed `CYPHER MD online check`, `kick sent`, and `kick deleted` remain absent from source.
- `node --check src/bot.js` and `node --check src/server.js` passed.
- Restarted as `runtime-health22.stdout.log`; bot ready and listening. No online-check or health-test log appeared.

### 2026-12-03 - PRE - Throttle .listgc delivery
- User reports `.listgc` hits WhatsApp spam control because chunks send too fast.
- Change `.listgc` to combine output up to a safe text limit and add a delay between remaining chunks.

### 2026-12-03 - POST - Throttle .listgc delivery
- `.listgc` no longer sends every 40 groups immediately.
- It now packs lines into messages up to 55,000 characters, so normal lists go as one message.
- If more than 55,000 characters remain, it waits 3.5-4.5 seconds between chunks.
- `node --check src/bot.js` passed; restarted as `runtime-health23.stdout.log`; bot ready.

### 2026-12-02 - POST - Interactive `.menu` / `.help` poll system working
- `.menu` and `.help` now use `sendCommandMenu`.
- Short intro only: `Pick done in the last poll only when you're done with selections.`
- Sends **4 command polls + DONE = 5 polls total**. Max 12 options per command poll. **1.5s delay** between sends to avoid WhatsApp spam/conflict.
- Options are actual commands, not categories. Multi-select allowed. Aliases are not separate options. Total commands covered: 42 dot commands + `???`.
- DONE poll requires **2 options**: `done`, `thanks for using cypher MD`. Only `done` triggers reply. `thanks for using cypher MD` does nothing.
- On `done`, bot sends normal WhatsApp text chunks in same chat; no file. Explanations include aliases, purpose, usage, arguments, example, requirements. Only selected commands.
- `@lordmega/baileys@0.3.26` observed **not emitting `messages.update` `pollUpdates`** here; `messages.update` `pollUpdates=0`. Raw `messages.upsert` has `message.pollUpdateMessage` with `encPayload`/`encIv`. `messageSecret` length=32 on created polls.
- Added `handlePollUpdateMessage`: normalize raw message, `decryptPollVote`, `updateMessageWithPollUpdate`, `getKeyAuthor`, `getAggregateVotesInPollMessage`, `selectedCommandsForUser`, `pollCreation`.
- Added `pollStore`, Baileys `getMessage`, and manual `messages.upsert` poll handling. `getMessage` returns stored `message`.
- `node --check src/bot.js` passed. Restarted; `[CONN] ready`. **User confirmed `done` now works.**

### 2026-12-02 - POST - Build interactive `.menu` / `.help` poll system
- `.menu` and `.help` now use the same `sendCommandMenu`.
- Sends short intro + 4 command polls + `DONE` poll. Max 12 options per poll. Options are actual commands, not categories. `selectableCount=values.length`.
- Added `pollStore`, Baileys `getMessage`, `messages.update` `pollUpdates`, `updateMessageWithPollUpdate`, `getKeyAuthor`, `getAggregateVotesInPollMessage`, `sendCommandHelp`.
- On `DONE`, reads current selections per voter from stored poll updates and sends normal WhatsApp text chunks in same chat. No file output.
- Added `COMMAND_MENU_GROUPS`, `COMMAND_HELP`, `formatCommandHelp`, `selectedCommandsForUser`.
- `node --check src/bot.js` passed; `git diff --check` passed.

### 2026-12-02 - POST - Fix `.play` YouTube header overflow and expose download diagnostics
- Root cause found in `runtime-health10.stderr.log`: `.play` failed before audio with `Playback failed: Parse Error: Header overflow`; `yt-search` requested `https://www.youtube.com/results?search_query=I%20dn%20go%20love%20ashawo&hl=en&gl=US`; `youtubei.js` `Innertube.create` then failed `fetch failed` with `cause.name=HeadersOverflowError` / `cause.message=Headers Overflow Error`. Node's default header limit was too small for YouTube's large headers.
- `src/youtube.js`: added `largeHeaderFetch` using `node:http`/`node:https` with `maxHeaderSize=1MiB`; passed it as `fetch` to `Innertube.create`; set `Platform.shim.fetch`; used it for BotGuard interpreter fetch; `searchSong()` no longer swallows `yt.music.search`/`yt.search` errors and logs exact `[YOUTUBE]` diagnostics.
- `src/bot.js`: `.play` now uses `youtube.searchSong(query)` first; removed `yt-search` fallback and `.catch(()=>null)`; no separate header-overflow path remains.
- `src/server.js`: defaults `YOUTUBE_WEBVIEW_PO_TOKEN=1`.
- `poc/youtube-po.browser.js` / `public/youtube-po.bundle.js`: browser PO-token minting no longer requires `?android=1`; rebuilt bundle with `npx esbuild poc/youtube-po.browser.js --bundle --format=esm --outfile=public/youtube-po.bundle.js`.
- Verified `node --check` for `src/bot.js`, `src/youtube.js`, `src/server.js`, `poc/youtube-po.browser.js`; verified `searchSong('I dn go love ashawo')` returns `ZX5qyCOPzc0` / `Ashawo` / `King Rapsodi` without `--max-http-header-size`.
- Full `.play` audio download still needs a valid YouTube PO token in a real browser/WebView. Current bare CLI test after header fix reached `downloadAudio`, then failed all no-token clients with `HTTP 403` on `googlevideo.com`; `YOUTUBE_AUTO_PO_TOKEN=1` Node shim still got `GenerateIT` `status=200 no-token fallback=true`; `yt-dlp` also got `HTTP 403 Forbidden`. Android/WebView path is wired but not verified on device.

### 2026-12-01 11:10 ? PRE ? Greeting opt-in + auto status view/like
- **Phase/task:** Bot feature changes in `src/bot.js`
- **What:** Make `.welcome`/`.farewell` default OFF (only fire in groups explicitly enabled). Add owner-only `.autostatusview on|off` and `.autostatuslike on|off` to read/react to `status@broadcast` messages.
- **Result/expectation:** Greetings scoped to explicitly enabled groups; statuses auto-viewed/liked when toggled on; settings persisted.
- **Files touched:** `src/bot.js`, `opencode.md`
- **Blockers/notes:** Not built/installed; device behavior for status read/reaction needs validation.
- **Next:** Syntax check, report, build if requested.

### 2026-12-01 11:15 ? POST ? Greeting opt-in + auto status view/like applied
- **Phase/task:** Bot feature changes in `src/bot.js`
- **What:** `getGreetingSettings()` now returns `enabled: stored?.enabled === true` (default OFF). Added `autoStatusView`/`autoStatusLike` state, load/save/cleardb, commands `autostatusview` (`asv`) and `autostatuslike` (`asl`), and `messages.upsert` `status@broadcast` handler using `conn.readMessages([statusKey])` and `conn.sendMessage('status@broadcast', {react:{text:'??',key:statusKey}}, {statusJidList:[participant]})` with `[STATUS]` logs.
- **Result/expectation:** `node --check src/bot.js` passed. Source-only; not built/installed.
- **Files touched:** `src/bot.js`, `opencode.md`
- **Blockers/notes:** Missed PRE/POST logging during implementation; retroactively logged on user prompt. Status reaction/read behavior is device/account-dependent and must be validated on-device.
- **Next:** Build/install when requested; test opt-in greetings and auto status view/like.



### 2026-12-01 13:14 ? PRE ? Start desktop bot for pairing/log observation
- **Phase/task:** Local debugging
- **What:** Stop existing desktop `node src/server.js` (PID 10876/npm 32032) and restart with stdout/stderr captured to `runtime-desktop.log` so user can pair and I can inspect `[REACT]`/status/command logs.
- **Result/expectation:** Bot runs on localhost with log capture; user can pair and reproduce.
- **Files touched:** `opencode.md`, `runtime-desktop.log` (new runtime output)
- **Blockers/notes:** Stopping existing process will disconnect active desktop session.
- **Next:** Stop old process, start new with capture, confirm listening.

### 2026-12-01 13:16 ? POST ? Start desktop bot for pairing/log observation
- **Phase/task:** Local debugging
- **What:** First start attempt failed due malformed generated `_start.ps1` (`=10000` parse errors); removed it. Restarted `node src/server.js` with stdout/stderr redirected to `runtime-desktop.stdout.log`/`runtime-desktop.stderr.log`.
- **Result/expectation:** See command result for PID/status.
- **Files touched:** `_start.ps1` deleted, `runtime-desktop.stdout.log`, `runtime-desktop.stderr.log`, `opencode.md`
- **Blockers/notes:** Desktop bot may auto-start saved sessions from `allowed_numbers.json`.
- **Next:** Confirm /status, tail logs, wait for user to pair/reproduce.


### 2026-12-01 13:55 ? PRE ? Add desktop debug guard for undici crash
- **Phase/task:** Local debugging
- **What:** Add temporary process-level handlers around undici `TypeError: terminated`/`ECONNRESET` in `src/server.js` (or startup) to log and keep process alive for pairing/log inspection; restart desktop bot with log capture.
- **Result/expectation:** Bot stays up; exact crash logged instead of exit.
- **Files touched:** `src/server.js` or `src/bot.js`, `opencode.md`
- **Blockers/notes:** Guard is diagnostic; may mask an underlying network issue.
- **Next:** Apply, syntax check, restart, confirm /status.

### 2026-12-01 13:58 ? POST ? Add desktop debug guard for undici crash
- **Phase/task:** Local debugging
- **What:** Added `unhandledRejection`/`uncaughtException` guards in `src/server.js` to log and ignore `terminated`/`ECONNRESET`/`UND_ERR_SOCKET`; `node --check` passed. Restarted desktop bot with stdout/stderr captured.
- **Result/expectation:** Bot stayed up, listening on `127.0.0.1:10000` (PID 31748). Logs show history sync, `[REACT] source=stored ...` ingestion, `[FRAME]`/`[MSG]` activity; no `[STATUS]` lines observed yet.
- **Files touched:** `src/server.js`, `runtime-desktop.stdout.log`, `runtime-desktop.stderr.log`, `opencode.md`
- **Blockers/notes:** `[REACT] source=stored` noise is from existing `.removeunreact` stored-reaction ingestion during sync. Auto-status needs device/live status event to validate.
- **Next:** User turns on `.autostatusview`/`.autostatuslike` and posts/receives status; monitor logs for `[STATUS] viewed/liked/failed`.


### 2026-12-01 14:20 ? PRE ? Diagnose/fix auto status for target number
- **Phase/task:** Debug `.autostatusview`/`.autostatuslike` for statuses from `2348144951254`
- **What:** Find LID mapping for target number, inspect recent logs for that participant/status, identify why view/like not visible in WhatsApp UI, patch bot, restart desktop bot, verify with live test.
- **Result/expectation:** Bot logs show target status received and read/react sent with clear success/failure; fix applied if needed.
- **Files touched:** `src/bot.js`, maybe `opencode.md`
- **Blockers/notes:** Desktop bot currently running PID 31748; will need restart after patch.
- **Next:** Locate target LID, inspect logs/code, patch.

### 2026-12-01 18:09 — PRE — Study auto status view/like correctness and protocol freshness
- **Phase/task:** Read-only investigation of `.autostatusview` / `.autostatuslike`
- **What:** Inspect the current implementation in `src/bot.js`, state persistence, event matching, exact runtime logs, and compare the view/read/reaction approach with current Baileys/WhatsApp status behavior. Identify concrete bug candidates that could prevent status views/likes and whether the implementation is outdated.
- **Result/expectation:** Evidence-based findings with exact code locations, likely root causes, and recommended fixes/validation steps. No code changes unless requested.
- **Files touched:** `opencode.md` only (journal)
- **Blockers/notes:** Live status behavior is account/protocol-dependent; no claim of on-device validity without exact logs and a live status test.
- **Next:** Read implementation and logs, then research current upstream behavior.

### 2026-12-01 18:15 — POST — Study auto status view/like correctness and protocol freshness
- **Phase/task:** Read-only investigation of `.autostatusview` / `.autostatuslike`
- **What:** Inspected `src/bot.js` state defaults/commands/handler (`248-249`, `514-515`, `555-556`, `845-846`, `1836-1881`, `2467-2517`), local Baileys receipt/relay code, runtime log windows around lines `9112-9121`, `9369-9387`, `9783-9800`, and upstream reports.
- **Result/expectation:** State defaults/persistence/owner commands are correct. Main findings: (1) `readMessages([statusKey])` is still the stock API, but LID-addressed statuses are a known upstream failure: https://github.com/WhiskeySockets/Baileys/issues/2931 reports `smax-invalid (479)` and viewer list not updated even though the promise resolves; (2) local reaction text at `src/bot.js:2505` is ASCII `??`, not a like emoji; byte check confirmed `?` `?`, while working status-react examples use emoji such as `❤️` or `💚` with `statusJidList` (https://github.com/WhiskeySockets/Baileys/issues/1029); (3) status participant is chosen as `msg.key.participant || msg.participant || msg.key.remoteJidAlt`, so LID wins before the PN alternate; for statuses `participantAlt` is absent and `remoteJidAlt` is the PN (https://github.com/WhiskeySockets/Baileys/issues/2652); (4) `statusJidList: [statusParticipant]` is LID-only and can hit empty-device/mixed-addressing failures on LID-migrated accounts (https://github.com/WhiskeySockets/Baileys/issues/2794, https://github.com/WhiskeySockets/Baileys/pull/2841 stale/unmerged); (5) success logs are false positives because Baileys resolves `readMessages`/`sendMessage` while server-level receipts show `type=retry` and `type=inactive`, e.g. `3EB0FD2E5BC06B7D607341`, `3EB002B6AF0F53D2E7271A`, `3EB05A148C2C3977020299`; (6) handler uses only `messages[0]` at `src/bot.js:2449`, so multiple statuses in one upsert are skipped; (7) auto view/like is global, not filtered to `2348144951254`.
- **Files touched:** `opencode.md` only (journal); no source/package changes.
- **Blockers/notes:** Installed versions are `@lordmega/baileys@0.3.26` and `@whiskeysockets/baileys@7.0.0-rc13`; upstream repros are rc14, so exact protocol support is still broken/unstable upstream. Local `[FRAME]` logger at `src/bot.js:2276` omits `attrs.error`, so exact local `479` cannot be confirmed from these logs. `vv_data.json` maps target `2348144951254` to `14740965310564`; no live status from that LID appears in the inspected log window. No owner-UI verification was possible in this read-only pass.
- **Next:** If approved, first add exact sanitized frame diagnostics including `error`, `type`, `id`, `from`, `class`, and child tags, then A/B test PN-vs-LID receipt participant, real emoji reaction text, and `statusJidList` variants; also fix multi-status handling/dedupe if needed. Restart desktop bot PID `31748` after patch and verify in the status owner's viewer/reaction UI with `2348144951254`.

### 2026-12-01 18:20 — PRE — Fix green-heart status likes with exact diagnostics and localhost test
- **Phase/task:** Implement approved status view/like fix and run local PC test
- **What:** Research green-heart like protocol, patch `src/bot.js` to use `💚`, add exact status-key/receipt/ack diagnostics (including `attrs.error`), handle all statuses in one upsert, avoid duplicate auto-likes, then restart/serve locally and inspect logs.
- **Result/expectation:** Runtime log shows exact incoming key fields, chosen PN/LID addressing, outgoing read/react calls, server ack `error`/`type`, and no false "success" claims; live status from `2348144951254` can be verified in WhatsApp UI.
- **Files touched:** `opencode.md`, `src/bot.js`, likely `runtime-desktop.stdout.log` via local run; no secrets logged.
- **Blockers/notes:** Existing desktop bot PID `31748` must be stopped before local server restart. Server-side acceptance of status views/reactions is account/protocol-dependent; fixes need live UI confirmation.
- **Next:** Inspect scripts/port/process, patch code, syntax check, restart localhost, watch exact status diagnostics, then append POST.

### 2026-12-01 18:29 — POST — Fix green-heart status likes with exact diagnostics and localhost test
- **Phase/task:** Implement approved status view/like fix and run local PC test
- **What:** Researched issue `#1029` green-heart example (`text: '💚'`, `statusJidList: [message.key.participant, conn.user.id]`) and LID/PN status receipt reports. Patched `src/bot.js`: added `STATUS_LIKE_REACTION` (`U+1F49A`, `💚`) at `231`, `processAutoStatus()` at `254` with dedupe/key selection/env overrides (`STATUS_READ_ADDRESS=pn`, `STATUS_REACT_KEY_ADDRESS=lid`, `STATUS_JIDLIST_MODE=auto`), added `autoStatusSeen` at `414` and reset at `1012`, changed `messages.upsert` to process every status at `2616-2629` and skip statuses from normal command flow at `2645`, expanded `[FRAME]` logger at `2442` with `error`/`participant`/`recipient`, and added `[STATUS-ACK]` at `2444` for `status@broadcast` receipts/acks.
- **Result/expectation:** `node --check src/bot.js` and `git diff --check -- src/bot.js` passed; no lint/typecheck script exists in `package.json`. Localhost server was relaunched detached via WMI because `Start-Process` children died; `runtime-status-test.stdout.log` shows `[SRV] listening on 127.0.0.1:10000`, `[CONN] ✅ 2348126159499 ready — listening for commands`, self-check kick `3EB0CA58FFE7EADCA844F1` acked and deleted, and HTTP `GET http://127.0.0.1:10000/` returned `200 OK`. Persisted flags remain `autoStatusView:true`, `autoStatusLike:true` in `vv_data_2348126159499.json`. No `[STATUS]`/`[STATUS-ACK]` event arrived before the user reported commands not being listened to.
- **Files touched:** `opencode.md`, `src/bot.js`; logs: `runtime-status-test.stdout.log`, `runtime-status-test.stderr.log`; no secrets/tokens/keys logged.
- **Blockers/notes:** Live status validation remains unfinished. User then unpaired from phone because bot was not listening to commands; exact local unpair logs are `18-? [SRV] unpair request phone=2348126159499`, `[AUTH] deleted session for 2348126159499`, `[TRACE] session.cancelled phone=2348126159499`, `[TRACE] server.unpaired phone=2348126159499`, `[SRV] frontend disconnected`, `[SRV] frontend connected` at `runtime-status-test.stdout.log:68-73`. Server still alive: node PID `31176`, listener `127.0.0.1:10000`; stderr empty. Server-side status view/like acceptance still needs post-repair UI confirmation.
- **Next:** Wait for re-pair completion, inspect exact `[CONN]`/`[FRAME] error=` diagnostics/command acks, then have `2348144951254` post a status and verify `[STATUS]`/`[STATUS-ACK]` plus visible viewer/green-heart in WhatsApp UI. Do not add more retries/fallbacks before capturing exact re-pair failure logs.

### 2026-12-01 18:34 — POST — Re-pair and command-listener check
- **Phase/task:** Verify local bot after phone re-pair
- **What:** Re-paired `2348126159499` as `accountType=normal` (`runtime-status-test.stdout.log:93-127`), identity `ANDROID/ANDROID_PHONE/CHROME webInfo=false` (`:98-99`), pairing code `Y7CP-9QQG` (`:101`), expected `515` same-code restart (`:105-107`), pair finish/auto-confirm (`:114-123`), bot open as `2348126159499:28@s.whatsapp.net`, LID `97947316420818:28@lid`, `platform=android` (`:150`), and `[CONN] ✅ 2348126159499 ready — listening for commands` (`:151`).
- **Result/expectation:** `.ping` executed from `97947316420818@lid` and succeeded in `246ms` (`:255-259`), confirming command handling works after re-pair. Self-check kick `3EB05EE3BE041576E939D7` was acked/deleted (`:186-198`). No `[STATUS]`, `[STATUS-ACK]`, or incoming `from=status@broadcast` status event exists yet in `runtime-status-test.stdout.log`.
- **Files touched:** `opencode.md` only (journal); `runtime-status-test.stdout.log`, `runtime-status-test.stderr.log` inspected.
- **Blockers/notes:** `runtime-status-test.stderr.log` has `[SRV] pair error: Connection closed` plus two `Decrypted message with closed session.` lines; these align with the aborted business attempt/closed pair socket, while the normal bot stayed connected. Pair socket later closed with `reason=408 err=QR refs attempts ended` (`stdout:175`) but did not disconnect the bot. Live status validation still requires an actual status post.
- **Next:** Have `2348144951254` post a status, then inspect exact `[STATUS]` key/addressing lines and `[STATUS-ACK]`/`[FRAME] error=` for the read/reaction result.

### 2026-12-01 18:38 — POST — Status post did not reach bot
- **Phase/task:** Check after user posted a status
- **What:** Searched `runtime-status-test.stdout.log` for `[STATUS]`, `[STATUS-ACK]`, `from=status@broadcast`, target `14740965310564`, and target phone `2348144951254`.
- **Result/expectation:** No `[STATUS]` or `from=status@broadcast tag=message` event for the posted status exists. Only two generated read receipts are present: `AC02436AB28C1C70585DA0DCDA9DE542` (`stdout:3905-3906`) with `recipient=86445058424843@lid`, and `AC9424636B752B2C890F62B16B52F6BA` (`stdout:4399-4400`) with `recipient=224712873504994@lid`; both have `error=` empty and `participant=97947316420818@lid`, not the target. No target LID/phone appears anywhere in the log.
- **Files touched:** `opencode.md` only (journal); logs inspected only.
- **Blockers/notes:** Bot is online and command handling works, but it did not receive the posted status as a `message` upsert. Likely cause to verify outside code: target status privacy/visibility does not include the bot number, target posted from a different account, or delivery is pending. Current auto-status fix cannot be validated until a real status stanza is delivered.
- **Next:** Ask user to confirm which number posted and that the bot number `2348126159499` can view it; then repost while bot is online and re-check exact status stanzas.

### 2026-12-01 18:52 — PRE — Research how other WhatsApp bots implement status view/like
- **Phase/task:** Read-only research of existing bot implementations for status viewing and green-heart likes
- **What:** Compare other Baileys-based WhatsApp bots' status handlers, receipt/read keys, reaction keys, `statusJidList`, and ACK handling; correlate with new local logs showing a status from `1357327151301@lid` / `2348030653384@s.whatsapp.net` where view/like were sent but the server replied `retry` then `inactive`.
- **Result/expectation:** Concrete implementation patterns and evidence for whether the current code is wrong, incomplete, or blocked by server/account conditions. No source changes unless findings justify them.
- **Files touched:** `opencode.md` only (journal), plus external/reference reads.
- **Blockers/notes:** Research only; exact local failure logs take priority over generic examples. Do not log secrets.
- **Next:** Search public repos/docs, inspect local send/receipt path, then summarize actionable differences and next validation step.

### 2026-12-01 19:02 — POST — Research how other WhatsApp bots implement status view/like
- **Phase/task:** Read-only research of existing bot implementations for status viewing and green-heart likes
- **What:** Inspected `queen-senaya@1.0.1` tarball source, Baileys issues `#1029`, `#2790`, `#2794`, `#2931`, PR `#2841`, `Ramznotdev/ramzsukabail`, `Rasya25/ReadSw`, and a Raganork-MD auto-status gist; inspected local `@lordmega/baileys` `messages-send.js` and `messages-recv.js`.
- **Result/expectation:** The high-signal pattern is `queen-senaya`:
  - `lib/QueenSenaya/index.js:7-89` sends the reaction via `relayMessage('status@broadcast', { reactionMessage: ... }, { statusJidList: [participantLid, botLidJid] })`, then a second PN attempt `[participantPn, botPnJid]`; it normalizes bot JIDs to **bare user LIDs/PNs** (strips `:device`).
  - `lib/Socket/messages-send.js:566-598` filters `statusJidList` to the same address family as `reactionMessage.key.participant` and infers `groupAddressingMode` (`lid` unless every participant is PN); local `@lordmega` does neither.
  - Other bots use the same core recipe: `statusJidList: [message.key.participant, conn.user.id]` (issue `#1029`), `statusJidList: [message.key.participant]` (`Ramznotdev`), or a direct-sender fallback after status-broadcast failure (gist).
  - Upstream PR `#2841` explicitly warns not to force `addressing_mode='lid'`; it resolves PN recipients to LID before device lookup and avoids mixed PN/LID lists. Issue `#2794` still documents `ack error=479` for unresolved LID-migrated recipients.
  - Concrete local mismatch: `getUSyncDevices()` treats an explicit `:device` suffix as a fixed device (`@lordmega/.../messages-send.js:157-164`). Local `processAutoStatus` builds `statusJidList` from `conn.user.lid`/`conn.user.id`, which are `97947316420818:28@lid` and `2348126159499:28@s.whatsapp.net`. So the list contains `97947316420818:28@lid` instead of the bare `97947316420818@lid` used by working examples. That can explain the observed `retry` back to our own LID.
  - New local log evidence from `runtime-status-test.stdout.log:16315-16523`: a real media status from `1357327151301@lid` / `2348030653384@s.whatsapp.net` at `18:45:26`; view was sent as PN and received a `type=read` ack at `18:45:31`; green-heart was sent at `18:45:33`, then got `class=message` ack, `type=retry participant=97947316420818@lid`, and `type=inactive participant=1357327151301@lid` by `18:45:34`.
- **Files touched:** `opencode.md` only (journal); external package extracted under `C:\Users\HP\AppData\Local\Temp\opencode\status-research\queen-senaya\package`; no project source/package changes.
- **Blockers/notes:** The `queen-senaya` README claims it fixes `ACK Error 400`; local log shows `retry`/`inactive`, so it is evidence of the pattern, not proof for this account. `sendMessage` still resolves before server ack, so a fallback cannot rely on catch alone.
- **Next:** Normalize every status JID to bare user (`jidNormalizedUser`) before building `statusJidList`/keys, keep lists single-family (LID by default), log the raw-vs-normalized device-suffix change, then restart and retest with a real status.

### 2026-12-01 19:04 — PRE — Normalize status JIDs and retest live status like
- **Phase/task:** Apply research-backed status JID normalization and run local test
- **What:** Patch `src/bot.js` so status LID/PN and the bot's own LID/PN are normalized with `jidNormalizedUser` before building `statusJidList`, read keys, and reaction keys; keep the list single-family; add exact diagnostics for device-suffix stripping. Then syntax-check, restart the local bot, and verify a live status produces normalized `[STATUS]` logs and server ack behavior.
- **Result/expectation:** `like.prepare` shows bare `@lid` entries (no `:28`), no mixed PN/LID list, and a real status can be tested against server `[STATUS-ACK]` lines.
- **Files touched:** `opencode.md`, `src/bot.js`, local runtime logs.
- **Blockers/notes:** Live status from the target still requires the target account to post something visible to the bot; server acceptance remains platform-dependent.
- **Next:** Patch, `node --check`, restart, then ask for a target status post if no live status arrives.

### 2026-12-01 19:10 - POST - Restart after status JID normalization
- **Phase/task:** Restart local bot and validate live status like
- **What:** Stopped old server, started new node process logging to `runtime-status-normalize.stdout.log`. New log shows `[SRV] auto-start 2348126159499`, `[TRACE] auth.file folder=C:\cypher-md-main\auth_info\2348126159499`, `pair-device` IQ, then `[CONN] closed reason=408 err=QR refs attempts ended`, `[TRACE] bot.close phone=2348126159499 reason=408 registered=false me=none`, and a reconnect loop.
- **Result/expectation:** Bot is not connected. `auth_info/2348126159499/creds.json` is 0 bytes (LastWriteTime 19:00:21); no other `creds.json` exists in the project. Runtime therefore has no registered session and cannot receive statuses.
- **Files touched:** `opencode.md` only; server restarted, no source changes in this step.
- **Blockers/notes:** Session is lost; zero-length creds likely left by stopping the old process during a write. Re-pair is required before status validation. The earlier 18:38 POST is stale: `runtime-status-test.stdout.log:15570-15571` does contain the target LID receipt.
- **Next:** Re-pair `2348126159499` via dashboard, then restart status validation.

### 2026-12-01 19:24 - POST - Restart server and issue pairing code
- **Phase/task:** Restore bot after lost session
- **What:** Started 
ode src/server.js as PID 34780 with logs untime-bot-restart.stdout.log / .stderr.log. Server reached [SRV] listening on 0.0.0.0:10000; frontend connected; request-code for 2348126159499 reached [TRACE] pair.start, [TRACE] pair.auth registered=false me=none, [TRACE] pair.identity, [BAILEYS-IDENTITY] node=registration, and [PAIR] code / [TRACE] pair.code.
- **Result/expectation:** Pairing code issued; [TRACE] pair.creds registered=false me=2348126159499@s.whatsapp.net means creds now carry the phone JID but still await the user's code entry.
- **Files touched:** opencode.md only; runtime logs untime-bot-restart.*.log.
- **Blockers/notes:** Pairing code is short-lived; it is intentionally not persisted in this journal. llowed_numbers.json was empty before the request, so the dashboard request is the source of the pairing attempt.
- **Next:** User enters the code on WhatsApp; then verify [CONN] open / [TRACE] bot.open and resume status view/like testing.

### 2026-12-01 19:31 - POST - Verify bot activity during heavy history sync
- **Phase/task:** Check whether bot is active or stuck while .ping is slow
- **What:** Inspected untime-bot-restart.stdout.log and process stats. Bot is connected: [CONN] ?? 2348126159499 ready - listening for commands, [TRACE] bot.open phone=2348126159499 user=2348126159499:29@s.whatsapp.net lid=97947316420818:29@lid. .ping executed and succeeded four times: 7701ms (lines 102-115), 24ms (134-137), 264ms (194-197), 21ms (4174-4180). No newer [CMD] ping appears after line 4174. Heavy sync still running: syncType=3 chunkOrder 1-21 by 19:31:23, roughly 105k history messages, plus 9,474 [REACT] source=stored lines. Process CPU ~146s, working set ~386MB.
- **Result/expectation:** Command path is functional and fast when it runs; the missing pong is likely queued behind the ongoing history sync rather than a dead handler. Sync is genuinely heavy.
- **Files touched:** opencode.md only; read-only log/process inspection.
- **Blockers/notes:** messaging-history.set at src/bot.js:2479 awaits ingestStoredReactions for every history message; ememberReaction at src/bot.js:568 calls getGroupMeta and uildReactionAliasMap per reaction and logs each stored reaction. This is the main overhead.
- **Next:** If responsiveness matters more than per-reaction history detail, batch/cache reaction alias maps, suppress per-reaction stored logs, or defer stored-reaction ingest until after initial sync.

### 2026-12-01 19:39 - PRE - Minimize history sync
- **Phase/task:** Reduce/eliminate WhatsApp history sync while preserving bot connectivity
- **What:** About to edit src/bot.js and src/pair.js makeWASocket configs with syncFullHistory=false and shouldSyncHistoryMessage allowlisting only INITIAL_BOOTSTRAP and PUSH_NAME.
- **Result/expectation:** Expect RECENT syncType=3 chunks and stored-reaction flood to stop, Online transition immediately, and commands remain responsive.
- **Files touched:** src/bot.js, src/pair.js, opencode.md.
- **Blockers/notes:** Baileys warns disabling all sync prevents initial LID mappings; keep INITIAL_BOOTSTRAP/PUSH_NAME to avoid that instability. Do not edit node_modules.
- **Next:** Apply edits, node --check, restart, verify logs.

### 2026-12-01 19:50 - POST - Eliminate RECENT/FULL history sync
- **Phase/task:** Reduce/eliminate WhatsApp history sync while preserving connectivity and status handling
- **What:** Added syncFullHistory: false and shouldSyncHistoryMessage allowlisting only INITIAL_BOOTSTRAP + PUSH_NAME in src/bot.js and src/pair.js. Restored llowed_numbers.json to 2348126159499/
ormal because it was empty despite the connected session, then restarted server as PID 37308 with untime-sync-fix.stdout.log / .stderr.log.
- **Result/expectation:** Bot auto-started and reached [CONN] 2348126159499 ready at log line 38. .ping finished in 11ms and 8ms (lines 139-140, 159-160). Counts in the new log: source=stored=0, [SYNC] set=0, history notification=0; no RECENT/FULL chunk processing. Live messages and reactions still process normally.
- **Status validation:** A live status from 147940651864218@lid / 2349054770778@s.whatsapp.net (A5CDD2EAC4B0333E788C1AC54412E2EF) was viewed with a read ack; green heart sent as 3EB0968071CD7981654A2C, got class=message ack and status sender receipts at lines 54-68. This validates the JID-normalized like path on a fresh live status.
- **Files touched:** src/bot.js, src/pair.js, llowed_numbers.json, opencode.md; new runtime logs untime-sync-fix.*.log.
- **Blockers/notes:** pair.js sync settings are not yet exercised by a fresh pairing. Auth folder still contains ~42k LID mapping files from earlier sync; no cleanup done. Live busy-group traffic still shows some ecvLag, but command latency is fast. 
ode --check and git diff --check passed; only Git CRLF warning for src/pair.js.
- **Next:** Monitor reconnect behavior for missing LID mappings; optionally test a fresh pairing; continue live status/target validation as needed.

### 2026-12-01 20:00 - POST - Recheck auto status view/like after user report
- **Phase/task:** Diagnose user report that `.autostatusview` / `.autostatuslike` still did not work
- **What:** Inspected runtime-sync-fix.stdout.log and persisted vv_data_2348126159499.json. Flags remain autoStatusView=true and autoStatusLike=true. Two live statuses from 147940651864218@lid / 2349054770778@s.whatsapp.net were processed: media A5CDD2EAC4B0333E788C1AC54412E2EF at lines 48-68, and text A5B45C5AD81F9C33027BD2E504F53F0F at lines 714-732. For the text status: view.prepare addressMode=pn participant=2349054770778@s.whatsapp.net; read ack at lines 719-720; like.prepare addressMode=lid participant=147940651864218@lid with jidList=147940651864218@lid,97947316420818@lid; sentId=3EB03CDAA883B663B43FDD; class=message ack at lines 725-726; status sender receipt from 147940651864218@lid at lines 731-732. No [STATUS] stanza exists for target 14740965310564 / 2348144951254.
- **Result/expectation:** Bot-side auto view/like is executing and server receives the view and reaction for 2349054770778. Need user confirmation of which number posted the test status and what the sender UI shows; if the test was from 2349054770778, the remaining issue is UI visibility/acceptance rather than missing handler execution.
- **Files touched:** opencode.md only; read-only log/state inspection.
- **Blockers/notes:** Cannot distinguish own-status expectation (fromMe is skipped by design), status privacy/visibility to bot, or reaction/read addressing mismatch without knowing the posting number and observed UI.
- **Next:** Ask user which account posted and whether viewers/reactions are missing; if UI still missing for 2349054770778, A/B test STATUS_READ_ADDRESS=lid and STATUS_REACT_KEY_ADDRESS=pn/jidList=pn or both.
- **User clarification:** Test status was posted from 2348144951254; on that phone there is no bot viewer and no green heart.
- **Exact log check:** No occurrence of 2348144951254 or 14740965310564 in runtime-sync-fix.stdout.log. Only status message stanzas are from 147940651864218@lid / 2349054770778@s.whatsapp.net at lines 35 and 714. Therefore the target status never reached the bot socket; the handler had nothing to process.
- **Diagnosis:** Delivery/privacy issue on the poster side or a status posted before this bot session could receive it, not an auto view/like execution failure. Auto view/like is still working for 2349054770778 statuses (read ack lines 719-720, reaction ack lines 725-726, sender receipt lines 731-732).
- **Next:** Have 2348144951254 verify WhatsApp Settings > Privacy > Status includes 2348126159499 (save bot as contact for My contacts, or add to Only share with/Close friends), confirm bot is not blocked, then post a fresh status while bot PID 37308 is online; re-check for [STATUS] event=incoming for 14740965310564.

### 2026-12-01 20:05 - PRE - Prioritize status reaction and add exact timing
- **Phase/task:** Make auto status green-heart react as early as possible after a status reaches the bot
- **What:** About to refactor processAutoStatus in src/bot.js so the status reaction is initiated before readMessages instead of awaiting the read ack first; run view and reaction concurrently and log exact durationMs/sinceIncomingMs for prepare/resolved/failed events.
- **Result/expectation:** Green heart dispatch should start immediately on status receipt; view receipt still runs in parallel. New logs will show reaction call latency separately from WhatsApp delivery lag.
- **Files touched:** src/bot.js, opencode.md.
- **Blockers/notes:** The previously measured ~3.5s is receive lag before the bot gets the stanza and cannot be removed by this change; this only removes any handler-side wait for the read ack.
- **Next:** Patch, node --check, restart server, then validate with a live status and inspect timing logs.

### 2026-12-01 20:20 - PRE - Add scheduled auto-update status posting
- **Phase/task:** Implement owner-managed scheduled WhatsApp status posts (image or text) every 24h
- **What:** About to add per-session autoUpdateStatus state (enabled, intervalMs, nextAt, index, items), media files under status_media/<phone>/, auto-capture of owner images captioned "auto update status", text items via command, status post scheduler with statusJidList audience from known contacts, and `.autoupdatestatus` commands (on/off/every/add/list/remove/clear/post/status). Extend load/save persistence and help menu.
- **Result/expectation:** Owner can tag an image with "auto update status" or use `.aus add <text>`, then enable; bot posts one item to status every 24h, rotating through saved items, with exact [AUS] logs. First post after enable is immediate; manual `.aus post` forces the next item.
- **Files touched:** src/bot.js, opencode.md; runtime media folder status_media/.
- **Blockers/notes:** Audience is limited to known PN contacts from lidToPhone plus monitored/AI targets because Baileys has no contact-store API here. Status posting is server/privacy dependent. File-backed media works for local/file storage; Redis/Postgres backends would not persist media files. Reaction latency patch remains unvalidated live.
- **Next:** Patch code, node --check, restart, test add/list/enable/manual post, then append POST.

### 2026-12-01 21:25 - POST - Scheduled auto-update status implementation
- **Phase/task:** Finish scheduled auto-update status posting and load it into the running bot
- **What:** Added per-session `autoUpdateStatus` to `createSessionState`, load normalization, and `saveSessionData`; added scheduler startup on `[CONN] ready` and timer cleanup in `cleanupSocket`; added owner-only auto-capture for images or text containing "auto update status"; added `.autoupdatestatus` / `.aus` with `on|off|every <hours>|add <text>|add (reply to image/text)|list|remove|clear|post|status`; added menu/help entries. Fixed status audience to use full `@s.whatsapp.net` JIDs because `getUSyncDevices` calls `jidDecode` and bare numbers would be skipped. Added 700-char text and 1024-char caption caps.
- **Result/expectation:** `node --check src/bot.js` and `git diff --check` passed. Restarted as cmd PID 36748 / node PID 28268 with `runtime-autoupdate2.stdout.log` / `.stderr.log`; log shows `[CONN] ready` and `[AUS] scheduler.start phone=2348126159499`. No auto-update item or command has been exercised yet, so no status post has been sent.
- **Files touched:** `src/bot.js`, `opencode.md`; media will be stored in `status_media/<phone>/`.
- **Blockers/notes:** Runtime test needs owner to send `.aus status`, `.aus add <text>`, tag an image with "auto update status", then `.aus list` and `.aus post`. Audience only includes known PN contacts plus monitored/AI targets; file media is local-storage only. Reaction-speed patch still needs a fresh live status to validate timing.
- **Next:** Owner test commands and image capture; inspect `[AUS]` logs; then validate faster reaction on a fresh status from 2349054770778 and retest target 2348144951254 after its status privacy is fixed.

### 2026-12-01 21:35 - POST - User corrected target number
- **Phase/task:** Correct the status-target test account
- **What:** User says `2348144951254` was not theirs and their own number is `23498144951254`. Searches found no occurrence of `23498144951254`, `2349814495125`, or `98144951254` in logs or `vv_data*.json`. The old target did appear once in `runtime-status-test.stdout.log:15570` as a status read receipt to `14740965310564@lid` (`id=A596A6F7493CFBF3F813E05C7DE0FFB2`), so the earlier "never delivered" conclusion was specific to `runtime-sync-fix.stdout.log`, not all history.
- **Result/expectation:** Old target is irrelevant. New target needs exact digits and a fresh status before view/like can be validated.
- **Files touched:** `opencode.md` only.
- **Blockers/notes:** `23498144951254` is 14 digits; Nigerian +234 numbers are typically 13 digits, so this looks like it may have an extra digit. Need confirmation of the exact WhatsApp number before matching LID/JID.
- **Next:** Confirm exact digits, ensure the bot `2348126159499` is allowed to see that account's status, post a fresh status, then inspect `[STATUS] event=incoming` and read/reaction acks.

### 2026-12-01 21:40 - POST - Correct target to 2348244952354
- **Phase/task:** Correct the status-target test account again
- **What:** User confirmed their number is `2348244952354`; the earlier `23498144951254` was wrong. User also clarified `2349054770778` / `147940651864218@lid` - the only status sender with confirmed read and green-heart acks - is not theirs.
- **Searches:** Zero occurrences of `2348244952354` in all `*.log` files and `vv_data*.json`. The validated statuses remain from `2349054770778` only.
- **Implication:** Auto view/like is global, not per-number: it processed a status WhatsApp actually delivered, but no status from `2348244952354` has reached the bot. The feature itself is working; the user's status is still not being delivered.
- **Next:** User should post a fresh status from `2348244952354` with status privacy including `2348126159499`; then inspect `[STATUS] event=incoming`, read/reaction acks, and the new LID mapping. If the user wants the bot to react only to their own status, add an allowlist filter for `2348244952354`.

### 2026-12-01 21:55 - POST - User requested full bot reset
- **Phase/task:** Clear all bot session/auth state so the user can restart and re-pair
- **What:** Stopped node PID 33576 / cmd PID 21592. Removed `auth_info`, `vv_data.json`, `vv_data_2348126159499.json`, and the restored temp backup `C:\Users\HP\AppData\Local\Temp\opencode\auth-backup-syncfix-20261201-194204`. Reset `allowed_numbers.json` to `[]`. No `status_media` existed.
- **Result:** Verified: `auth_info` missing, both `vv_data*.json` missing, temp backup missing, `allowed_numbers.json=[]`, zero node processes. Runtime logs were intentionally preserved.
- **Files touched:** `allowed_numbers.json`, `opencode.md`; deleted auth/state files.
- **Next:** User restarts the bot and pairs fresh. No old session or backup should restore automatically.

### 2026-12-01 22:10 - POST - Fix AUS auto-capture matching bot's own messages
- **Phase/task:** Stop auto-update status from saving the bot's own help/status replies
- **What:** Added `!msg.key.fromMe` to the auto-capture condition in `src/bot.js`, so only incoming owner messages can auto-save. Cleared the two bogus `autoUpdateStatus` items (help image + `.aus status` reply), deleted the help image `1796158728490_mo392c.jpg`, and reset `items=0`, `nextAt=0`, `lastAt=0`, `lastError=''`.
- **Result:** `node --check` and `git diff --check` passed. Restarted as cmd PID 27068 / node PID 33248 with `runtime-fixaus.stdout.log`; log shows `[CONN] ready` line 62 and `[AUS] scheduler.start` line 63. Current state: `enabled=false`, `items=0`.
- **Files touched:** `src/bot.js`, `vv_data_2348126159499.json`, `opencode.md`; deleted the bogus help image.
- **Blockers/notes:** One orphan image remains at `status_media/2348126159499/1796158941355_2z78lk.jpg` (58,881 bytes, created 22:02) and is not in `items`; left in place because it may be the user's intended status image.
- **Next:** Have owner re-add intended image/text, then `.aus list` and `.aus on`; inspect `[AUS]` logs to confirm only genuine owner messages are saved.

### 2026-12-01 22:15 - POST - Clear all AUS state and media
- **Phase/task:** Delete everything under auto-update status at user request
- **What:** Stopped node PID 33248 / cmd PID 27068, reset `autoUpdateStatus` to `{enabled:false, intervalMs:86400000, nextAt:0, index:0, lastAt:0, lastError:'', items:[]}`, and removed the entire `status_media` directory.
- **Result:** Verified `enabled=False`, `items=0`, `intervalMs=86400000`, `status_media` removed. Restarted as cmd PID 37176 / node PID 34072 with `runtime-ausclear.stdout.log`; `[CONN] ready` line 44, `[AUS] scheduler.start` line 45, stderr empty.
- **Files touched:** `vv_data_2348126159499.json`, `opencode.md`; deleted `status_media/`.
- **Next:** AUS is empty and off; owner can add new items when ready.

### 2026-12-02 09:00 - POST - Health recovery, custom pairing code, and LID status audience fix
- **Phase/task:** Make stale-session recovery visible/actionable, allow custom pairing code, and fix scheduled status posting for a LID-migrated account
- **What:** Added health watchdog/recovery in `src/bot.js`: frame age, pending upsert IDs, notify/command ages, closed-session warning counts, one soft reconnect, persistent stale -> `needsRepair`, WhatsApp repair notification, and `.ping`/command recovery. Added `runHealthProbe` 30s TEST flow and `healthSummary`/`shutdownConnections` exports. Added dashboard `STALE`/`REPAIR` states, `RE-LINK` and `TEST` actions, plus `repair-number` and `health-test` socket handlers. Added a single-instance `runtime.lock`, graceful SIGINT/SIGTERM shutdown, and shared `startPairingSession` in `src/server.js`. Added custom pairing code `CYPHERMD` in `src/pair.js` via `conn.requestPairingCode(phoneNumber, CUSTOM_PAIRING_CODE)`, env override `CYPHER_PAIRING_CODE`. Fixed AUS status posting: resolve PN recipients to LID with `signalRepository.lidMapping.getLIDsForPNs`, include the sender's LID, stop forcing `addressing_mode: 'pn'`, and add persisted `.aus audience add|remove|list|clear`. Seeded AUS audience with `2348144951254@s.whatsapp.net` and `29193530286143@lid`.
- **Result/expectation:** `node --check src/bot.js`, `node --check src/server.js`, `node --check src/pair.js`, state JSON parse, and `git diff --check` passed. Fresh re-pair restored live commands. Custom code logged as `[PAIR] code: CYPHERMD`. AUS now succeeds: `runtime-health8.stdout.log` line 175 `audience.resolve pnCount=3 mapped=2 resolved=3 skipped=1`, line 176 `post.start ... audience=3`, line 183 `[STATUS-ACK] ... error=`, line 184 `[AUS] post.ok ... ack=ok`, sender/read receipts at lines 186 and 198. User confirmed the status posted and is visible.
- **Files touched:** `src/bot.js`, `src/server.js`, `src/pair.js`, `public/index.html`, `vv_data_2348126159499.json`, `opencode.md`; runtime logs `runtime-health5.*`, `runtime-health6.*`, `runtime-health7.*`, `runtime-health8.*`.
- **Blockers/notes:** `lidToPhone` still contributes a synthetic `97947316420818@s.whatsapp.net` entry, which is skipped harmlessly; own LID resolves correctly. Current runtime is node PID `800` with `runtime-health8.stdout.log`, creds `2348126159499:32`. `.aus` posts on the bot account `2348126159499`, not the operator's personal account. Health TEST is the only way to catch a zero-frame stale session. Environment remains PowerShell 5.1 with `rg` unavailable.
- **Next:** Use `.aus audience list` to manage recipients; validate a scheduled (timer) post if needed; continue monitoring health logs for false stale/recovery loops.

### 2026-12-04 - PRE - Auto contact refresh + AUS 1000 cap + .contacts visibility
- **Phase/task:** Build automatic full-contact re-sync (PDO CONTACT_REFRESH_REQUEST type 14) on connect, cap AUS statusJidList at 1000, and add a .contacts visibility command.
- **Plan:** constants (AUS_MAX_AUDIENCE=1000, refresh type 14, 24h window); ensureContactRefresh; equestContactRefresh(conn,state,reason) with guards + 25s single retry + [CONTACTS] logs; auto-call on connection==='open'; cap resolved audience before send with [AUS] audience.cap; .contacts/.aus refresh; menu/help entry; persist/load contactRefresh.
- **Diagnostics rule:** log exact error text via errText, no secrets.
- **Verify:** 
ode --check src/bot.js, git diff --check, lock-aware restart, check [CONTACTS]/[AUS] audience.cap logs.
- **Files:** src/bot.js, opencode.md.


### 2026-12-04 - POST - Auto contact refresh + AUS 1000 cap + .contacts visibility
- **Phase/task:** Built background contact re-sync on connect, capped AUS audience, added contact visibility command.
- **What:** Added AUS_MAX_AUDIENCE=1000, CONTACT_REFRESH_REQUEST_TYPE=14, 24h window, 20s auto delay, 8s send timeout, 25s retry. Added ensureContactRefresh, equestContactRefresh (guards: at-cap skip, 24h window for auto, 60s manual cooldown, busy flag, single retry, errText logging), scheduleContactRefresh (timer, manual overrides pending auto). Auto-called scheduleContactRefresh(conn, conn.state, 'auto', 20000) on connection==='open' after AUS scheduler. Capped resolved statusJidList at 1000 in postAutoUpdateStatus with [AUS] audience.cap/limit logs. Added .contacts [refresh] (aliases contact,syncedcontacts) and .aus refresh|contacts; both reply then run in background. Menu (PROTECTION & STATUS) + COMMAND_HELP updated. Persist/load contactRefresh {lastRequestAt,lastBefore,lastReason,lastAdded} in v_data_*.json.
- **Result:** 
ode --check src/bot.js OK; git diff --check only CRLF warnings. Restarted as node PID 20712 (untime-contacts.stdout.log, stderr empty). Logs: [CONTACTS] refresh.scheduled ... total=33, [CONTACTS] refresh.request type=14 reason=auto before=33, [CONTACTS] refresh.done before=33 after=34 added=1; state now knownContacts=34, contactRefresh persisted. Frames/health stayed active (state=active, iq results every 15s) → sync did not block commands. safe non-blocking: callers never await send; 8s race timeout; retry timer unref'd.
- **Files touched:** src/bot.js, v_data_2348126159499.json, opencode.md; runtime log untime-contacts.*.
- **Blockers/notes:** Test .contacts and .aus from WhatsApp to confirm output wording; type 14 growth depends on primary phone honoring the request (it did: +1). Full address-book enumeration still unavailable via Baileys API.
- **Next:** Verify large-audience cap with a real .aus post if contacts exceed 1000; continue .help/.menu/welcome rewrite.


## 2026-12-04 08:28 - Canonical contact dedupe + state-save hardening
- **PRE:** .contacts showed 6525 while user has ~4210 real contacts; suspected PN (@s.whatsapp.net) and LID (@lid) duplicates. On inspection, vv_data_2348126159499.json was **0 bytes** (mtime 08:08:23) because force-kill interrupted non-atomic saveBotState; load reported 'no persisted state'. Dashboard had also issued unpair, so auth_info is empty (session unpaired, not by assistant). Status media files survive in status_media/2348126159499/ (3 jpgs), but AUS items list/settings were lost with state.
- **Change 1:** storage.js saveBotState now writes v_data_<phone>.json.tmp then renameSync over target (atomic) so a kill cannot leave a truncated state file.
- **Change 2:** bot.js added canonicalContactPeople(state)/countKnownPeople(state): merges PN+LID via bidirectional lidToPhone; PN is canonical key, mapped LIDs attach to PN, unmapped LIDs counted as lid-only.
- **Wired:** buildAutoUpdateStatusAudience adds one entry per person (lid||pn) and logs people=/rawIds=; .contacts shows 'N people', 'Raw IDs stored', 'LID-only'; .aus summary/list use people count; requestContactRefresh uses people count for cap/window/before/after, logs rawIds too.
- **Verify:** node --check bot.js/storage.js OK; git diff --check only CRLF warnings. Restarted: old 16860 stopped, new PID 20340, lock=20340, no auto-start (auth empty, awaiting pair).
- **Realistic limit:** merge collapses duplicate IDs (6525 -> ~unique PNs) but cannot force the phone address-book count (4210); leftover are WhatsApp-known/group people not in the phone address book. Strict address-book-only filtering would need a source filter (history.contacts vs contacts.upsert) � not yet proven.
- **Next:** user re-pairs; then check .contacts (people vs raw vs lid-only) and [AUS] audience.build people=/rawIds=; if still too high, decide on address-book-only ingestion.


## 2026-12-04 08:46 - AUS uncapped + real auth-key caching fix
- **Request:** owner wants AUS audience = all contacts, no 1000 cap (big business contact lists).
- **Cap removed:** AUS_MAX_AUDIENCE now defaults to Infinity unless env AUS_MAX_AUDIENCE is a positive number; AUS_MAX_LABEL='none'. Cap slice only applies when finite; .contacts/.aus text shows 'none - all contacts included'. AUS_SEND_TIMEOUT_MS default raised to 300000.
- **Root cause of prior EMFILE found:** storage.useAuthState called async useMultiFileAuthState WITHOUT await, so result.state.keys was undefined and makeCacheableSignalKeyStore never wrapped the file store. Fixed to 'await useMultiFileAuthState(authFolder)' and wrap keys; verified log '[TRACE] auth.keys cacheable=on'. This should stop the per-recipient signal-session file reads that exhausted handles on ~6k audience.
- **Contact math (state raw=9830):** pn=5208, lid=4622, local lidToPhone mappings only 39, canonical people=9808, lidOnly=4583. So most LID/PN pairs are not locally linked; server resolve (getLIDsForPNs) is what dedupes (~6194 unique LIDs in prior all-contacts run). Canonical merge alone cannot reach the phone address-book count (~4210); knownContacts includes chat/group people beyond the address book.
- **State:** AUS items list is EMPTY now (lost in the earlier 0-byte wipe). status_media/2348126159499 still has 3 jpgs (1796200499860_oou9an.jpg, 1796200576068_m7vcmh.jpg, 1796367919523_w0qnss.jpg); user must re-add items with .aus add.
- **Runtime:** restarted 5720 (lock=5720), cacheable=on, loaded 9246 contacts, [CONN] ready, health active, handles ~284.
- **Next:** user runs .aus post with all contacts; watch handles/EMFILE/health; if fanout still stalls, add send throttling or per-batch device resolution.


## 2026-12-04 08:57 - Handle ramp on 9906-audience post; batched file key store
- **Observed (runtime-allaus2, PID 5720):** .aus post audience=9906 resolved=9906 limit=none -> no post.ok; handles ramped 282 -> 1798 -> 4931 -> 8471 over ~50s, then [HEALTH] state=stale staleReason=message-frame-without-upsert. Process still alive when stopped (handles had fallen to 885).
- **Root cause:** @lordmega use-multi-file-auth-state keys.set/get use Promise.all over all ids; with cacheable wrapper the store.set still receives the whole batch and opens thousands of writeFile handles at once. Cacheable alone did not cap write concurrency.
- **Fix:** src/storage.js makeBatchedFileKeyStore(keys, 40) chunks get/set (and forwards clear), wrapped by makeCacheableSignalKeyStore. Log '[TRACE] auth.keys cacheable=on batch=40'.
- **Verified:** node --check OK; smoke get/set OK; restart PID 7152 (lock=7152), batch=40, loaded 12073 raw contacts, health active, handles 280.
- **Next:** owner retries .aus post; watch handles/EMFILE/health; if still ramps, throttle USync device fetch or lower batch size. Raw contacts keep growing past 12k during history sync.


## 2026-12-04 - Remove MEGA-BAILEYS channel annotation + named status revoke
- **Issue A:** user saw "View channel" when tapping their posted status images, opening MEGA-BAILEYS' own channel. Found hardcoded cause in node_modules/@lordmega/baileys/lib/Utils/messages.js: mediaAnnotation const carries newsletterJid `120363427176654579@newsletter`, name `MEGA-BAILEYS`, accessibilityText `@MEGA-BAILEYS`; prepareWAMessageMedia unconditionally did `uploadData.annotations = mediaAnnotation` for image/video. Removed that assignment. Needs bot restart; already-posted statuses keep the annotation until revoked/expired. Re-apply after `npm update @lordmega/baileys`.
- **Issue B:** statuses posted by the linked device stayed visible for contacts after the user deleted them in the phone UI. Root cause: phone can't revoke a status owned by the companion/bot; it survives until 24h expiry. Implemented bot-side revoke.
- **Feature:** `.aus post [item] [name]` now stores the posted status key under a user-chosen name (duplicate active names rejected; auto-name if omitted). `.aus list` shows saved items AND posted statuses; `.aus posted` lists posted only. `.aus revoke <name>` sends `conn.sendMessage('status@broadcast', { delete: key })` (Baileys edit='7' fromMe) and removes the entry but keeps the saved item. Posted keys persist in state `autoUpdateStatus.posted` (cap 50). Late-resolving sends after the 300s race register via `[AUS] post.late-registered` so they are revocable.
- **Files:** src/bot.js (helpers normalizePostedStatusName/defaultPostedStatusName/findPostedStatus/uniquePostedStatusName/registerPostedStatus; ensureAutoUpdateStatus.posted; postAutoUpdateStatus requestedName + late-register; load/save posted; .aus handler revoke/posted/list/post; help text), AGENTS.md (patch + feature docs).
- **Verified:** `node --check src/bot.js` OK. Bot still unpaired (creds.json missing) so live post/revoke not yet tested.
- **Pre-update statuses:** they were never stored (send timed out before post.ok). Added `.aus revoke <name|status-id>` fallback: an argument matching 16-64 alphanumerics (no spaces) is treated as a raw status ID and revoked with synthetic key `{remoteJid:'status@broadcast', id, fromMe:true}`. Recovered all bot-posted status IDs from `tag=ack from=status@broadcast ... class=message` across runtime logs. Alive at 2026-12-04 ~10:30 local (24h rule): `3EB0CF44E9965BB7B50AC8` (08:51), `3EB042DAC87944332B95D7` (08:07), `3EB05FE2D7CDE8EC834A2A` (07:59), `3EB07D869C9BEFBDD22039` (07:51), `3EB0BC2887494BE7B5C0E4` (12/03 17:22), `3EB0C66529B7AC9E21E938` (17:20), `3EB0D71C74A1AADD8B6970` (17:18). Older IDs expired.
- **Restart:** stopped 7152, started PID 19592 (lock=19592, listening 0.0.0.0:10000, frontend connected, no stderr). New code + patched @lordmega module now loaded; bot still unpaired.
- **One-time revoke-all:** added `.aus revokeall [status-id...]`; it revokes all stored `cfg.posted` entries plus `LEGACY_AUS_STATUS_IDS` (the 7 alive pre-update IDs, skipped once older than `STATUS_TTL_MS`=24h) plus extra IDs passed. 400ms between sends; logs `[AUS] revokeall.start/.item.ok/.item.failed/.done`; removes stored entries on success, keeps items. Help/usage updated. Remove `LEGACY_AUS_STATUS_IDS` after the user confirms.
- **User re-paired during work:** creds.json exists; restarted again to PID 15784 (lock=15784); `[CONN] ready`, registered=true (me=2348126159499:44@s.whatsapp.net), 12093 contacts, scheduler started. The new revokeall code + annotation fix are live.
- **Revoke didn't delete:** `.aus revokeall` ran, sent all 7, logged `[AUS] revokeall.item.ok ok=7 failed=0`, but recipients still saw them. Cause: `sendMessage('status@broadcast', { delete: key })` was acked but had **no `statusJidList`**, so Baileys never ran `getUSyncDevices`/per-device encryption for the revoke (relayMessage only adds participants when statusJidList is present). It generated a new status-class message (`[MSG] type=append from=status@broadcast fromMe=true`) but no recipient got the revoke.
- **Fix:** added `resolveStatusRevokeAudience(conn,state)` (buildAutoUpdateStatusAudience + resolveAutoUpdateStatusAudience, cap by AUS_MAX_AUDIENCE); `.aus revoke` and `.aus revokeall` now pass `{ statusJidList: revokeAudience }` and reuse one resolved audience per command. Added logs `[AUS] revoke.prepare`, `revoke.audience`, `revoke.start`, `revoke.sent` (outer id, msg keys, protoType/protoId/protoParticipant), and `revokeall.audience` plus per-item proto fields.
- **Caveat:** old posts were made by older device ids (`:43` big, `:41` allaud/allaud2, `:40` health23) before re-pair to `:44`; the revoke key currently omits `participant` (legacy list has none). If full-audience revoke still doesn't remove them, next try is key.participant = original device PN or bare PN/LID. Otherwise old statuses are device-bound and expire by 24h.
- **Restart:** stopped 15784, started PID 9264 (lock=9264), connected registered=true me=:44, 12939 contacts.
- **Next:** run single `.aus revoke 3EB0CF44E9965BB7B50AC8` first; watch `[AUS] revoke.audience` and `revoke.sent`. If recipients lose it, run `.aus revokeall`.


## 2026-12-04 11:35 - Revoke cheap attempts failed; all-contacts post stalls pipeline
- **Revokeall (background, no audience):** 7 legacy IDs x 5 candidate keys = 35 sends, all `[AUS] revoke.try.ok`, but recipients still see the statuses. Confirms a delete without `statusJidList` is acked and never delivered.
- **Audience path aborted:** full audience resolved to **15,953 LIDs**; `sendMessage` with `statusJidList` ran >2.5 min, `getUSyncDevices` heavy, pipeline stalled. Killed to abort.
- **New post:** `.aus post 2 I no go church` sent to **15,967** recipients, took **181,749ms**, still succeeded: `[AUS] post.ok id=3EB0DA29224DF2B3EC220F name=I no go church`. During it, health saw `message-frame-without-upsert` (pending 13-16) and auto-restarted the connection (`[HEALTH] notify.sent ... restarting the connection`); stderr showed `getUSyncDevices -> Connection Closed` / `[FATAL] Connection Closed` and `[CMD] autoupdatestatus error: undefined`. Commands sent during that window were missed.
- **LID research:** knownContacts 17,510 = 5,211 PN + 12,299 LID; local lidToPhone 753; only 218 PN/LID pairs merged; 12,081 LID-only. Cause: `Utils/history.js` makes a contact from every conversation chat (logs: `[SYNC] set syncType=3 chats=301 contacts=301`), `ingestKnownContacts` only adds (ignores `isLatest`, never prunes), `normalizeKnownContactJid` drops `phoneNumber`/`lid`, and `history.lidPnMappings` + `lid-mapping.update` are ignored. Extra reach = historical chats, not saved contacts.
- **Restart:** stopped 15928, started PID 18240 (lock=18240), connected registered=true me=:44, 17514 contacts, no stderr.
- **Next:** commands now work again. Old revokes are likely unrevocable by the re-paired device (posted by :43/:41/:40) and expire by 24h; only remaining option is chunked background audience revoke (e.g. 500 recipients per send) or wait for expiry. Do not run full-audience sends in one call.


## 2026-12-04 11:50 - Store posting device + revoke before unpair; LID group mapping research
- **Storage bug found:** state `autoUpdateStatus.posted` entry for "I no go church" had `key={remoteJid,id,fromMe}` with **no participant**. `registerPostedStatus` only took `sent.key.participant`, which Baileys omitted for status sends. Fixed: `registerPostedStatus(cfg,name,item,sent,index,postingDevice)` now falls back to `conn.user.id` (creds.me.id) and stores `key.participant`.
- **Re-pair safety:** added `revokePostedStatusesBeforeUnpair(phoneNumber, timeoutMs=90000)` in bot.js; `cancelFormerSession` and the admin `/admin/api/unpair/:number` route call it before deleting auth, so the posting device revokes stored statuses while still connected. Exported via module.exports and imported in server.js.
- **Chunked revoke restored:** `resolveStatusRevokeAudience()` + `chunkArray()`; `runStatusRevokeJob` now uses chunked `statusJidList` (AUS_REVOKE_CHUNK_SIZE default 200) for stored/current posts, and cheap key variants for raw IDs. `.aus revokeall` no longer auto-includes LEGACY_AUS_STATUS_IDS (old tests left to expire). Logs `revoke.job.audience`, `revoke.chunk.ok/failed`.
- **LID research (user question):** Baileys DOES map group participant LIDs (`Socket/groups.js:26` group metadata, `Socket/messages-recv.js:667` participant notifications -> `signalRepository.lidMapping`). Our bot does not read that map for the audience; local `lidToPhone` is separate (753). But group senders are added to knownContacts via `Socket/chats.js:940` `contacts.update` (pushName) from the participant JID, so shared-group members who message can receive statuses. History conversations (one contact per chat) + no pruning remain the main source.
- **Device changed:** after restart, `me=2348126159499:45` (was :44). The existing "I no go church" status was posted by :44 and predates the pre-unpair hook; it will expire ~11:25 tomorrow rather than revoke.
- **Runtime:** stopped 18240, started PID 4304 (lock=4304), connected :45, registered=true, 17528 contacts, no stderr.
- **Next:** for a clean test, post a status with :45 and revoke it before any re-pair (or rely on pre-unpair revoke). Old test statuses expire.

## 2026-12-04 12:02 - CONFIRMED: chunked audience revoke deletes across re-pair
- User ran `.aus revoke I no go church` and the status **deleted**. Log: `[AUS] revoke.job.audience recipients=15971 chunks=80`, 80/80 `revoke.chunk.ok`, `revoke.job.done attempts=80 failed=0 ms=512167`.
- Key conclusion: the audience (`statusJidList`) is the requirement, not the posting-device participant. The status was posted by :44 and revoked from the re-paired :45 session successfully. Device change is not a blocker when the chunked audience is used.
- Cleanup: removed the stale `3EB0DA29224DF2B3EC220F` posted record from state (posted 1 -> 0) while stopped. Added auto-removal on successful chunked revoke (`[AUS] revoke.forget`) and `.aus forget <name|status-id>` for manual record cleanup. Updated help/usage.
- Runtime: stopped 4304 (after job done), edited state atomically, started PID 17824 (lock=17824), connected :45, 17530 contacts, no stderr, posted=0.
- Note: 16k audience at chunk=200 took ~8.5 min (512s). It runs in background; commands stayed responsive (health active). For faster revokes, raise AUS_REVOKE_CHUNK_SIZE or store the original audience per post.
- Old pre-feature statuses not stored are left to expire; `.aus revoke <raw-id>` still uses cheap key variants and may not reach recipients.

## 2026-12-04 12:30 - Top-level <status> patch (auto view/like)
- User: status manually visible on phone but bot did not auto view/like; earlier statuses from other numbers worked.
- Found @lordmega/messages-recv.js has no CB:status handler; bot frame logger omits status tag. Test number 2348144951254 delivers via top-level <status> (participant_pn=2348144951254), old contacts via CB:message from=status@broadcast.
- Patch: add ['status', handleMessage] to offline map; ws.on('CB:status') logs [STATUS-RECV] then processNode('status', ..., handleMessage). buildAckStanza already acks class=status.
- Verified: [STATUS-RECV] for 2348144951254 -> [STATUS] event=incoming -> view.call-resolved. autoStatusLike was false in state at that moment, so likes skipped; user needs .autostatuslike on.
- Restarted PID 20588 (lock=20588), log runtime-statusrecv.stdout.log. Re-apply patch after npm update @lordmega/baileys.

## 2026-12-04 13:00 - Auto channel follow on connect (both accounts)
- User wants every paired account to auto-follow the info channel and auto-join the info group; no user action. Bot = user's account, so newsletterFollow/groupAcceptInvite act on that account.
- Implemented scheduleInfoAutoJoin(conn, phoneNumber) after [CONN] ready: 10s delay, INFO_CHANNEL_JID (JID or channel link) -> resolveInfoChannelJid -> newsletterFollow; INFO_GROUP_INVITE -> groupAcceptInvite. Once per socket. Logs [INFO-JOIN].
- Channel link https://whatsapp.com/channel/0029VbA01pgK5cDNe59xFk0g resolved to 120363432982600401@newsletter; .env INFO_CHANNEL_JID set to that JID. Verified both accounts: [INFO-JOIN] phone=2348144951254 channel=ok, phone=2348126159499 channel=ok.
- MEX parser patch: metadata/follow response non-JSON binary (.z120363432982600401@newsletter...); mex.js now extracts /(\d{10,})@newsletter/ and returns {id}. Re-apply after npm update @lordmega/baileys.
- Runtime: stopped 9776, started PID 20428 (lock=20428); two accounts connected (2348126159499 normal :45, 2348144951254 business :75), no stderr.
- Pending: INFO_GROUP_INVITE group link from user; then both accounts auto-join on next connect.

## 2026-12-04 13:20 - .monitor all-media buffering + VV unwrap
- `.monitor` now buffers image/video/audio/document/sticker from monitored contacts; forwards only when the sender deletes the message. Normal images are not forwarded on arrival (user choice).
- View-once is unwrapped first via getViewOnceInner/monitorMediaNode (same as .vv / ???); on delete it sends the real media, with viewOnceCache fallback if the live buffer was missing.
- MONITOR_MEDIA_MAX_BYTES default 25MB; oversized media logs [MON] media.too-large and stores a text placeholder. Logs [MON] media.buffered / media.no-url / media.buffer.failed / delete.forward.failed.
- .vv and ??? already support image/video/audio (not documents/stickers); monitor VV fallback also handles image/video/audio.
- Runtime: stopped 20428, started PID 21352 (lock=21352); both accounts connected, no stderr.

## 2026-12-04 13:35 - Dedupe monitor view-once forwards
- Duplicate cause: monitor forwarded VV immediately, then the new delete path forwarded it again; duplicate arrival stanzas could also forward twice.
- Fix: state.monitorVvForwarded Map (id -> ts, 24h/5000 cap). Immediate VV forward marks the id before sending; a duplicate id logs [MON] VV duplicate suppressed. If both rvo and fallback fail, the mark is removed so the delete path can still send. On delete, if stored.isViewOnce and the id is marked, logs [MON] delete.forward.skipped reason=already-forwarded and skips the media.
- .vv / ??? explicit commands are unchanged (they send their own copy); only monitor duplicates are suppressed.
- Restart PID 1240 (lock=1240); connected 2348126159499, no stderr.

## 2026-12-04 13:42 - Monitor captions show source number
- All monitor-forwarded media now carries the monitored source: original caption first, then the monitor label.
- Deleted image/video/document: `<original caption>\n\n🔍 Deleted from <number>` (or `👁️ Deleted view-once from <number>`).
- Audio/sticker (no caption field): bot sends the text caption first, then the media.
- Immediate view-once: sends `👁️ Monitored view-once from <number>` plus the original caption text before conn.rvo, then the media.
- .vv / ??? captions unchanged.
- Restart PID 22288 (lock=22288); connected 2348126159499, no stderr.

## 2026-12-04 15:55 - Per-number SQLite contacts + caches; v76
- Implemented src/contact-store.js with node:sqlite (WAL) per number: contacts_<phone>.db with contacts + lid_map tables; JSON fallback if unavailable. Load migrates vv_data contacts/lids into DB, then saves vv_data settings-only. Verified device: store=sqlite, loaded 17610 contacts + 630 lidMappings, vv_data 451544 -> 1138 bytes, DB in files/data.
- Scoped lidToPhone/viewOnceCache/reactionStore to state (per number); removed global maps and cleanup that pruned lid mappings. status_media already under CYPHER_DATA_DIR/status_media/<phone>; logs rotate 5MB; allowBackup=false.
- `.aus` catch-up: persisted nextAt/items; on connect overdue posts once; logs restore/catchup; enabled with missing nextAt sets now.
- `.menu` list-only; `.help` interactive poll; `.contacts`/`.aus` audience wording; manual-delete warning added to help/aus. Pairing UI session row horizontal (flex-wrap nowrap, compact badges/buttons).
- `.play`: PO overlay WebView + 60s binding timeout + short user-facing unavailable message; still needs background test.
- Build v76: versionCode 76 / 0.3.50-poc / WebView v=76 / SW v40 / logo v=76; payload 15022614 bytes; APK installed; app running PID 25820; contact updates and DB working.

### 2026-12-05 - PRE - Full bot audit (logic/commands/pairing) then safe cleanup
- **Phase/task:** Audit the running bot for latent bugs before moving to the online architecture; clean up only confirmed defects without breaking working commands.
- **What:** Reading every src/ file (bot.js 5426 lines, server.js, pair.js, storage.js, contact-store.js, session-store.js, youtube.js, db.js, redis.js, warp.js) plus package.json and the AGENTS.md patch catalog; mapping command registry, state load/save, connection lifecycle, timers/listeners, and reconnect/pairing handoff. Producing a prioritized issue list (correctness, cross-account isolation, resource leaks, reconnect races, security) before editing anything.
- **Result/expectation:** A ranked, evidence-backed defect list with file:line refs; then a minimal cleanup plan the owner approves before code changes. No behavior changes to working commands unless the fix is a confirmed bug.
- **Files touched:** opencode.md (this entry); source unchanged until approval.
- **Blockers/notes:** Two accounts share one Node process, so process-global caches/sets are a likely isolation bug class. App runs on device, so edits need node --check plus a rebuild/reinstall or server restart to verify. `rg` is not on PATH; using the Grep tool.
- **Next:** Finish read of processAutoStatus/AUS and command handlers, confirm each finding with a concrete repro path, then present the ranked list and ask which batch to fix.

### 2026-12-05 - POST - Audit cleanup batch 1 (isolation, reconnect, timers)
- **Phase/task:** Implement approved audit fixes (top 3 + lifecycle timers + welcome timer); leave duplicate-Baileys alone; remove junk.
- **What:**
  - Cross-account isolation: removed process-global `gcCache`/`userGroups`/`currentGroups`; added them to `createSessionState`. `addGroupIfNew(state, jid)`/`removeGroup(state, jid)` now take state; `.stats` uses `_s.currentGroups.size`; `.listgc` uses `_s.gcCache`.
  - `startBot`: `isConnecting` is now cleared and an exact `[TRACE] bot.auth.failed|bot.version.failed|bot.socket.failed` (message+stack) is logged if `storage.useAuthState`, `fetchLatestWaWebVersion` (no cached version), or `makeWASocket` throws — fixes the permanently "connecting" slot.
  - `scheduleReconnect(phone, socket, accountType, transient=false)`: replaced the shared `scheduleReconnect.__transient` function property with a per-call argument; 408/428/503 pass `transient=true`, loggedOut 515/conflict/401 reconnect also preserves the session.
  - `cleanupSocket` now clears `_syncStatsTimer`, `_contactRefreshTimer`, `_contactRefreshRetryTimer`, `_infoJoinTimer`, `_welcomeTimeout` (all attached to `conn`), so recovery/cancel paths stop stale timers on dead sockets.
- **Result/expectation:** `node --check src/bot.js` and `src/server.js` pass. No payload/APK build per user request; terminal run pending. Removed 138 `runtime-*.log` files, `runtime.lock`, and the stray `; command -v …` file. Two `runtime-captions.*.log` remain locked by the still-running dev server PID 22288. `.gitignore` now ignores `runtime-*.log`, `runtime.lock`, `status_media/`, `vv_data_*.json`.
- **Files touched:** `src/bot.js`, `.gitignore`, `opencode.md`.
- **Blockers/notes:** Must stop/restart PID 22288 to free the two locked logs and to exercise the edits. Two Baileys packages kept by design (WhiskeySockets for pairing strength, lordmega for bot features).
- **Next:** Stop PID 22288, start `node src/server.js` in a terminal, confirm `[CONN] ready` for both slots, then verify `.stats`/`.listgc` show per-account groups and reconnect still works.

### 2026-12-05 - PRE - Make .play search behave like a real search
- **Phase/task:** Improve `.play`/`.song` search relevance and result UX without touching the working Android WebView PO-token download path.
- **What:** Replace the "take the first YouTube Music hit" search with a ranked `searchSongs()` (music songs first, video fallback, token-overlap relevance scoring, noise penalty, dedupe, top 5). In `.play`, auto-play only a confident single match; otherwise send a numbered results list (title/channel/duration) and accept `.play <number>` to pick, with a 5-minute per-chat pending list. Keep URL/ID direct downloads and the existing `downloadAudio`/yt-dlp fallback unchanged.
- **Result/expectation:** A query like `.play blinding lights` still plays immediately when the top hit clearly matches; an ambiguous or generic query surfaces results instead of playing a wrong song. Exact `[YOUTUBE] search ...` diagnostics for raw/kept/score counts.
- **Files touched:** `src/youtube.js`, `src/bot.js`, `opencode.md`.
- **Blockers/notes:** No payload/APK build this round; test via terminal. Relevance scoring is heuristic and needs live tuning against real queries.
- **Next:** Implement, `node --check`, then terminal-test several exact and ambiguous queries.

### 2026-12-05 - POST - .play search rework (merged sources, popularity ranking, picker)
- **Phase/task:** Make `.play`/`.song` behave like a real search and diagnose future risk; no APK build.
- **What:**
  - `src/youtube.js`: `searchSongs()` now runs `music.search(type:'song')` and `search(type:'video')` in parallel (`Promise.allSettled`), merges by video id (prefers the entry with more views), and scores each candidate with token overlap (×2), exact-phrase bonus, `official|vevo|topic` bonus, `log10(views)` popularity, and a noise penalty (cover/remix/slowed/etc). Added `parseViewCount` for `view_count` strings; music/video mappers now carry numeric `views`. `searchSong` stays a thin wrapper returning `results[0]`.
  - `src/bot.js`: `.play` confidence now requires ratio ≥ 0.8, no penalty, (official or ≥1M views), and either a ≥0.3 score margin over #2 or both top hits are official with the same core title (`sameSong`). Otherwise it shows a numbered picker and accepts `.play <n>` (5-min per-chat `playChoices` TTL, pruned on the 5-min interval).
- **Result:** `node --check src/youtube.js` and `src/bot.js` pass. Live Node search verified: "blinding lights" → official The Weeknd video top and `confident=true`; "shape of you" → official Ed Sheeran top, confident; "xo tour llif3" → confident via `sameSong`; "lofi beats to study" → not confident, picker returned. Merged-search fixed the earlier failure where covers outranked the original because only music results were used.
- **Files touched:** `src/youtube.js`, `src/bot.js`, `opencode.md`.
- **Blockers/notes:** End-to-end download + WhatsApp send not yet exercised (dev server PID 22288 still running; user said not yet to stop). Search latency roughly one round-trip since both searches are parallel; no cache/rate-limit guard yet.
- **Next:** Terminal-test exact/ambiguous `.play` and picker, then consider optimizations (search-result cache, per-chat download concurrency guard, yt-dlp exec timeout, owner-only error detail).

### 2026-12-05 - POST - .play thumbnail card + no duration/size cutoff
- **Phase/task:** Match requested `.play` UX for per-user Android APKs: send the song thumbnail with a "fetching {song} by {artist}" caption before the audio, and stop cutting long tracks.
- **What:**
  - `src/youtube.js`: added and exported `getVideoMeta(input)` (uses `getBasicInfo` for title, author, duration; falls back to `https://i.ytimg.com/vi/<id>/hqdefault.jpg`; logs exact failure). Removed the `YOUTUBE_MAX_MINUTES` (default 30) duration rejection. `YOUTUBE_MAX_BYTES` now defaults to unlimited (0); the byte guard only applies when the env var is explicitly set to a positive number, and `streamToBuffer` enforces it only when `maxBytes > 0`.
  - `src/bot.js`: replaced the text-only result card and `Fetching Audio ..` line with a thumbnail image whose caption is `🎵 Fetching *{song}* by {artist}` (song/artist derived from result title/channel, VEVO/Topic suffix stripped, URL-only fallback becomes "audio"). For direct URL/ID plays, metadata comes from `getVideoMeta`; if the image send fails it falls back to the same caption as text, never blocking the audio. Removed the 30-minute condition from the `.play` confidence check.
- **Result:** `node --check src/youtube.js` and `src/bot.js` pass. `getVideoMeta` live-verified: `https://youtu.be/4NRXx6U8ABQ` → title "The Weeknd - Blinding Lights (Official Video)", author "TheWeekndVEVO", 263s, hqdefault thumbnail; invalid input returns null. No `maxMinutes` references remain.
- **Files touched:** `src/youtube.js`, `src/bot.js`, `opencode.md`.
- **Blockers/notes:** End-to-end audio send (thumbnail upload + download) still needs the dev server restarted; PID 22288 still holds two `runtime-captions` logs. Thumbnail send uses Baileys `{ image: { url } }`, which fetches on-device; the text fallback covers a failed fetch.
- **Next:** Terminal-test `.play <song>` (thumbnail then audio) and `.play <url>`, then review remaining optimizations (search cache, concurrency guard, yt-dlp timeout).

### 2026-12-05 - POST - .play picker honors vn/audio mode
- **Phase/task:** Fix `.play <n>` picker losing/ignoring the requested output format (voice note vs audio).
- **What:**
  - `src/bot.js`: the pending picker record now stores the `mode` from the original search command. On `.play <n>`, if the reply does not explicitly name a format, the stored mode is inherited (so `.play song vn` → list → `.play 2` sends a voice note).
  - `.play <n> vn` / `.play <n> audio` explicitly override the stored mode.
  - Removed bare `1`/`0` from `playModes`; they collided with picker numbers, so `.play 1` used to be parsed as "voice" with an empty query and threw the usage error instead of picking result #1.
  - Picker text now states the default format and how to override with `vn`/`audio`.
- **Result:** `node --check src/bot.js` passes. Dev server restarted (new PID 20496) with the new code: `[SRV] listening on 0.0.0.0:10000`, `[CONN] 2348126159499 ready - listening for commands`, no `thumbnail failed`/`getVideoMeta failed`/unhandled errors. A live `.play` search returned `confident=false` and the picker.
- **Files touched:** `src/bot.js`, `opencode.md`.
- **Blockers/notes:** Only one number is registered in `allowed_numbers.json`, so one connection is expected. Avoid killing all `node.exe` on this host (it can terminate the tool shell); target the `src/server.js` PID.
- **Next:** User to test `.play <song> vn` → picker → `.play <n>` (expect voice note) and `.play <n> audio` (expect mp3).

### 2026-12-05 - PRE - Diagnose and harden .play download failure (transient HTTP 302)
- **Phase/task:** `.play` reliability for the per-user Android APK; no payload/APK build.
- **What:** Inspect `runtime-captions.stdout.log`/`stderr.log` for the reported download failure, compare a failing attempt with a later successful attempt of the same video, and add a bounded retry so transient YouTube 302/403/5xx/network failures self-heal without requiring the user to re-run `.play`.
- **Result/expectation:** Identify the exact failing client/status and whether it is a hard block or transient, then implement the smallest safe retry with exact diagnostics.
- **Files touched:** `src/youtube.js`, `opencode.md`.
- **Blockers/notes:** On-device WebView PO path is the intended production path; host dev relies on a browser/WebView posting tokens.
- **Next:** Read logs, implement retry, `node --check`, restart dev server.

### 2026-12-05 - POST - .play transient download retry
- **Phase/task:** `.play` reliability; no payload/APK build.
- **What:**
  - Confirmed the reported failure (`lJxGk7y6EV4`, ogg) was **transient**, not a hard block: first attempt `[YOUTUBE] download client=YTMUSIC itag=251 failed reason=... HTTP 302` with `location` header present; WEB had no direct formats, MWEB/IOS no audio, WEB_EMBEDDED unavailable, ANDROID_VR got initial 200 then later-range 403. The next user re-run of the **same** video succeeded: `[YOUTUBE] buffer client=YTMUSIC mode=ogg itag=251 ... bytes=1678052` and `[PLAY-TEST] ... success`.
  - `src/youtube.js` `downloadAudio`: extracted the per-info work into `downloadTask`, then wrapped `withStreamingInfo` in a bounded retry loop. Retries only on transient errors (`HTTP 302|403|408|429|5xx`, `ECONNRESET`, `ETIMEDOUT`, `socket hang up`, `fetch failed`, `terminated`), re-running `withStreamingInfo` so a fresh `getInfo` URL + PO token mint is used. Default 2 attempts, override with `YOUTUBE_DOWNLOAD_ATTEMPTS` (capped 5). Each retry logs `[YOUTUBE] retry attempt=N/M id=... reason=...` while preserving the original error text.
- **Result:** `node --check src/youtube.js` and `src/bot.js` pass. Failure root cause recorded: YouTube occasionally returns 302/403 on a freshly minted stream URL; a fresh `getInfo` fixes it.
- **Files touched:** `src/youtube.js`, `opencode.md` (section 7 updated).
- **Blockers/notes:** Dev server PID 20496 must be restarted to load the retry. Probe lines (`probe ... 403`) remain expected because the probe fetches the raw `format.url` with an unsolved `n` param; `info.download` is the real path. yt-dlp remains unusable on host (403 for all) and is a Windows binary, so it is not the fix.
- **Next:** Restart dev server, retry `.play` on a previously failing track. If 302/403 persists across both attempts, consider following the 302 `location` or using a deciphered URL with `fetch(..., { redirect: 'follow' })`.

### 2026-12-05 - PRE - Build v77 APK with black centered-splash fix
- **Phase/task:** Ship the first-page splash fix in a new APK (payload + host shell).
- **What:** The Android 12+ system splash uses `windowSplashScreenAnimatedIcon`, which is circle-masked/scaled and crops the 512×512 logo. Replace that icon with a transparent drawable so the system splash is pure black, keep the in-activity black root + centered `FIT_CENTER` logo, make status/nav bars black, bump all version markers to v77, rebuild the payload, copy it into the APK assets, run `assembleDebug`, verify metadata, and install if a device is attached.
- **Result/expectation:** APK `versionCode 77` / `0.3.51-poc` whose first page is a full black screen with the logo centered and uncropped.
- **Files touched:** `poc/android/app/src/main/res/values/styles.xml`, `poc/android/app/src/main/res/drawable/splash_transparent.xml`, `poc/android/app/build.gradle.kts`, `poc/android/app/src/main/java/com/cypher/md/MainActivity.kt`, `public/index.html`, `public/sw.js`, `opencode.md`.
- **Blockers/notes:** No payload/APK build has been done since the `.play` changes; payload must include `src/youtube.js` retry. Device may be disconnected.
- **Next:** Build payload, copy to assets, Gradle assemble, verify, install.

### 2026-12-05 - POST - v77 APK built (black centered splash), install pending
- **Phase/task:** Ship the splash fix in v77.
- **What:**
  - Splash: added `res/drawable/splash_transparent.xml` (transparent rectangle). `styles.xml` now sets `windowBackground`, `windowSplashScreenBackground`, `statusBarColor`, and `navigationBarColor` to `@color/splash_bg` (#000000), `windowSplashScreenAnimatedIcon` to `@drawable/splash_transparent`, and `windowLightStatusBar`/`windowLightNavigationBar` to `false`. The in-activity splash in `MainActivity` stays a black `LinearLayout` with the `splash_logo` `ImageView` at `FIT_CENTER`, so the 512×512 image is centered and never cropped.
  - Version markers bumped to v77: `versionCode=77`, `versionName=0.3.51-poc`, `MainActivity` WebView URL `v=77`, `public/index.html` logo `?v=77`, `public/sw.js` cache `cypher-md-v41`.
  - Payload rebuilt via Git Bash: `poc/out/bot-payload.zip` = `15,026,325` bytes; copied to `poc/android/app/src/main/assets/bot-payload.zip` (same size).
  - `gradle assembleDebug --no-daemon` → **BUILD SUCCESSFUL in 1m 26s**; APK `poc/android/app/build/outputs/apk/debug/app-debug.apk` = `207,084,594` bytes.
  - aapt2 verification: `package: name='com.cypher.md' versionCode='77' versionName='0.3.51-poc'`, label `CYPHER MD`; `aapt2 dump resources` shows `drawable/splash_transparent` and theme attrs mapping `windowBackground`/`statusBarColor`/`navigationBarColor`/`windowSplashScreenBackground` to `@color/splash_bg` and `windowSplashScreenAnimatedIcon` to `@drawable/splash_transparent`.
- **Result:** v77 APK built with the requested full-black, centered-logo first page. Resource table confirms the system splash icon is transparent, so no circle-mask crop.
- **Files touched:** the splash/version files listed above, `opencode.md` (section 7 updated).
- **Blockers/notes:** `adb devices` returned no attached devices, so install/launch was not possible. The payload includes the earlier `.play` transient-302 retry. Journal note: two tool-shell `Unknown: ChildProcess.kill` events occurred during this session; commands still completed or were re-run successfully.
- **Next:** Reconnect device `147334056P010689` (USB or wireless), `adb install -r poc/android/app/build/outputs/apk/debug/app-debug.apk`, launch, and confirm the first page is full black with the logo centered; then verify v77 runtime connects and test `.play`.

### 2026-12-05 - PRE - Fix .play showing the picker for clear searches
- **Phase/task:** `.play` relevance/UX; then rebuild the APK with the fix.
- **What:** The dev log shows `.play 347 Aidan vn` (artist-only) and `.play rema latest song vn` (unmatched "latest") both produced the picker. A live reproduction also shows a real bug: `.play rema calm down` has `ratio=1, official=true, views=1.5B, penalty=0` but `margin=0.033 < 0.3` and `sameSong=false`, so it wrongly shows the picker because two official uploads (solo + Selena Gomez feature) score nearly equal. Add a `titleMatched` signal (how many query tokens appear in the title, not just the channel) and auto-play when the top result is a strong artist+title or strong artist-only official hit.
- **Result/expectation:** Clear artist+title searches auto-play even when duplicate official uploads are close; artist-only searches for a strong official hit auto-play the top track; genuinely ambiguous queries (e.g. `.play rema latest song`) still show the picker.
- **Files touched:** `src/youtube.js`, `src/bot.js`, version markers, `opencode.md`.
- **Blockers/notes:** Must rebuild payload + APK (current v77 has the old gate); bump to v78.
- **Next:** Implement, verify with live search output, bump v78, rebuild payload/APK, install.

### 2026-12-05 - POST - .play music-first ranking + artist caption + v79 APK
- **Phase/task:** Make `.play` prefer official music/audio and show the real artist; rebuild/install.
- **What:**
  - `src/youtube.js`: added `deriveVideoArtist()` (uses the `Artist - Song` title prefix when present, else the channel). `mapMusicItem`/`mapVideoItem` now carry an `artist` field (YouTube Music gives structured artists). `scoreSearchCandidate` now computes `isMusic` (kind `song`), `lyrics`, `officialAudio`, `officialVideo`, and `artistMatch` (compact query contains the compact artist), then applies boosts: **YouTube Music song +2.0**, **artist match +1.5**, **official audio +1.0** (video), **official video +0.6**, other official +0.2, **lyrics -1.5**; the old title-only `official ? 0.5` bonus was replaced. `[YOUTUBE] search top=` logs now include `isMusic`, `artistMatch`, `lyrics`, `artist`.
  - `src/bot.js`: confidence now treats `kind==='song'`/`artistMatch` as a strong match (`strongMatch` includes them), so a matching YouTube Music official track is confident even with zero views and a near-tied second result. `strongSongMatch`/`strongArtistMatch` were updated accordingly; `[PLAY] search` logs `kind`, `artist`, `artistMatch`, `isMusic`, `lyrics`. The caption now uses `chosen.artist` (not `chosen.channel`), and `splitTrack` also prefers the title prefix when the channel is a re-uploader (`tv|lyrics|vibes|naija|9ja|production|records|media|...`), so it says "Oh No by Rema", not "by IgniteNaija TV".
- **Live verification (same code as payload):**
  - `rema oh no` → #1 `kind=song` "Oh No", artist `Rema`, score 5.5; the old top re-upload ("Official Lyrics Video" by IgniteNaija TV) is now penalized below it.
  - `rema calm down` → #1 "Calm Down" by `Rema`; `wizkid essence` → "Essence (feat. Tems)" by `Wizkid`; `347 Aidan` → "MEMORIES!" by `347aidan`.
  - `rema latest song` → still `confident=false` (ratio 0.5) → picker, as intended.
- **Build/install:** Bumped to v79 (`versionCode=79`, `versionName=0.3.53-poc`, WebView `v=79`, logo `v=79`, SW cache `cypher-md-v43`). Payload `15,027,120` bytes, markers for `deriveVideoArtist`/`isMusic`/`strongArtistMatch` confirmed. APK `207,085,050` bytes; aapt2 `versionCode='79' versionName='0.3.53-poc'`. Installed with `adb install -r --no-streaming` → `Success`; app PID 8250, device `/status` shows `2348126159499 connected=true active`.
- **Files touched:** `src/youtube.js`, `src/bot.js`, `poc/android/app/build.gradle.kts`, `MainActivity.kt`, `public/index.html`, `public/sw.js`, `opencode.md`.
- **Blockers/notes:** The host dev server (PID 15640) was stopped because it was getting WhatsApp 401 while the phone app held the same session; only the phone app should run now. Device USB drops sometimes; `--no-streaming` install is reliable. On-device `.play` still needs a WhatsApp test.
- **Next:** User sends `.play rema oh no` / `.play rema calm down` to the phone bot. Expect official audio first and caption "Oh No by Rema"/"Calm Down by Rema"; watch `adb logcat` for `[PLAY] search ... kind=song artist="..." confident=true` and `[PLAY-TEST]` success.

### 2026-12-05 - PRE - Build the final online architecture (Vercel + Firebase + Paystack)
- **Phase/task:** Phase 2/4 online layer from `poc/ONLINE_ARCHITECTURE.md`, per user decisions: plain Vercel Functions + static pages, native Kotlin app client, scaffold with placeholders first.
- **What:** Create `cloud/` with Firebase Admin auth, device binding, server-issued signed entitlement, plan catalog, Paystack checkout + verified webhook, admin API/UI, update/download APIs, Firestore/Storage deny-all rules, setup docs, and helper scripts. Then implement the Android client (login, hashed Android ID, entitlement verification, NodeService gate, heartbeat/force update).
- **Result/expectation:** A deployable cloud project that is the sole source of truth for accounts, plans, payments, devices, and updates; the APK only consumes server decisions.
- **Files touched:** new `cloud/**`, `poc/ONLINE_ARCHITECTURE.md`, `opencode.md`.
- **Blockers/notes:** Needs a live Firebase project + Paystack keys + Vercel deployment to run end-to-end; no secrets in the repo.
- **Next:** Build the cloud scaffold and validate syntax/logic.

### 2026-12-05 - POST - Cloud architecture scaffold complete (22 files), Android client next
- **Phase/task:** Final online architecture, cloud slice.
- **What:**
  - `cloud/api`: `config`, `health`, `session`, `me`, `heartbeat`, `paystack-init`, `paystack-webhook`, `update`, `download`, `admin` (stats/users/promos/announcements/updates).
  - `cloud/lib`: `http` (JSON/raw body/errors), `firebase` (lazy Admin SDK), `auth` (Firebase ID token, admin claim/email, device normalization, double-hashed Android ID binding, web-user creation, profile serialization), `plans` (free_30d + day_1/month_30/year_365, extend-not-reset expiry math), `entitlement` (ECDSA P-256 signed token), `paystack` (init/verify/webhook HMAC-SHA512).
  - `cloud/public`: dark download page with ABI hints, Firebase email/password login, profile (plan/device/payments/announcements/updates/Paystack renew), admin console (users/promos/announcements/updates/stats), shared `cloud.js`/`styles.css`, logo.
  - `cloud/firestore.rules` + `storage.rules` deny all direct client access; all access through Admin SDK. `firestore.indexes.json` covers payments/users. `vercel.json` (clean URLs, no-store API, security headers).
  - `cloud/.env.example`, `cloud/README.md`, `scripts/gen-entitlement-keys.mjs`, `scripts/set-admin.mjs`, `scripts/check.mjs`, `scripts/_env.mjs`.
  - Security decisions: one phone per account via `devices/{deviceKey}`, `DEVICE_IN_USE`/`DEVICE_MISMATCH`; ECDSA P-256 entitlement (private key server-only, public key to embed in APK); Paystack webhook verifies signature **and** re-verifies the transaction, amount, and plan, then activates inside a Firestore transaction (idempotent); 100%-off promos activate directly; admin can extend/cancel/block/reset device/revoke tokens.
- **Verification:** `npm install --prefix cloud` added 178 packages (lockfile generated). `node cloud/scripts/check.mjs` -> all 22 JS/MJS files pass syntax. Firebase Admin import smoke test passed; `GET /api/config` and `GET /api/health` return 200 with the expected `configured:false` flags while env is empty. Pure-logic self-test passed: entitlement sign/verify (3-part token, tamper rejected), extend +1d from 10d left -> 11d, expired +1d -> 1d and inactive-before, Paystack HMAC signature accepts valid/rejects invalid, plan catalog builds.
- **Files touched:** `cloud/**`, `poc/ONLINE_ARCHITECTURE.md` (status + implementation status), `opencode.md` (Phase 2/4 + section 7).
- **Blockers/notes:** Not yet deployed or run against real Firebase/Paystack (placeholders only, per user choice). Webhook is written to work with raw bodies (`bodyParser: false`) and falls back to Paystack transaction verification if the platform pre-parses JSON. Native Kotlin login/device binding/entitlement gate is the next slice. Recovery-code self-service phone change still TODO (admin reset exists).
- **Next:** User creates the Firebase project + Paystack account and provides keys; then deploy `cloud/` to Vercel, set the first admin, publish a signed split APK, and implement the Kotlin client against `/api/session` + `/api/heartbeat`.

### 2026-12-05 - PRE - TSX design phase for the site and app (orange/black)
- **Phase/task:** UI/UX design before the Kotlin/Compose port.
- **What:** Replace the plain HTML preview with a TSX design app that shows the public download/update site, an admin-only console, and a phone-frame app prototype. Requirements from the user: orange/black identity; public site is download + updates only; only admins log into the site; users pay and manage plans inside the app; app home is the bot page with a top-left profile icon; when premium ends the bot locks; profile contains announcements, plan days left/countdowns, promo sales, payment, and logout.
- **Result/expectation:** A reviewable, interactive TSX prototype with mock data where admin edits (sales, announcements, plans, updates) appear in the app preview.
- **Files touched:** new `web/**`, `opencode.md`.
- **Blockers/notes:** Design/mock only; real cloud API wiring and Kotlin/Compose port come after approval.
- **Next:** Build the TSX prototype, run it, and gather feedback.

### 2026-12-05 - POST - TSX design prototype running on localhost:3000
- **Phase/task:** Site + app design phase (TSX before Kotlin).
- **What:**
  - New `web/` Vite + React + TypeScript prototype (orange `#ff7a00` on black).
  - Public `/` is **download + updates only** (latest version, 64-bit/32-bit buttons, what's new, update notes). No user login, no plans/payment on the public site.
  - `/admin` is admin-only (demo `admin@cypher.md` / `admin123`) with Overview, Sales & promos, Announcements, Plans, Updates, Users tabs. Admin edits mutate a shared mock store and show up live in the app preview (open App preview from the sidebar).
  - `/app` is a phone-frame prototype: splash → login → bot home. Home has the **profile icon top-left**; when premium is expired the bot panel is locked and prompts renewal. Profile shows email, plan days left, expiry countdown, progress, live promo sales, announcements, device, payment history, app version, and logout. Plans/payment includes promo codes and a mock Paystack checkout (payment is in-app, not on the site). Extra screens: promos, announcements, logout confirm.
  - The design panel lets reviewers jump to any screen, toggle premium active/expired, log in/out, reset the demo, and open the site/admin.
- **Verification:** `npm run build --prefix web` passed (`tsc --noEmit` + Vite; 221.82 kB JS / 24.61 kB CSS). Headless Chrome rendered `/`, `/admin`, and `/app` with the expected content and no JS error markers. Vite dev server PID **23028** on `http://localhost:3000`. The old cloud dev server was stopped.
- **Files touched:** `web/**`, `opencode.md`.
- **Blockers/notes:** Prototype uses mock data; the cloud API (`cloud/`) is not wired to it yet. The old `cloud/public` HTML pages are superseded and can be removed. Next phase is wiring the TSX app/site to `cloud/api` and then porting the app screens to Kotlin/Compose.
- **Next:** User reviews `http://localhost:3000` (`/` download, `/admin` admin, `/app` phone prototype); then wire the real API and start the Kotlin/Compose port.

### 2026-12-07 - PRE - Fix disconnected session showing ACTIVE on the APK dashboard
- **Phase/task:** APK runtime/session correctness (Phase 1/3).
- **What:** User reported the dashboard shows a session as ACTIVE after it has disconnected, and stale sessions interfere with adding new numbers. Investigation confirmed `conn.user` in Baileys is a getter over `authState.creds.me`, so `buildConnectionState` (`!!(conn && conn.user)`) treated any stored creds as connected — including sockets that never opened or died silently without a `close` event.
- **Files touched:** `src/server.js`, `src/bot.js`, `public/index.html`, `opencode.md`.
- **Result/expectation:** Implement liveness-based connected state and stop orphaned auth sessions from being auto-restored. Syntax check with `node --check` on both files.

### 2026-12-07 - POST - Disconnected sessions no longer show ACTIVE
- **Phase/task:** APK runtime/session correctness.
- **What:**
  - `src/server.js`: added `isSessionLive(conn)` requiring `user` + `ws.readyState===1` + activity within `SESSION_SILENCE_MS` (3 min). `buildConnectionState` uses it, so creds-only/dead sockets report `INACTIVE`/`CONNECTING`, never `ACTIVE`. Capacity (`occupiedNumbers`) counts only live conns; dead entries are still listed for REMOVE but do not hold a slot.
  - `src/server.js`: startup restore now restores only numbers present in both `allowed_numbers.json` and stored creds; stray `auth_info` folders are ignored and logged (`[SRV] orphan auth sessions ignored`). Admin unpair deletion errors are logged/returned instead of swallowed.
  - `src/bot.js`: track `conn.isOpen`/`conn.createdAt`; set open on `connection==='open'` and on first ws frame, false on `close`. Health watchdog now detects a **silent socket** (no frames/activity for 3 min even if `readyState` stays OPEN) and forces cleanup + reconnect.
  - `public/index.html`: CONNECT A NUMBER limit counts active/connecting/pairing/stale/repair entries, not dead inactive rows.
- **Verification:** `node --check src/server.js` and `node --check src/bot.js` pass. Not yet installed on a device.
- **Blockers/notes:** Requires rebuilding the APK so `bot-payload.zip` includes the updated `src/`. Existing phantom auth folders with a matching slot will still be attempted (and now show true state), but orphans not in the slot file are ignored.
- **Next:** Rebuild/install the APK, unpair a stale number, reconnect, and confirm the dashboard drops to INACTIVE quickly and frees a slot; verify auto-reconnect after ~3 min of socket silence.

### 2026-12-07 - PRE - Preserve per-number data on unpair; close SQLite handles
- **Phase/task:** APK session lifecycle.
- **What:** User clarified that unpair must keep contacts, view-once media, status media, and settings for a same-number re-pair; only the WhatsApp auth + slot should be dropped. Review found the per-number `contactStore` SQLite handle was never closed on unpair/logout/reconnect, and each reconnect opened a second connection on the same `contacts_<num>.db`.
- **Files touched:** `src/bot.js`, `opencode.md`.
- **Result/expectation:** Close the handle (resource only) without deleting any data files; reuse the open handle across reconnects.

### 2026-12-07 - POST - SQLite handle closed, per-number data files retained
- **Phase/task:** APK session lifecycle.
- **What:**
  - Added `closeContactStore(state, reason)` in `src/bot.js`; called from `cancelFormerSession` (unpair), the `loggedOut` close path, the reconnect-exhaustion purge, and `shutdownConnections`.
  - `startBot` now transfers the existing `contactStore` handle to the new session state (`[CONTACTS] store.carry`) instead of opening a second `DatabaseSync` on the same file.
  - No data file is deleted by these changes; `auth_info/<num>` deletion via `deleteAuthFolder` is unchanged.
- **Verification:** `node --check src/bot.js` passes. Not device-tested; APK rebuild required.
- **Blockers/notes:** The 6-hour sweep (`bot.js` deep-cleanup) can still delete `vv_data_<num>.json` after 3 days for a number not in `connections` (settings only — contacts, view-once, and status media are untouched). Retention policy decision pending.
- **Next:** Decide whether to exempt retained/unpaired numbers from the `vv_data` sweep (or require an explicit "forget number" purge), then rebuild/install and verify same-number re-pair restores contacts/media/settings.

### 2026-12-07 - POST - Per-number retention, explicit Forget, dead session code removed
- **Phase/task:** APK session lifecycle (local storage only).
- **What:**
  - Confirmed the APK is **local-file only**: `poc/android-entry.js` deletes `DATABASE_URL`/`UPSTASH_*`, so `storage.js` uses `auth_info/<num>/`; `storage.cleanupStaleSessions` is a no-op on the phone.
  - 6-hour sweep: removed the `vv_data_*.json` deletion entirely (settings are kept forever). Auth cleanup now skips numbers present in `allowed_numbers.json` as well as live connections (`keepNumbers = live ∪ slots`), so saved-but-offline sessions are not reaped; the DB keep-list uses the same union.
  - Added `forgetNumberData(phoneNumber)` in `src/bot.js` (exported): closes the SQLite handle, deletes `auth_info/<num>`, `contacts_<num>.db`(+`-wal`/`-shm`), `viewonce_media/<num>/`, `status_media/<num>/`, and `vv_data_<num>.json`; logs `[FORGET] phone=... removed=... failed=...`.
  - `src/server.js`: admin `POST /admin/api/forget/:number` and socket `forget-number` (remove slot → `cancelFormerSession` → `forgetNumberData`, emits `number-forgotten`).
  - `public/index.html`: red **FORGET** button on each session row with a confirm dialog; `number-forgotten` handler.
  - Deleted unused `src/session-store.js` and `src/session-sweeper.js`; `poc/android-entry.js` no longer creates `auth_sessions/`.
- **Verification:** `node --check` passes for `src/server.js`, `src/bot.js`, `poc/android-entry.js`. `public/index.html` script change not linted.
- **Blockers/notes:** APK rebuild required so `bot-payload.zip` includes updated `src/`. Redis/Postgres code paths remain in `storage.js` but are inert on the APK.
- **Next:** Rebuild/install; test unpair → re-pair same number restores contacts/media/settings; test FORGET purges a number's local data and frees the slot.

### 2026-12-07 - PRE - Remove dangerous chat session/data commands
- **Phase/task:** Security hardening (bot command surface).
- **What:** `.clearsession` (`cs`, `clearsig`) deleted a contact's Signal session keys and forced `assertSessions`; `.cleardb` (`wipedb`, `resetdb`) wiped all per-number persistent state; `.ping raw` forced `assertSessions` and test sends on a hardcoded number. These let the owner nuke sessions/state from WhatsApp chat instead of the controlled dashboard.
- **Files touched:** `src/bot.js`, `README.md`, `opencode.md`.
- **Result/expectation:** Remove the handlers, aliases, menu/help entries, and the `ping raw` branch; keep session changes to the dashboard/server routes.

### 2026-12-07 - POST - Removed clearsession, cleardb, and ping raw
- **Phase/task:** Security hardening.
- **What:**
  - Deleted the `clearsession` and `cleardb` command definitions (and their aliases) from the `commands` registry in `src/bot.js`.
  - Removed the `.ping raw` branch (hardcoded number `assertSessions`/test sends); `.ping`, `.ping diag`, `.ping blast` remain.
  - Scrubbed all references: `COMMAND_MENU_GROUPS`, `COMMAND_HELP`, the `.help` text, the `.ping` extra note, and the `README.md` command table.
- **Verification:** `node --check src/bot.js` passes; `findstr` shows no remaining `clearsession`/`cleardb`/`clearsig`/`wipedb`/`resetdb`/`ping raw`/`assertSessions` references in `src/bot.js`.
- **Blockers/notes:** Session removal/forget is now only through the dashboard (`unpair-number`/`forget-number`) and `POST /admin/api/forget/:number`. APK rebuild required.
- **Next:** Rebuild/install and confirm the removed commands are unknown to the bot and absent from `.menu`/`.help`.

### 2026-12-07 - POST - Removed ping diag/blast diagnostics
- **Phase/task:** Security hardening (follow-up).
- **What:** Removed the `.ping diag` and `.ping blast` branches, plus the now-unused `resolveAllJids` and `diagnosticSend` helpers. `.ping` only replies "Pong!". Updated `COMMAND_HELP` (ping extra) and the `README.md` ping row.
- **Verification:** `node --check src/bot.js` passes; `findstr` shows no remaining `resolveAllJids`/`diagnosticSend`/`ping diag`/`ping blast` references.
- **Blockers/notes:** APK rebuild required.
- **Next:** Rebuild/install; `.ping`, `.ping diag`, `.ping blast`, `.clearsession`, `.cleardb` all behave as plain/unrecognized except `.ping`.

### 2026-12-07 - PRE - Add `.fx` voice-note audio effects (no ffmpeg)
- **Phase/task:** New bot command (fun/technical feature).
- **What:** User chose an audio-effects command. ffmpeg is **not** bundled in the APK (no `ffmpeg`/`ffprobe` references in `src/`, no binary in `node_modules`/`poc` payload), so the design must reuse the codecs `.play` already ships: `opus-decoder`, `libopus-wasm`, `@breezystack/lamejs`. Input will be a replied voice note (OGG/Opus) or WebM/Opus audio; output a voice note by default or an audio file.
- **Files touched:** `src/audio-fx.js` (new), `src/youtube.js`, `src/bot.js`, `README.md`, `opencode.md`.
- **Result/expectation:** Decode OGG/Opus → mono Int16 PCM 48 kHz → DSP effect → re-encode OGG/Opus or MP3. Verify with a host-side self-test (sine tone through every effect).

### 2026-12-07 - POST - `.fx` audio effects implemented and host-tested
- **Phase/task:** New bot command.
- **What:**
  - `src/youtube.js`: added `extractOggOpus` (OGG page/lacing demuxer, strips `OpusHead`/`OpusTags`) and `decodeOggOpusToMonoPcm`; exported `decodeOggOpusToMonoPcm`, `decodeWebmOpusToMonoPcm`, `pcmToMonoOgg`, `pcmToMp3`, `pcmToWaveform`.
  - `src/audio-fx.js` (new): effects `nightcore` (×1.25 resample), `slowed` (×0.8 + feedback echo), `bass` (one-pole low-shelf + tanh soft clip), `8d` (0.5 Hz tremolo), `robot` (45 Hz ring mod), `chipmunk` (×1.4), `deep` (×0.72); `vaporwave` aliases `slowed`. Caps 3 min / 16 MB, WebM or OGG/Opus input, voice (OGG/Opus) or `audio` (MP3) output, `helpText()`.
  - `src/bot.js`: registered `fx` command (reply-to-audio via `getCommandContextInfo` + `downloadMediaMessage`, `ptt` for voice, `[FX] start/ok/failed` logs), added to `COMMAND_MENU_GROUPS`, `COMMAND_HELP`, and `README.md`.
- **Verification:** `node --check` passes for `src/youtube.js`, `src/audio-fx.js`, `src/bot.js`. Host self-test: 1.5 s 440 Hz sine → OGG encode (`14436` bytes) → OGG decode (`71688` samples, 0 errors) → all 7 effects × {voice, audio} produced non-empty output with correct mime/duration (`ALL EFFECTS PASS`).
- **Blockers/notes:** APK rebuild required so `bot-payload.zip` includes `src/audio-fx.js` + updated `src/`; only OGG/Opus and WebM/Opus inputs are decodable (no AAC/MP3 decode), so reply to a voice note. DSP is mono; `8d` is a tremolo approximation, not true stereo rotation.
- **Next:** Rebuild/install; reply to a real voice note with each effect on-device and confirm playback + `ptt` rendering and CPU time for a 1–2 min note.

### 2026-12-09 - PRE - Boot auto-start + v90 rebuild (`.fx` payload)
- **Phase/task:** Android shell/runtime lifecycle + POC rebuild.
- **What:** Make the app start its Node runtime on its own after device reboot, then rebuild `bot-payload.zip` (to ship `src/audio-fx.js`) and the debug APK as v90.
- **Files touched:** `poc/android/app/src/main/java/com/cypher/md/BootReceiver.kt`, `NodeService.kt`, `MainActivity.kt`, `poc/android/app/build.gradle.kts`, `public/index.html`, `public/sw.js`, `opencode.md`.
- **Result/expectation:** `BootReceiver` starts `NodeService` directly on boot when entitled, with WorkManager as fallback; payload includes `.fx`; APK `versionCode=90` / `0.3.64-poc`.

### 2026-12-09 - POST - v90 built with boot auto-start + `.fx` payload
- **Phase/task:** Android shell/runtime lifecycle + POC rebuild.
- **What:**
  - `BootReceiver`: calls `BackgroundScheduler.startIfEntitled(context)` directly on `BOOT_COMPLETED`/`MY_PACKAGE_REPLACED`/`QUICKBOOT_POWERON` (FGS-start exemptions on Android 12+), logs `boot direct start requested=...`, then still schedules the 15-min WorkManager keep-alive and an immediate fallback.
  - `NodeService.preparePayload()`: writes `bot/manifest.json` after a successful extract because `build-payload.sh` no longer packs a root `manifest.json`; without it the old guard re-extracted ~15 MB on every service start.
  - Versions bumped: `versionCode=90`, `versionName=0.3.64-poc`, `BOT_URL ... v=90`, `public/index.html` logo `?v=90`, `public/sw.js` cache `cypher-md-v48`.
  - Payload rebuilt via Git Bash `poc/scripts/build-payload.sh`: `poc/out/bot-payload.zip` = `15,649,269` B, `builtAt 2026-12-08T15:15:18Z`, `sharpMode=skip`, 6767 entries, `src/audio-fx.js` present; copied to `poc/android/app/src/main/assets/bot-payload.zip` (same size).
  - `gradle assembleDebug --no-daemon` -> **BUILD SUCCESSFUL in 3m 14s**; APK `poc/android/app/build/outputs/apk/debug/app-debug.apk` = `80,812,397` B.
- **Verification:** aapt2: `package: name='com.cypher.md' versionCode='90' versionName='0.3.64-poc'`, label `CYPHER MD`. Embedded `assets/bot-payload.zip` = `15,649,269` B, 6767 entries, `src/audio-fx.js` present. Kotlin compiled with only deprecation warnings (`TYPE_PHONE`, `Icons.Filled.Logout`).
- **Blockers/notes:** Not installed (no install requested). Boot start still depends on the entitlement pref (`planExpiresAt`) and OEM autostart allow-listing. Release `isDebuggable=true` remains, so this APK is for POC/dev only.
- **Next:** `adb install --no-streaming` the v90 debug APK, reply to a voice note with each `.fx` effect, then reboot the device and confirm the runtime reconnects without opening the app (`adb logcat -s CYPHER-BG NodeService`).

### 2026-12-09 13:15 — PRE — Package the sticker cleanup and stream-install the debug update
- **Phase/task:** Rebuild the bot payload, assemble the debug APK, and update the connected Infinix in place.
- **What:** The device reports v97 (`0.3.71-poc`). Bump the Android build to v98 so `preparePayload()` refreshes the extracted code. Keep `.sticker`; sound playback remains deferred.
- **Files:** `poc/android/app/build.gradle.kts`, `poc/out/bot-payload.zip`, `poc/android/app/src/main/assets/bot-payload.zip`, debug APK.
- **Expected verification:** Read the new ZIP with `ZipInputStream`, compare the embedded payload with the build output, then verify the streamed update and extraction on the device.

### 2026-12-09 13:23 — POST — v98 streamed to the Infinix
- **Payload:** `poc/out/bot-payload.zip` (15,657,884 bytes); Java streamed all 6,768 entries with zero size mismatches. The sticker command, cleaned modules, and Android entry point matched source. The APK's embedded payload matched the rebuilt ZIP by SHA-256.
- **Build/install:** `:app:assembleDebug` succeeded; `poc/android/app/build/outputs/apk/debug/app-debug.apk` is 80,826,537 bytes. `adb install --streaming -r` returned `Success`; Android reported `versionCode=98` and `versionName=0.3.72-poc`.
- **Device:** After launch, the extraction marker reported v98 and the `com.cypher.md:node` process was running. The user confirmed the update works. Sticker audio remains deferred.

### 2026-12-09 12:43 UTC — PRE — Verify v98 cold-boot startup on the Infinix
- **What:** The first passive ADB check found no bot PID after this reboot. Check Android's user state and available boot-delivery records without launching the app or changing phone settings.

### 2026-12-09 12:46 UTC — POST — No bot startup observed after reboot
- **Evidence:** Device boot at approximately 12:38:48 UTC; last runtime-log write at 12:38:37 UTC. Android reported `RUNNING_UNLOCKED`, `sys.boot_completed=1`, boot permission granted, and package `stopped=false`. Two `pidof com.cypher.md:node` checks found no process. The broadcast dump showed `PENDING OFFLOAD for manifest com.cypher.md.BootReceiver`; no explicit denial or receiver-start entry was found. No manual start was performed.

### 2026-12-09 13:47 UTC — PRE — Identify what started and stopped the bot later in that boot
- **What:** After USB reconnected, `runtime.log` showed a connection after the first boot check. Compare the Android launch and exit records with the connection timestamps without launching the app or changing its settings.

### 2026-12-09 — POST — Later connection and Android stop confirmed
- **Runtime:** Server listening at 12:50:06 UTC; bot ready at 12:50:22 UTC. Android exit history at 13:52:15 phone time (12:52:15 UTC) lists `reason=10 (USER REQUESTED)`, `subreason=23 (STOP APP)`, `description=fully stop com.cypher.md/0 by user request` for both processes. No Node PID at the 13:46 UTC check.
- **Settings:** Boot permission granted, package `stopped=false`, battery optimization exemption present, `RUN_ANY_IN_BACKGROUND` default allow. None of these checks identifies the launch trigger. USB disconnected before the launch-history query (`adb.exe: device '147334056P010689' not found`).
- **User clarification:** The user opened CYPHER-MD around 13:50 phone time. For the next boot test, check XOS Auto-start for CYPHER-MD, reboot normally, unlock once, and leave CYPHER-MD unopened while checking for a fresh command-ready event.

### 2026-12-09 — PRE — Main account authentication
- **Phase/task:** Replace the APK's prototype account/entitlement flow with Firebase email/password authentication, a Firestore user/device boundary, and authenticated runtime access. Payment activation and signed release follow the auth milestone.
- **Verification:** Exercise account/binding and denied-access paths, compile the APK, and distinguish local/emulated verification from a live Firebase deployment.

### 2026-12-09 15:46 — PRE — Verify configured Google and email/password authentication
- **Handoff:** The Android client configuration for `cypher-md-aa391` is present and ignored by Git. Verified the `com.cypher.md` package, Web OAuth client and debug signing certificate without printing keys. Google-first enrollment must link a separate app password to the same UID.
- **Checks:** Build the configured debug variant and run the rules/account-linking suite under the separate `demo-cypher` emulators. Production sign-in and rules publication are separate from these local checks.

### 2026-12-09 — PRE — Port the new recovery HTML screens before building
- **What:** Compare `ui-implementation/` with the native account screens, port the new designs to Kotlin/Compose using `R.drawable.splash_logo`, and connect their actions to Firebase before building the configured APK.

### 2026-12-09 — PRE — Email verification success screen
- **What:** Port `ui-implementation/email-verified.html` with the app logo and show it once for a newly verified email/password account, while keeping device enrollment and server authorization on the normal account path. Rebuild and verify the APK after the port.

### 2026-12-09 — POST — Firebase auth, native recovery and verified-email screens packaged in v99
- **Flow:** Email/password sign-up requires verification. Google-first sign-up links a CYPHER-MD password to the same UID. The native recovery screens request, resend, verify and redeem a reset link. The new success screen uses the app logo and the account’s verified email, supports switching accounts, and routes Continue through the normal server account/device checks. Acknowledging verification does not grant entitlement.
- **Build:** The earlier APK was checked and lacked the new screen. `:app:compileDebugKotlin` and `:app:assembleDebug` then completed successfully with one worker. Verified `EmailVerifiedScreenKt` inside `classes6.dex` of `poc/android/app/build/outputs/apk/debug/app-debug.apk` (87,998,346 bytes, versionCode 99); `apksigner verify` passed.
- **Tests:** `:app:testDebugUnitTest` passed, including reset-link parsing and the UID-scoped one-time notice. Both Firebase Auth/Firestore emulator integration scenarios passed, including provider linking, binding, denial, and password-reset checks.
- **Next:** Publish/confirm the production Firestore rules, then test both live sign-in methods and email links on the phone. This build was not installed by this task. Existing v98 data is retained separately from account-scoped runtime data; the verified account needs its own WhatsApp pairing.

### 2026-12-09 — PRE — Prepare the Infinix for the live sign-up test
- **What:** The project owner reports publishing the Firestore rules. Check the connected device and installed version, then open the configured auth build for the owner to complete the live sign-up on the phone. No personal credentials are needed from chat.

### 2026-12-09 — POST — v99 installed and launched for sign-up
- **Device:** The Infinix had v98. `adb install --streaming -r` succeeded in place, Android reported `versionCode=99`, and launching `com.cypher.md/.MainActivity` returned `Status: ok` (cold launch). UI inspection did not identify a unique Sign up link, so no tap or account submission was made.
- **Next:** Owner completes email/password sign-up on the phone, opens the verification email, and returns to the app. Seeing **Email verified** after enrollment is the first live end-to-end check; emulator success and the owner's publication report alone do not establish it.

### 2026-12-09 — PRE — Correct Google-first account routing
- **Observed:** The owner reached the verify/resend screen immediately after selecting Google on v99. `SessionViewModel.open()` returns on `!user.isEmailVerified` before reading the fresh Firebase token or checking for a missing password. This path never sends the initial message. v99 did not record the profile/claim values for that attempt.
- **Check:** Route Google-first password setup separately from verified access. Compare the refreshed Firebase identity with the same verified-token condition as the published rules; exercise verified and genuinely unverified cases, then rebuild for the phone.

### 2026-12-09 — PRE — Correct Google-first onboarding
- **Report:** On v99, selecting a Google account immediately opened Verify your email and required a manual resend. `SessionViewModel.open()` returned on `!user.isEmailVerified` before reading the Firebase sign-in provider or checking for a missing app password. That branch did not send a first email. v99 did not log the provider/claim pair, so the original live token state is unknown.
- **Verification:** Route using the Firebase-issued session claims, require verification for enrollment/runtime, and exercise Google/password and real verification-mail delivery on the local Firebase emulators before rebuilding.

### 2026-12-09 — POST — Google-first routing fixed, tested and installed on the Infinix
- **Behavior:** A Google-only Firebase identity now goes to app-password creation before email verification. Enrollment and runtime access still require the refreshed verified-email claim for the same UID and address, a linked password, and the server-authorized device. A genuinely unverified address gets an initial email automatically; the UI offers Resend only after Firebase accepted a send. No Firestore rules change was needed.
- **Verification:** `:app:assembleDebug` and `:app:testDebugUnitTest` succeeded. Eight Android unit tests and three `demo-cypher` Auth/Firestore emulator scenarios passed. The cases include Google-first enrollment with no verification email for a verified address, and denial for an unverified address until verification succeeds.
- **Device:** Verified the v100 (`0.3.74-poc`) debug APK manifest/signature, streamed an in-place update (`Success`), confirmed `versionCode=100` on the Infinix and launched `MainActivity` (`Status: ok`). No sign-out, account creation, re-pair or verification-email request was driven on the live phone to test the new path.

### 2026-12-09 — PRE — Show the splash only at app startup
- **Observed:** v100 uses `AccountStage.Checking` both at startup and inside `open()` after login, Google selection, password setup and verification. Each check can replay the branded splash.
- **Expected:** Show the splash before the first account screen; keep interactive auth progress on the current form and keep protected content gated while checking a session. Verify the transitions and the new build.

### 2026-12-09 — POST — Startup-only splash installed on the Infinix
- **Behavior:** Only the initial `Startup` screen renders the CYPHER-MD splash. Session restoration starts after the first Compose frame. Subsequent checks keep the current sign-in, sign-up or same-account verification form visible with progress; a protected screen or account switch shows a neutral check until authorization completes.
- **Verification:** `:app:testDebugUnitTest :app:assembleDebug` succeeded; all 11 Android unit tests passed, including three navigation regressions. Verified the v101 APK manifest and signature, stream-installed in place (`Success`), confirmed `versionCode=101` on the Infinix, and cold-launched `MainActivity` (`Status: ok`). No live sign-out or credential entry was performed.

### 2026-12-09 — PRE — Free website hosting and admin posts in the APK
- **What:** The requested communication is specifically posts published on the website appearing in the Android announcements feed. Use the existing Firebase Auth/Firestore project, a static site suitable for Spark Hosting, and a bounded feed. Both the current website's post store and the APK's announcements are demo data.
- **Checks:** Verify website build/hosting contents, administrator versus reader permissions, and the native feed. Keep demo credentials, on-device sessions, and debug APKs out of the hosted site.
- **Steering:** Include promos: site admins publish or pause `promos/{CODE}`, and the APK shows eligible, unexpired offers. Checkout remains disabled. Live Hosting lookup returned `Failed to authenticate, have you run firebase login?` on this PC.
- **Local Hosting diagnostic:** `GET /` and `GET /admin` both returned 200 and the same 515-byte entry page. `GET /assets/index-B7V0UJD6.js` returned 200 but the emulator gave an empty `cache-control` header, failing the initial immutable-header assertion. Check the static server's handling separately from feed delivery.

### 2026-12-09 — POST — Posts/promos delivery and free Hosting verified locally
- **Website:** The production `/admin` publisher uses Firebase email/password + `admin: true` for posts and promos. Classic Hosting serves only the Vite production output; the public download page makes no Firestore reads and awaits a signed GitHub release. The old admin/app design demos are development-only.
- **APK:** v102 uses foreground Firestore listeners on `announcements` and `promos` for the visible screens. Discounts respect target plan, end time and remaining uses; checkout remains disabled. Built `:app:assembleDebug`, verified the APK signature/version, and all 13 Android unit tests passed. v102 was not installed in this task.
- **Emulators:** Default ports 8080/9150 were occupied, so the suites ran with the checked-in isolated demo configuration. All four Auth/Firestore scenarios passed, including publisher create/hide, already-listening reader delivery/removal, and denied anonymous/unverified/non-admin operations. The Windows Hosting emulator normalized `/assets/…` to backslashes; a fingerprinted-asset regex resolved the missing cache header. The final Hosting route/cache/404 smoke test passed.
- **Go-live blocker:** Firebase CLI is not signed into the owner's project on this PC. No production data, billing or hosting settings were changed. Deployment instructions, publisher claim setup, Spark quotas and the data contract are in `web/README.md`.

### 2026-12-09 — PRE — New responsive TSX website and localhost review
- **What:** Implement the four newly supplied public/admin desktop/mobile HTML designs in `web/`, with a single public download screen, Firebase-admin-only web sign-in, and the management pages needed by the dashboard. Review on localhost before hosting.
- **Artwork check:** The three `lh3.googleusercontent.com/aida/...` showcase/banner URLs from the supplied HTML returned HTTP 200 `text/html; charset=utf-8` (946417, 947493, 947541 bytes), not images. Recreate the showcase and category banners locally using the app emblem and design palette. Use the repository fonts and independent loopback Firebase emulators for review.
- **Local validation diagnostics:** `TS5097` on the explicit `./content.ts` import was fixed by enabling TypeScript extension imports in the no-emit Vite project. The earlier emulator test ports 18085 and 19155 were occupied; the management suite ran on isolated ports. One concurrent cold run hit `Timed out waiting for a server snapshot` at the 12-second assertion deadline; the admin ownership/catalog case passed. Give the cold emulator more time, run the regression files sequentially, and report feed/phase/last server snapshot size on timeout.

### 2026-12-09 — POST — New website available for local review
- **Delivered:** Desktop/mobile TSX download portal, installation dialog, admin-only sign-in, overview, announcements, promo sales, plan catalog, subscribers and device management, payment history and release details. `web/Start Local Preview.cmd` reopens the loopback preview. Test administrator sign-in details are outside the repository.
- **Verified:** Production web build passed. Headless browser review passed at desktop and mobile sizes, including a working local APK download, direct admin routes, denial of an ordinary account and administrator sign-in/navigation/sign-out. Static Hosting route and fixture-exclusion checks passed.
- **Remaining validation:** The separate feed regression rerun did not start because ports 18188 and 19258 were occupied. No full green rerun is claimed. This does not block reviewing the local website. No production deployment was performed.

### 2026-12-09 — PRE — Restore localhost admin sign-in
- **Reported:** `Sign in: Firebase: Error (auth/network-request-failed).` The saved preview login file exists and Vite is listening on port 3000, but there were no listeners on review Auth 19097, Firestore 18087 or hub 14407. The Auth service could not check the password. Restore only the loopback review stack and verify sign-in with the existing private preview credential.

### 2026-12-09 — PRE — Push the Vercel website files to GitHub
- **Scope:** Owner requested the website source push only. Use `website` based on the fetched GitHub `origin/main`, isolated from the working `main` and its three unpublished bot commits. Bundle Vite's production assets inside `web/` and check a clean website build before pushing.
- **Remote check:** Fetch of `ogemdivictor1/cypher-md` succeeded. Noninteractive dry-run push returned `fatal: Cannot prompt because user interactivity has been disabled` / `terminal prompts disabled`; an authorized GitHub account is needed for writes.

### 2026-12-09 � PRE � Push full system to ogemdivictor1/cypher-md-main
- **Phase/task:** Repository delivery (app + website + bot + cloud).
- **What:** Owner supplied a GitHub PAT and asked to push all relevant files to the private repo `ogemdivictor1/cypher-md-main`. Harden `.gitignore` (contacts DB/WAL, view-once media, Android `.cxx`, APK/AAB, `warp.conf`), stage the full source, exclude secrets, commit, and force-push `main` (target repo was an empty README init).
- **Files touched:** `.gitignore`, new commit over `main`, `opencode.md`.
- **Blockers/notes:** Never log or commit the PAT; remove tracked `warp.conf` because it held a WARP private key.

### 2026-12-09 � POST � Full system pushed to cypher-md-main
- **Result:** Committed `241` files (Android app, `web/`, `cloud/`, `firebase/`, `src/`, `poc/`, docs) and force-pushed to `ogemdivictor1/cypher-md-main` `main`. Removed tracked `warp.conf` in a follow-up commit (`chore: stop tracking warp.conf`). Verified remote top level (23 entries) and HEAD `51ef631`. `warp.conf` no longer present at tip; it remains in earlier history and should be rotated if that config was live.
- **Excluded by `.gitignore`:** `.env`, `auth_info/`, `vv_data_*.json`, `allowed_numbers.json`, `licenses.json`, `contacts_*.db*`, `viewonce_media/`, `status_media/`, runtime logs, `google-services.json`, `local.properties`, `poc/out/`, `poc/.runtime/`, `node_modules/`, built APKs/payloads.
- **Next:** Rotate the exposed WARP key, optionally scrub `warp.conf` from history, then continue cloud go-live and Kotlin client wiring.

### 2026-12-09 � POST � Curated repo to app + bot + website only
- **Change:** Rebuilt `ogemdivictor1/cypher-md-main` `main` from an orphan branch with only: `src/`, `public/`, `package.json`/`package-lock.json`, `assets/`, `scripts/download-warp.js` (bot + local dashboard), `poc/android*` + `poc/scripts` + `poc/youtube-po.browser.js` (Android app + payload build), `web/` + `firebase.json` + `firebase/{firestore.rules,firestore.indexes.json,README.md}` (download site + Firebase hosting), `README.md`, `.gitignore`.
- **Removed from the repo (still kept locally on `main`):** `cloud/`, `deploy/`, `templates/`, `ui-implementation/`, `poc/ci/`, `poc/ONLINE_ARCHITECTURE.md`, `AGENTS.md`, `opencode.md`, `Dockerfile`, `fly.toml`, `.dockerignore`, `.github/`, `file_*.png`, extra `firebase/` emulator files.
- **Result:** Remote HEAD `540b2e1` (single curated commit, forced). Local `main` retains full history; remote no longer contains secrets or the removed folders.
- **Next:** Add a production build/signing workflow and keep deployment-only artifacts out of this repo.

### 2026-12-09 — PRE — Repo polish and better structure
- **What:** Owner asked what important files were missing and to structure the repo better. Confirmed no Gradle wrapper, LICENSE, `.gitattributes`, `.editorconfig`, `.nvmrc`, or root `.env.example` existed; root README was stale (claimed 5 numbers, described only the bot).
- **Decisions:** Polish in place (no path-breaking move), include `AGENTS.md` + `opencode.md` in the private repo, proprietary license.

### 2026-12-09 — POST — Repo polished; curated repo updated
- **Delivered:** Generated Gradle 8.9 wrapper in `poc/android` (`gradlew`, `gradlew.bat`, `gradle/wrapper/*`), added `.gitattributes`, `.editorconfig`, `.nvmrc` (Node 24 + `engines >=22.12`), `.env.example` (all env vars, no secrets), proprietary `LICENSE`, and rewrote root `README.md` as a monorepo guide (bot + Android + website + Firebase, 2-number limit, re-apply-patches warning). Marked `gradlew` and `*.sh` executable. Added `poc/README.md` build contract to the curated set.
- **Pushed:** Rebuilt the orphan curated tree from `HEAD` (160 files) and force-pushed `ogemdivictor1/cypher-md-main` `main`. Included `AGENTS.md` and `opencode.md`; excluded secrets/build artifacts and `poc/ci`.
- **Verified:** Remote HEAD via `ls-remote`, wrapper blob mode `100755`, forbidden-file scan clean (`.env`, `warp.conf`, `google-services.json`, `local.properties`, auth/session/DB, `node_modules`, build dirs).
- **Notes:** `poc/scripts/build-payload.sh` only verifies patch markers — `npm ci`/`npm update` still wipes the `node_modules` patches, so follow `AGENTS.md` before building.

### 2026-12-09 — PRE — Host website on Vercel and keep Firestore feeds
- **Plan:** Owner will host the site on Vercel (not Firebase Hosting) and wants live promos/announcements to keep reaching the APK, with all demo content removed. Chosen design: Vercel serves the static UI; Firestore remains the delivery transport (admin writes via Web SDK, APK v102+ reads via Android SDK). Verified the field contract and both composite indexes (`active+createdAt`, `active+expiresAt`).
- **Blocker:** No Vercel auth and the Firebase CLI login is expired; `cloud/.env.local` has empty `FIREBASE_CLIENT_EMAIL`/`FIREBASE_PRIVATE_KEY`. Owner prefers browser consoles over terminal.

### 2026-12-09 — POST — Web feed prep; deploy pending browser auth
- **Delivered:** Removed the demo promos/announcements seed from `web/src/store.tsx` (live data comes from Firestore); production web build passes. Added `cloud/scripts/clear-feed.mjs` (dry-run by default, `--apply` deletes `announcements`/`promos`). Documented the Vercel flow in `README.md` and `web/README.md` (root `web`, VITE Firebase Web env, authorized domain, rules/indexes, admin claim).
- **Pending:** Vercel import/deploy, Firestore rules/indexes, admin claim, and deleting the live demo documents all require owner auth. Browser walkthrough provided.
