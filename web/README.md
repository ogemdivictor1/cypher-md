# CYPHER MD — website and in-app feeds

## Website and local review

The TSX site follows `website-ui-desktop.html`, `websute-ui-mobile.html`, `website-admin-panel.html` and `website-admin-panel-mobile.html` in `ui-implementation/`. `/` is a responsive, single-screen download portal; installation instructions open in a dialog. There is no public web account login or registration. The site uses the existing CYPHER MD emblem, local fonts and local release/category artwork.

On Windows, double-click **`web/Start Local Preview.cmd`** to start/reopen the website (Node 22+ and Java 21+; first setup can download the Firebase CLI/emulators). Open **http://127.0.0.1:3000/** on that computer. **http://127.0.0.1:3000/admin** requires a Firebase Auth account with `admin: true`, including on localhost. The independent `demo-cypher-review` workspace uses loopback Auth/Firestore emulators and fictional subscriber records. Its temporary login file on this Windows PC is `%LOCALAPPDATA%\Temp\opencode\cypher-website-local-sign-in.txt`. It is never served by Vite or included in `dist`.

The operations panel includes Overview, Announcements (create/edit/show/hide), Promos (create/edit/show/hide), Plan Prices (including a transactional 10% increase), Users & Subscriptions (search, paging, account details, manual extensions, block/unblock and device reset), read-only Payment History, and APK Releases. Counts and money come from the selected Firebase project: active access is labeled for the recent account window, revenue uses successful NGN receipts in the last 30 days and is marked as a lower bound if the 100-receipt window fills. Production download counts come from the latest GitHub release's APK assets; local downloads aren't tracked. Catalog edits persist to `plans`; APK v102 uses built-in base prices and reads **promotions and announcements** live. No checkout is enabled by this UI.

**Publish on `/admin` → Firestore → Updates / Promos in APK v102+.** No direct connection to a phone is necessary. An online device with the relevant screen open receives a snapshot as the data changes. A closed app reads the latest data when that screen is opened again. These are in-app feeds, not push notifications or WhatsApp broadcasts.

## Host the site on Vercel (recommended)

The site is a static Vite build. Vercel only serves the browser UI; **live promos and announcements still travel through Firestore**. `/admin` writes the `announcements`/`promos` collections with the Firebase Web SDK, and APK v102+ reads the same collections with the Android SDK. No APK change is required.

1. Import this repository in Vercel and set **Root Directory** to `web` so Vercel uses `web/vercel.json` (`npm run build` → `dist`).
2. Add `VITE_FIREBASE_APP_ID` and `VITE_FIREBASE_API_KEY` (from the Firebase **Web** app in project `cypher-md-aa391`) to the Vercel project's environment variables. This is a Web app config, not the Android `google-services.json`. Without these values the build looks for `/__/firebase/init.json`, which Vercel does not serve.
3. Deploy. The site is available at `https://<project>.vercel.app` (or your custom domain).
4. In **Firebase Console → Authentication → Settings → Authorized domains**, add that Vercel domain. Otherwise admin sign-in fails with `auth/unauthorized-domain`.
5. Deploy the feed rules and the two composite indexes once, from any machine:

   ```powershell
   npx firebase-tools login
   npx firebase-tools deploy --only "firestore:rules,firestore:indexes" --project cypher-md-aa391
   ```

   Wait for **Firestore → Indexes → Enabled** before testing the APK. `announcements` needs `(active, createdAt)`; `promos` needs `(active, expiresAt)`.
6. Grant the admin claim to the publisher account, then sign out and back in on `/admin`:

   ```powershell
   $env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\private\firebase-admin.json'
   node cloud/scripts/set-admin.mjs YOUR_VERIFIED_EMAIL --project cypher-md-aa391
   ```

   Keep the service-account JSON outside the repository. With the same credentials in `cloud/.env.local`, `node scripts/clear-feed.mjs` (run from `cloud/`) lists all `announcements`/`promos`; add `--apply` to delete them.

## Optional: Firebase Hosting instead of Vercel

1. Open the Firebase console for `cypher-md-aa391`. Check **Usage and billing → Spark**. Choose **Hosting** (the classic static product); its included `web.app` domain works without purchasing a domain. The APK already uses this project's Auth and Firestore. No Functions, App Hosting, Cloud Storage or Paystack configuration is needed for these feeds.
2. **Project settings → General → Your apps → Add app → Web (`</>`)**. Name it *CYPHER MD Publisher*. Use the existing Hosting site if the console offers to link it. The site can initialize from Hosting's public `/__/firebase/init.json`. Alternatively copy `web/.env.example` to `web/.env.local` and fill `VITE_FIREBASE_APP_ID` and `VITE_FIREBASE_API_KEY` from that **Web** app's SDK configuration, then rebuild. An Android config or service-account key is not a Web app config.
3. Open PowerShell in `C:\cypher-md-main` and run:

   ```powershell
   npm --prefix web ci
   npx firebase-tools login
   npx firebase-tools hosting:sites:list --project cypher-md-aa391
   npx firebase-tools deploy --only "firestore:rules,firestore:indexes,hosting" --project cypher-md-aa391
   ```

   Check the project name in the CLI. The Hosting predeploy hook rebuilds `web/dist`. The two composite indexes are for `active + createdAt` (posts) and `active + expiresAt` (promos). Wait for **Firestore → Indexes → Enabled** before testing the APK feeds. Do not delete unrelated production indexes if the CLI asks. Deploying just Hosting does not deploy rules or indexes.
