# CYPHER MD

> **SEE IT. TOUCH IT. OBTAIN IT.**

CYPHER MD is a multi-device WhatsApp bot packaged as an Android app, backed by a Node.js engine and a Firebase-backed download website. A single deployment supports up to **2 paired phone numbers**.

---

## Repository layout

| Path | What it is |
|------|------------|
| `src/`, `public/`, `package.json`, `scripts/` | Node.js bot engine and local web dashboard (`Express` + `Socket.IO`) |
| `poc/android/`, `poc/scripts/`, `poc/android-entry.js`, `poc/youtube-po.browser.js` | Android app (Kotlin + `nodejs-mobile` runtime) and payload build scripts |
| `web/` | Vite + React + TypeScript download website (public site and admin console) |
| `firebase/`, `firebase.json` | Firestore rules/indexes and Firebase Hosting configuration |
| `AGENTS.md` | **Required** `node_modules` patch catalog and diagnostic logging rules |
| `opencode.md` | Development journal and current-state log |
| `.env.example` | Every environment variable the bot reads (no secrets) |

---

## Requirements

- **Node.js >= 22.12** (see `.nvmrc`) and npm
- Git
- Android builds: JDK 17+, Android SDK 35, NDK r27d, CMake 3.22.1, plus Bash and `zip` for the payload script (Linux/CI, or WSL/Git Bash on Windows)

---

## Bot (Node.js)

```bash
npm ci

# IMPORTANT: npm ci / npm update wipes the patched node_modules.
# Re-apply the Baileys patches documented in AGENTS.md before running.

# Optional: copy and edit environment values
cp .env.example .env

npm start
```

Open `http://localhost:3000`, enter a phone number in international format (`234XXXXXXXXXX`), then enter the pairing code under WhatsApp → Linked Devices.

**Do not run `npm update` without re-applying the patches in `AGENTS.md`.** `poc/scripts/build-payload.sh` verifies the patch markers and fails the build if any are missing.

---

## Android app

The app bundles the bot payload into a `nodejs-mobile` runtime. The Gradle wrapper is checked in.

```bash
npm ci
# Re-apply the AGENTS.md patches first.

bash poc/scripts/fetch-nodejs-mobile.sh          # Linux/CI
SHARP_MODE=skip bash poc/scripts/build-payload.sh # produces poc/out/bot-payload.zip

# Stage the payload/runtime into the app (see poc/README.md), then:
cd poc/android
./gradlew :app:assembleDebug        # Windows: .\gradlew.bat :app:assembleDebug
```

Not committed (provide locally or via CI): `poc/android/local.properties`, `poc/android/app/google-services.json`, `app/src/main/assets/bot-payload.zip`, and `app/libnode/bin/*/libnode.so`. See `poc/README.md` for the full build contract.

---

## Website (`web/`)

```bash
cd web
npm ci
npm run build      # tsc --noEmit && vite build
npm run dev        # local preview
```

The site is deployed on **Vercel** (project root `web`, see `web/vercel.json`). It talks to Firestore directly for live promos/announcements, so deploy the rules and indexes once:

```bash
npx firebase-tools deploy --only firestore:rules,firestore:indexes --project cypher-md-aa391
```

Add the Vercel domain under Firebase Authentication → Authorized domains, and set `VITE_FIREBASE_APP_ID` / `VITE_FIREBASE_API_KEY` in Vercel. See `web/README.md`.

---

## Secrets and private data

Never commit any of the following (already covered by `.gitignore`):

- `.env`, `warp.conf`, `licenses.json`
- `google-services.json`, `local.properties`, `*.jks`, `*.keystore`
- `auth_info/`, `allowed_numbers.json`, `vv_data_*.json`, `contacts_*.db*`
- `viewonce_media/`, `status_media/`, runtime logs, built APKs/payloads

Rotate any credential that was ever committed or shared.

---

## License

Proprietary — all rights reserved. See [LICENSE](LICENSE).
