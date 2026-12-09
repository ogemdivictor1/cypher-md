# CYPHER MD final online architecture

Status: **agreed 2026-12-05**. UI design prototype is running in `web/` (TSX). The earlier
`cloud/` Vercel-Functions API scaffold is **superseded** by the split below. Live
Firebase/Paystack credentials, the Cloudflare Worker, GitHub release automation, and the
Kotlin/Compose port are pending.

## Core split

### Phone / APK

- CYPHER MD stays a phone-hosted app: Node runtime, bot code, and WhatsApp session stay on
  the phone. No hosted bot runtime, no VPS, no Termux, no WhatsApp Web.
- **Firebase Auth** is the only account authority. Sign up or sign in with Google or email/password; Google-first accounts must link a CYPHER-MD password to the same UID before enrollment. See [`firebase/README.md`](../firebase/README.md).
- **Firestore** stores user records, plans, devices, promos, announcements, payments, and
  update config. The app uses the Firebase SDK directly under security rules.
- **Paystack Android SDK** opens checkout with the public key. The secret key never ships
  in the APK.
- **GitHub Releases** provides signed APK assets. The app checks the latest release for
  updates.
- The APK never grants premium itself; plan fields are written only by the Cloudflare
  Worker (payment) or an admin (custom claim).

### Firebase

- **Auth**: Google and verified email/password. A user can return with either linked credential; no SMS OTP.
- **Firestore collections**:
  - `users/{uid}` — email, status, plan, planStartedAt, planExpiresAt, activeDeviceKey,
    activeDevice, lastSeenAt, flags.
  - `devices/{androidIdHash}` — uid, device info, timestamps. One phone per account.
  - `plans/{id}` — `free_30d`, `day_1`, `month_30`, `year_365`; name, days, price (NGN),
    active.
  - `promos/{CODE}` — percentOff, appliesTo, maxUses, uses, expiresAt, active.
  - `announcements/{id}` — message, active, createdAt.
  - `payments/{reference}` — uid, plan, amount, amountKobo, currency, status, promo,
    createdAt, paidAt, gateway fields.
  - `config/update` — versionCode, versionName, message, force, per-ABI GitHub asset names.
- **Security rules** are the app-side boundary:
  - Users read their own `users/{uid}` and `payments` docs; cannot write plan/expiry/status/
    `activeDeviceKey` after binding.
  - Authenticated users read `plans`, `promos`, `announcements`, `config/update`.
  - A user creates `devices/{androidIdHash}` only if it does not exist and sets their
    `activeDeviceKey` to that hash; an existing binding is immutable without an admin.
  - Admins (custom claim `admin: true`) can write plans/promos/announcements/config and
    reset devices/plans. The Cloudflare Worker writes plan/payment fields with Admin SDK
    REST credentials.

### Cloudflare Worker (Paystack init + verification)

- One Worker (Cloudflare) is the only place the Paystack secret exists. It handles
  checkout initialization and webhook verification; it does not handle general user auth.
- `POST /payments/init` (Firebase ID token):
  - Validate the user, read `plans/{planId}` and any active sale/promo from Firestore.
  - Create `payments/{reference}` (pending) with uid, plan, amount, currency, promo.
  - Call Paystack `/transaction/initialize` with the secret key and metadata
    `{ uid, plan, promo, reference }`; return `authorization_url` + `reference`.
- `POST /paystack/webhook`:
  - Verify `x-paystack-signature` (HMAC SHA-512 with the secret).
  - Re-verify the transaction with Paystack, and validate amount/currency/plan/promo.
  - Firestore transaction: mark `payments/{reference}` success and extend
    `users/{uid}` (`planExpiresAt = max(now, current) + plan.days`); increment promo uses.
  - Idempotent so duplicate webhooks count once.
- `GET /health` for monitoring.
- Secrets: `PAYSTACK_SECRET_KEY`, Firebase service account (for Firestore REST), project id.
- The APK never sees the Paystack secret. For hosted checkout it does not need the public
  key either; if Inline/SDK is ever added, only the public key ships in the app.

### GitHub Releases

