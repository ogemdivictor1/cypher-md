# CYPHER MD cloud (Vercel + Firebase + Paystack)

Production gateway for the phone-hosted CYPHER MD app. The bot runtime and WhatsApp
session never leave the phone; this project only issues account, device, plan, payment,
download, and update decisions.

Source of truth for the design: `../poc/ONLINE_ARCHITECTURE.md`.

## Layout

```
cloud/
  api/                 Vercel serverless functions
    config.js          public Firebase web config + plan catalog
    health.js          config sanity check
    session.js         login -> device binding -> entitlement
    me.js              profile, entitlement, payments, announcements
    heartbeat.js       app telemetry + force-update flag
    paystack-init.js   create Paystack checkout
    paystack-webhook.js verified + idempotent activation
    update.js          latest APK metadata per ABI
    download.js        signed APK redirect
    admin.js           admin users/promos/announcements/updates/stats
  lib/                 shared server code (Admin SDK, auth, entitlement, Paystack)
  (UI lives in ../web/ — the TSX design prototype; this project is the API)
  scripts/             key generation, admin claims, syntax check
  firestore.rules      clients denied; server-only access
  storage.rules        clients denied; signed URLs only
  firestore.indexes.json
  .env.example
```

## What the APK is allowed to do

- The APK never decides premium/plan access.
- The APK sends a hashed Android ID; the server binds one active phone per account.
- The APK may cache the server-issued entitlement token for offline display, but the
  online check is authoritative.
- Entitlements are signed with ECDSA P-256. Keep the private key on the server and embed
  only the public key in the APK.

## Setup

### 1. Firebase

1. Create a Firebase project (Blaze is recommended if you need Storage; Spark works for Auth/Firestore).
2. Authentication -> Sign-in method -> enable **Email/Password**.
3. Firestore Database -> create in production mode.
4. Storage -> create a bucket.
5. Project settings -> General -> add a **Web app**, copy its config.
6. Project settings -> Service accounts -> generate a new private key (JSON).

### 2. Local env

```bash
cd cloud
cp .env.example .env.local
npm install
npm run gen-keys
```

Paste the generated `ENTITLEMENT_PRIVATE_KEY` / `ENTITLEMENT_PUBLIC_KEY` into `.env.local`.
Fill the Firebase Admin, Firebase Web, Paystack, `DEVICE_PEPPER`, and `ADMIN_EMAILS` values.
Never commit `.env.local`.

### 3. Deploy rules

Using Firebase CLI (or paste the files in the Firebase console):

```bash
firebase deploy --only firestore:rules,firestore:indexes,storage
```

### 4. Deploy to Vercel

```bash
npx vercel
```

Set the same env vars in the Vercel project (Project -> Settings -> Environment Variables),
then deploy:

```bash
npx vercel --prod
```

The UI is the TSX project in `../web/` (Vite + React), not this API project. Run it locally
with `npm install && npm run dev`, or build it with `npm run build`. For one Vercel
deployment, either add `web/` as a second project or copy `web/dist` into this project's
static output before deploying. The public UI is download/updates only; admins sign in at
`/admin`; users pay and manage plans inside the app.

Add the Vercel domain (and `localhost` for dev) under Firebase Authentication ->
Settings -> Authorized domains.

### 5. First admin

Sign up on the deployed site, then grant the admin claim:

```bash
npm run set-admin -- you@example.com
```

Sign out and back in. `/admin` now works. Admin access also accepts any email listed in
`ADMIN_EMAILS`.

Optionally create a first announcement:

```bash
npm run seed -- "Welcome to CYPHER MD"
```

### 6. Paystack

1. Create a Paystack account and copy the public/secret keys into the env.
2. Set the webhook URL to `https://<your-domain>/api/paystack/webhook`.
3. For live testing use test keys and Paystack test cards; success events hit the webhook.

Payments are activated only after the webhook verifies the Paystack signature and the
transaction via the Paystack API, with a Firestore transaction that makes duplicate events
a no-op.

### 7. Publish APKs

1. Build signed split release APKs (`arm64-v8a`, `armeabi-v7a`) with the same
   `applicationId`, signing key, and `versionCode`.
2. Upload them to Firebase Storage, e.g.
   `apks/cypher-md-80-arm64-v8a.apk` and `apks/cypher-md-80-armeabi-v7a.apk`.
3. In `/admin` -> Updates, set `versionCode`, `versionName`, message, force flag, and the
   two Storage paths + sizes. This writes `updates/latest` and `updates/{versionCode}`.
4. `/api/download` signs a 10-minute URL and redirects. The download page always offers
   both ABIs and highlights the recommended one from client hints.

## Firestore schema

- `users/{uid}`: email, status, plan, planStartedAt, planExpiresAt, activeDeviceKey,
  activeDevice, lastSeenAt, lastAppVersion, lastAbi, lastBotState, lastVersionCode.
- `devices/{deviceKey}`: uid, info, createdAt, lastSeenAt. One Android ID maps to one uid.
- `payments/{reference}`: uid, plan, amount, amountKobo, currency, status, promo,
  percentOff, createdAt, paidAt, gateway fields.
- `promos/{CODE}`: percentOff, maxUses, uses, active, expiresAt.
- `announcements/{id}`: message, active, createdAt.
- `updates/latest` and `updates/{versionCode}`: version metadata + per-ABI Storage paths.

## API summary

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `GET /api/config` | public | Firebase web config, plans, Paystack public key |
| `GET /api/health` | public | which env groups are configured |
| `POST /api/session` | Firebase ID token | web login or Android device binding + entitlement |
| `GET /api/me` | Firebase ID token | profile, entitlement, payments, announcements |
| `POST /api/heartbeat` | Firebase ID token | last-seen, metrics, force-update |
| `POST /api/paystack-init` | Firebase ID token | create checkout or activate a 100%-off promo |
| `POST /api/paystack-webhook` | Paystack signature | verify + activate plan idempotently |
| `GET /api/update` | public | latest version per ABI |
| `GET /api/download` | public | signed APK redirect |
| `GET/POST/PATCH/DELETE /api/admin` | admin claim/email | stats, users, promos, announcements, updates |

## Android integration (next slice)

Point the app at the deployed origin and:

1. Sign in with Firebase Auth (email/password) using the web API key.
2. Send `POST /api/session` with `{ client: 'android', device: { androidIdHash, installId,
   abi, appVersion, model, brand, manufacturer, board, hardware, fingerprint, screen, cpu } }`.
   `androidIdHash` is `SHA-256(Settings.Secure.ANDROID_ID)` hex.
3. Verify the returned entitlement token with the embedded `ENTITLEMENT_PUBLIC_KEY`
   (ECDSA P-256 / SHA-256, token format `base64url(header).base64url(payload).base64url(sig)`).
4. Start `NodeService` only when `entitlement.active` is true. Stop it when the plan
   expires or the account is blocked.
5. Call `/api/heartbeat` periodically and on app open; honour `forceUpdate`.
6. Handle `409 DEVICE_MISMATCH` / `403 DEVICE_IN_USE` by showing the bound device and
   telling the user to contact an admin (self-service recovery codes are a later slice).

## Notes / TODO

- Recovery-code flow for changing phones (admin reset is implemented).
- Automate APK upload to Storage (Admin SDK + CI) instead of the manual path form.
- Native Kotlin login/profile is the next implementation slice; this project is ready for it.
- Keep the debug APK private; distribute signed release builds only.