4. Give **only your chosen verified account** the `admin: true` Firebase Auth custom claim. Signing into the Firebase CLI or owning its project does not automatically set this app claim. The existing trusted local helper works with Firebase Admin SDK credentials that have Firebase Auth administration access. If using a service-account JSON, keep it outside the repository. On the owner's PC, for example:

   ```powershell
   npm --prefix cloud ci
   $env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\private\firebase-admin.json'
   node cloud/scripts/set-admin.mjs YOUR_VERIFIED_EMAIL --project cypher-md-aa391
   ```

   This runs a local maintenance script, not a paid server. It preserves other claims. Use `--remove` to revoke this role. Never put this credential into `web/`, `VITE_*`, the APK, GitHub Releases or chat.
5. After deployment, open `https://cypher-md-aa391.web.app/admin` and sign in with the admin account's **app password** (sign out/in after granting the claim). Publish a post and a promo. On a verified account with v102 or later open **Updates**, **Promos**, or **Profile**. Keep the relevant tab open and hide the item on the website: it should disappear on the online phone. Checkout remains disabled; publishing an offer neither charges money nor grants entitlement.

## Data shared by the website and APK

| Collection | Document written by the publisher | Android behavior |
| --- | --- | --- |
| `announcements/{autoId}` | `title`, `message`, `category` (`release`, `promo`, `maintenance`), `active`, `createdAt` (server timestamp) | Up to 30 newest published posts, with the latest two on Profile. Category artwork is bundled in the APK. |
| `promos/{CODE}` | `label`, integer `percentOff` (1–100), `appliesTo` (`all` or a plan ID), `expiresAt` (Firestore Timestamp, end of chosen day UTC), `active`, `maxUses` (0 = unlimited), `uses`, `createdAt` | Up to 30 upcoming published offers. Inactive, expired, malformed and exhausted offers are excluded. Plan previews use the largest applicable discount. |

The website uses the Firebase Web SDK with a claim-checked administrator session. The APK uses the Android SDK independently. Rules permit verified app users to query `active == true` content and permit admins to manage hidden and published items. The user account and payment collections remain separate. Public visitors do not read Firestore. The retired `/app` and `/design/admin` routes are not mounted in either build; the mock store, pairing-runtime fixtures and local test APK are not distributed by Hosting.

## Cost and downloads

On [Spark Hosting](https://firebase.google.com/docs/hosting/usage-quotas-pricing), the documented no-cost allowances are **10 GB storage and 10 GB transfer/month**. [Firestore](https://firebase.google.com/docs/firestore/quotas) includes **1 GiB stored, 50,000 reads/day and 20,000 writes/day**, shared with APK authentication/entitlement usage. A snapshot is not free for unlimited phones: the initial result set and changed documents count as reads per listening client; reconnects can incur reads too. Listeners are bounded and detached when the relevant screen is no longer in the foreground. On Spark, reaching quotas can interrupt service; there is no automatic upgrade. Use the Firebase Usage dashboard.

The public homepage can run before a release exists and shows “APK coming soon.” For local review only, Vite exposes a fixed `app-debug.apk` on loopback, marked **Local test build**, with its actual version, size and SHA-256. When a **production-signed APK** is available on a public GitHub Release, set `VITE_RELEASES_REPO=owner/repository` at build time. The portal reads the latest public non-prerelease's `cypher-md-<code>-arm64-v8a.apk`, `-armeabi-v7a.apk`, or `-universal.apk` assets and uses actual GitHub download links, sizes and digests when available. APK bytes are not uploaded to Hosting.

## Local checks

```powershell
npm --prefix web run build
npx firebase-tools emulators:exec --config firebase/feed-emulators.json --project demo-cypher --only "auth,firestore" "node --test firebase/auth.test.mjs web/tests/content.test.mjs"
npx firebase-tools emulators:exec --project demo-cypher --only hosting "node --test web/tests/hosting.test.mjs"
```

The integration test uses two local Web SDK sessions: the actual publisher functions and a verified reader with the APK's queries. It checks live delivery, hiding and authorization. For interactive Vite development with emulators, use the **root** `firebase.json` default ports and `VITE_CONTENT_EMULATORS=true` in `web/.env.local`. Production never uses an emulator switch.

For the isolated website review, start `firebase emulators:start --config firebase/site-emulators.json --project demo-cypher-review --only auth,firestore` from the repository root. Run `node web/scripts/seed-local-review.mjs ABSOLUTE_PRIVATE_DIRECTORY` once, then run the Vite dev script in `web/` with `VITE_LOCAL_REVIEW=true`. The seed uses the fixed loopback review ports only and writes the random sign-in details to that private directory. Re-running the seed resets that emulator-only password. For browser checks, set `CHROMIUM_EXECUTABLE` to an installed Chrome/Edge executable and run `node web/tests/portal-browser.mjs PATH_TO_LOCAL_SIGN_IN_FILE` with the review running. This uses a separate headless browser session and blocks non-loopback requests.