- Signed split APKs are uploaded as release assets:
  - `cypher-md-<versionCode>-arm64-v8a.apk`
  - `cypher-md-<versionCode>-armeabi-v7a.apk`
- Both share `applicationId` (`com.cypher.md`), signing key, and `versionCode`; only ABI
  differs. Installing the other replaces the first and keeps app data.
- The latest release + assets are the download/update source.
- Do not publish separate package names such as `com.cypher.md64` / `com.cypher.md32`.

### Website hosting: Spark for the no-billing launch

The initial deployment uses **classic Firebase Hosting on Spark** with the existing Firebase project and a free `web.app` address. The earlier Vercel hosting choice is optional for later. Website posts and promos are stored in Firestore, and v102+ reads the two bounded live feeds. See [`web/README.md`](../web/README.md) for the data contract, real publisher access, indexes and deployment. The bullets below describe the wider site roadmap; the production publisher currently manages posts and promos.

- **Official website** (orange/black TSX; `web/`):
  - **Download + updates only** for the public. No user login, no plans, no payment.
  - Download buttons point at GitHub Release assets (or a cached `/api/release` proxy).
  - Shows latest version, release notes, and ABI guidance.
- **Admin console** at `/admin`:
  - Admin-only Firebase email/password login (custom claim `admin: true`).
  - Manages sales/promos, announcements, plans, users (extend/cancel/block/reset device),
    and update metadata.
  - Writes Firestore directly with the admin claim under security rules.
  - Displays the latest GitHub release; APK files are uploaded to GitHub, not Vercel.
- **`/api/release`** (optional serverless proxy): caches the GitHub Releases API response
  so the website/app avoid rate limits. No payment secret, no bot runtime on Vercel.

## APK strategy

- User chose **split APKs**.
- Build one `arm64-v8a` APK (newer phones) and one `armeabi-v7a` APK (older/low-RAM phones).
- Drop `x86_64` for normal phone distribution.
- Same `applicationId`, signing key, and `versionCode` per release.
- Debug APK is not for distribution; publish signed release APKs on GitHub Releases.
- UA hints (`Sec-CH-UA-Arch`, `Sec-CH-UA-Bitness`) may highlight the recommended file, but
  always offer the other ABI ("Use this if install fails").
- A website cannot detect an install failure; the app can report `Build.SUPPORTED_ABIS`
  after install so the admin can see mismatches.

## Auth, users, and device binding

- One app account = one active phone. One phone can hold many WhatsApp numbers.
- **Android ID** hashed with SHA-256 is the primary device id; `install_id` is weak.
- `devices/{androidIdHash}` enforces one uid per phone. Same hashed Android ID + different
  account = blocked.
- `users/{uid}.activeDeviceKey` is set on first binding and immutable by the user.
- New phone = admin reset (clears `activeDeviceKey` + the old device doc) or a future
  recovery-code flow.
- Weak device-shape signals (model, brand, board, hardware, fingerprint, screen, CPU) are
  stored for admin review only; model alone never blocks.
- Avoid IMEI, serial, and MAC.

## Plans and premium

- The bot-owned premium/license system is removed.
- Plans: `free_30d`, `day_1`, `month_30`, `year_365`. All plans unlock all features; only
  duration differs.
- New accounts get 30 days free.
- Warnings at 7/3/1 days before expiry.
- After expiry: **kill the Node runtime** (`NodeService`), remove the YouTube PO
  overlay/WebView, close the bot runtime screen, show the locked state, and send the user
  to profile/payment.
- The runtime must not be restartable while the account is expired or blocked; renewal
  re-enables it (auto-start on return or a "Start bot" action).
- Renewal/extension adds days to the current expiry (never resets backwards).
- Admin can extend, cancel, block, reset devices, and override plan state.
- Plan fields are writable only by the Cloudflare Worker or an admin claim.

### Runtime lifecycle / entitlement enforcement

- The Android app reads `users/{uid}` from Firestore and caches `planExpiresAt` and
  `status` locally.
- `entitlementActive = planExpiresAt > now && status !== 'blocked'`.
- Start gate: `NodeService` starts only when `entitlementActive` is true. `MainActivity`
  checks before `startForegroundService`; the service also refuses to start without an
  active entitlement.
