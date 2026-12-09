# CYPHER-MD account authentication

For publishing website announcements and promos to the app, see the [Spark Hosting and feed guide](../web/README.md). Deploy the content indexes as well as the rules for v102 and later.

The native app supports **Google and Email/Password** on both the sign-in and sign-up screens. Firebase owns the credentials; Firestore uses the Firebase UID for the profile, phone binding and future payment history. A new Google user creates a separate **CYPHER-MD password**; the app links it to the signed-in UID and proves it with a password sign-in before enrolling the phone. If setup is interrupted, the app resumes it. An existing email/password user can link a matching Google account from Profile. Password reset uses Firebase email links.

## Connect a real project

1. In Firebase Project settings, register Android package `com.cypher.md`. Add SHA-1 and SHA-256 for the actual APK signing certificate. Use the debug fingerprints for development and register the release fingerprints when the production key is ready.
2. Under Authentication → Sign-in method enable **Google** (set its support email) and **Email/Password**. Keep one account per email address. Set a minimum eight-character password policy and configure verification/reset email templates.
3. Create the default **Cloud Firestore** database in production mode. From the repo root, after logging into the correct Firebase account, run `firebase deploy --only firestore:rules --project YOUR_PROJECT_ID`. `firebase.json` selects `firebase/firestore.rules`, not the legacy Vercel scaffold.
4. **After** enabling Google and adding the fingerprints, download the Android **`google-services.json`** into `poc/android/app/google-services.json`. The Google Services plugin generates `default_web_client_id` from the **Web** OAuth client in that file. A Firebase service-account JSON is a different file and does not belong in the app.
5. From `poc/android` run `gradle :app:assembleDebug`. A debug build without configuration shows an unavailable-account screen; release builds require configuration and cannot use the emulator switch. Test both buttons on a Google Play-enabled Android device, including cancelling the picker, verifying an email, restarting partway through Google password setup, signing out, and using the other method.

## Email verification on Android

After a Google credential is accepted, a Google-only account goes directly to **Create your CYPHER-MD password**, including when resuming incomplete setup. This step alone never authorizes the bot. Onboarding and runtime reads use the same refreshed Firebase `email_verified` Boolean as the published rules, for the authenticated UID and matching email address. A verified Google user does not need an email link. If Firebase still reports an unverified address after password linking, the app sends the first verification email and only offers **Resend** after Firebase accepted a send. Returning to the app does not repeatedly send mail.

After an email/password sign-up, returning from the verification email (or tapping **I verified my email**) refreshes the Firebase user. The native **Email verified** confirmation appears once after verification and account/device enrollment succeed. **Continue to Bot Node** rechecks the account; **Sign in** in the switch-account footer signs out. Already-verified Google sign-ins and subsequent logins skip this notice.

## Password recovery on Android

Tap **Forgot password?** on the sign-in screen (an email need not already be entered). The request and resend screens use Firebase's enumeration-safe reset flow. An installed APK handles the project's HTTPS Firebase Hosting `/__/auth/links` App Links, verifies the password-reset code with Firebase, then shows the native new-password form. Invalid, expired or used links can request another email. Firebase's hosted web action handler remains the fallback when the OS does not open the app.

Use the default Firebase Hosting mobile link domain and keep the project's `<project-id>.firebaseapp.com` in Authentication → Settings → Authorized domains. Both signing fingerprints must be registered for the installed APK. See [Firebase Hosting email actions](https://firebase.google.com/docs/auth/android/passing-state-in-email-actions). In a device test open the email link both with the app closed and with it already running. Only a successful `confirmPasswordReset` completes the change. Google password enrollment shares the same native form but links the password to the current Google UID instead.

## Authorization and trial

- The server rules require verified identities. First enrollment atomically claims `users/{uid}` and `devices/{sha256(ANDROID_ID)}` using a **password-authenticated** session. `trialStartedAt` must equal Firestore's request time. The 30-day free trial is derived from that immutable timestamp. The client cannot grant itself an extension or record a successful payment.
- A trusted backend/admin can set `plan` and `planExpiresAt` (Firestore Timestamp) and set `status` to `blocked`. For a device reset, an admin atomically clears `activeDeviceKey` and removes the old device document. Preserve the user document and trial timestamp.
- The UI checks the profile and the runtime independently asks a non-exported main-process provider for a fresh, server-authorized device read before starting. The Node process receives no Firebase tokens. It stops at expiry and rechecks online every five minutes while running. This deliberately requires connectivity; the old preview login and cached expiry never authorize a start. A hashed Android ID is an installation-binding signal, not hardware attestation.
- Runtime data is scoped to the signed-in UID. Existing unowned POC data in `files/data` is preserved but not automatically assigned to a new account. Re-pair WhatsApp once under the intended verified account. Checkout is disabled until verified Paystack activation is connected.

## Local verification (no live credentials)

Use Node 22+, Java 21+ and the Firebase CLI. From the repo root:

```sh
firebase emulators:exec --project demo-cypher --only auth,firestore "node --test firebase/auth.test.mjs"
```

For an Android emulator use `firebase emulators:start --project demo-cypher --only auth,firestore` and build with `-PcypherAuthEmulator=true :app:assembleDebug`. That opt-in debug variant connects to `10.0.2.2:9099/8080`. The tests use the Auth emulator's mock Google identity and actual Firestore rules; the native Google account chooser and real mail delivery require the live-project device test above.