- Runtime kill: when `entitlementActive` flips false (Firestore snapshot or local expiry
  clock), the app stops `NodeService`, removes the PO overlay, closes/destroys the runtime
  WebView, and shows the lock/payment screen.
- App-closed case: `NodeService` is a foreground service and keeps running with the UI
  gone. It must self-check `planExpiresAt` (for example every 60s) and call `stopSelf()`
  at expiry; schedule an AlarmManager/WorkManager stop at the exact expiry time so the
  bot dies even if the UI is closed.
- Killing the runtime also stops the local `127.0.0.1:10000` server, so the runtime
  WebView becomes blank. The locked state must be shown by the native shell, not by the
  WebView.
- Reactivation: after a verified renewal (Firestore plan active), the app may start the
  runtime again automatically (recommended) or via a "Start bot" button. Until then, all
  start attempts are blocked.
- Best-effort only: a rooted/patched APK can bypass local checks; server-issued
  entitlement and webhook activation remain the authority.

## Payments

- Plans/prices are read from `plans` in Firestore; the app shows them in the orange/black
  checkout.
- The app creates a `payments/{reference}` doc (status `pending`, plan, amount, promo,
  createdAt) and opens Paystack checkout with:
  - public key,
  - email from Firebase Auth,
  - amount in kobo,
  - reference,
  - metadata `{ uid, plan, promo }`.
- Paystack webhook → Cloudflare Worker → verified activation in Firestore.
- The app observes its payment doc / user doc and shows success; the bot unlocks
  immediately when `planExpiresAt` is in the future.
- The app never holds the Paystack secret and never marks itself paid.

## App screens (orange/black)

- **Splash** → **Login** (Firebase Google or email/password, sign up, link app password, email verification/reset).
- **Home = bot page**: connection status, WhatsApp number, uptime, commands/messages.
  - **Profile icon top-left**.
  - When premium expires the bot is **locked** (overlay + lock icon) with a renewal CTA.
- **Profile** (from top-left icon):
  - Email, plan name, days left, expiry date/countdown, progress.
  - Live promo sales.
  - Announcements.
  - Payment/renewal.
  - Active device, payment history, app version/update, logout.
- **Plans & payment**: plan cards, promo code, Paystack checkout.
- **Sales & promos**: active promos with expiry countdowns.
- **Announcements**: full list.
- **Logout** confirmation.
- Admin is not in the user APK; admins use the Vercel `/admin` console.

## Updates

- The app checks `config/update` + the latest GitHub release on open.
- Update prompt shows version, message, and force flag.
- Force update blocks bot use until installed.
- Download buttons point at GitHub Release assets:
  `https://github.com/<owner>/<repo>/releases/latest/download/<asset>`.
- Vercel may proxy/cache the GitHub Releases API at `/api/release`.

## UI design phase (2026-12-05)

- Brand: **orange + black**.
- Public website: **download + updates only**.
- **Only admins sign in** to the site.
- **Users pay and manage plans inside the app.**
- Prototype: `web/` (Vite + React + TypeScript):
  - `/` public download/updates,
  - `/admin` admin login + console,
  - `/app` phone-frame app prototype with design controls.
- Approved screens then port to **Kotlin + Jetpack Compose**.

## Implementation order

1. Firestore schema + security rules (users/devices/plans/promos/announcements/payments/
   config), custom admin claim.
2. Cloudflare Worker: Paystack transaction init + webhook verification + Firestore REST
   activation.
3. Vercel TSX site + admin (Firebase Auth, Firestore SDK, GitHub release proxy).
4. App client: Firebase Auth, Android ID binding, Firestore plan/promo/announcement reads,
   Custom Tabs hosted checkout, update check, and a subscription gate that kills
   `NodeService` at expiry and blocks restart until renewal.
5. GitHub release pipeline for signed split APKs.
6. Port the approved TSX app screens to Kotlin/Compose.

## Superseded

- `cloud/` (Vercel Functions + Firebase Admin + Paystack + Firebase Storage) is deprecated
  and kept only as reference. Do not deploy it as the final backend.
