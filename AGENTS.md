# Custom Patches

## Diagnostic logging rule

- Always log **exact errors** before adding fallbacks or changing behavior: endpoint/URL, HTTP status, response shape/types/lengths, `error.message`, and stack when available.
- Never reduce a failure to a generic phrase such as `No integrity token`; include every attempt and preserve the raw error text.
- Do not log secrets, tokens, creds, keys, or full token-bearing bodies; log booleans, lengths, types, and short sanitized snippets only.
- Mirror exact diagnostics in both the server runtime log and browser console when a browser/Node bridge is involved.
- Applies especially to YouTube PO token flows (`GenerateIT`, challenge fetch, WebView bridge), Baileys pairing, and command failures.

## `addressing_mode: 'lid'` for 1:1 LID sends

**File**: `node_modules/@lordmega/baileys/lib/Socket/messages-send.js`

**Problem**: WhatsApp LID-addressed contacts silently drop 1:1 messages because the stanza was missing `addressing_mode: 'lid'` and `recipient_pn` attributes.

**Fix** (lines 585-595):
```js
} else if (isLid) {
    let recipientPn;
    try {
        recipientPn = await signalRepository.lidMapping.getPNForLID(jid);
    } catch (e) {
        logger.debug({ err: e?.message }, 'getPNForLID failed');
    }
    logger.debug({ jid, recipientPn }, 'LID 1:1 send - resolved recipient_pn');
    if (!recipientPn) {
        const { user } = jidDecode(jid);
        try {
            const pns = await signalRepository.lidMapping.getPNsForLIDs([jid]);
            recipientPn = pns?.[0]?.pn;
            logger.debug({ jid, pnsResult: pns }, 'getPNsForLIDs fallback');
        } catch (_) {}
    }
    additionalAttributes = {
        ...additionalAttributes,
        addressing_mode: 'lid',
        ...(recipientPn && { recipient_pn: recipientPn })
    };
}
```

**Upstream tracking**: WhiskeySockets/Baileys PR #2692 (frndchagas, Jul 2026) — "fix: route pn sends to mapped lid". Check if `@lordmega/baileys` has updated past this commit before deleting this patch.

**Re-apply after**: `npm update @lordmega/baileys`

---

# Bot Features

## Anti-Status (`.antistatus on|off`)

**Detection**: Checks `msg.message?.groupStatusMentionMessage` on the **raw** (pre-normalization) message object. When a group member tags the group in their WhatsApp status, the server sends a `groupStatusMentionMessage` with `msg.key.participant` = the uploader's JID.

**Enforcement**: Tracks `<group>:<sender>:<date>` counts. 3 strikes per day = auto-kick. Warning is a tag+mention with remaining count. Counter resets daily (date-based key). State is persisted via `saveSessionData`/`loadSessionData`.

**Files**: `src/bot.js` — state props `antistatusEnabled` (Map), `antistatusCounts` (Map); command handler at line 1028; detection at line 1693.

---

## Admin check uses `areJidsSameUser` + LID

**Problem**: Group metadata can identify participants by LID (`@lid`) or phone JID (`@s.whatsapp.net`) with different digit strings. Old `normalizeJid` comparison only checked phone JID.

**Fix**: Use Baileys' `areJidsSameUser()` and compare against **both** `conn.user?.id` (phone JID) and `conn.user?.lid` (LID). Applied in all 3 admin check sites: permission block (line 1358), antilink handler (line 968), and antilink enforcement bypass (line 1614).

---

## Anti-link / Anti-status state persistence

**Problem**: `antilinkEnabled`, `antilinkWarnings`, `antistatusEnabled`, `antistatusCounts` were in-memory only — lost on every reconnect/restart.

**Fix**: Added load/save in `loadSessionData` and `saveSessionData`.

---

## Anti-spam variable reference bug

**Problem**: Line 1641 used `antilinkWarnings` (without `_s.` prefix) instead of `_s.antilinkWarnings`, throwing a silent `ReferenceError`.

**Fix**: Changed to `_s.antilinkWarnings`.

**File**: `node_modules/@lordmega/baileys/lib/Utils/decode-wa-message.js`

**Problem**: When a view-once message arrives at a linked device, the server sends two stanzas — Stanza 1 (`enc`) with full media metadata, and Stanza 2 (`unavailable`) as a fanout placeholder. Stanza 1 was decoded but `key.isViewOnce` was never set, making the VV indistinguishable from regular media in `messages.upsert`.

**Fix** (after line 289):
```js
// PR #2435: Detect view-once media on Stanza 1 (enc) for linked devices
if (!fullMessage.key?.isViewOnce) {
    const vvInner = msg.viewOnceMessage?.message || msg.viewOnceMessageV2?.message || msg.viewOnceMessageV2Extension?.message;
    if (vvInner && (vvInner.imageMessage?.viewOnce || vvInner.videoMessage?.viewOnce || vvInner.audioMessage?.viewOnce)) {
        fullMessage.key.isViewOnce = true;
    }
}
```

**Upstream tracking**: WhiskeySockets/Baileys PR #2435 (rsalcara, Mar 2026). Check if `@lordmega/baileys` has updated past this commit before deleting this patch.

**Re-apply after**: `npm update @lordmega/baileys`

---

## `mediatype` attribute missing on `enc` node for VV sends

**File**: `node_modules/@lordmega/baileys/lib/Socket/messages-send.js`

**Problem**: `getMediaType()` checks `message.imageMessage`, `message.videoMessage`, etc. directly. When sending VV media, `generateWAMessageContent` wraps the media inside `viewOnceMessage.message`, so `message.imageMessage` is `undefined` at the top level. The `mediatype` attribute was missing from the `enc` node, causing WA servers to silently drop view-once video and audio.

**Fix** (at start of `getMediaType`):
```js
// PR #2435: Unwrap view-once wrappers so mediatype is populated for VV sends
const vvInner = message.viewOnceMessage?.message || message.viewOnceMessageV2?.message || message.viewOnceMessageV2Extension?.message;
if (vvInner) message = vvInner;
```

**Upstream tracking**: WhiskeySockets/Baileys PR #2435 (rsalcara, Mar 2026). Check if `@lordmega/baileys` has updated past this commit before deleting this patch.

**Re-apply after**: `npm update @lordmega/baileys`

---

## Per-number Normal/Business pairing selector

**Files**: `src/server.js`, `src/pair.js`, `src/bot.js`, `public/index.html`

**Behavior**: The UI is dashboard → account type → pairing. Each of the max-2 slots stores `{ number, accountType }` in `allowed_numbers.json`; legacy string entries default to `normal`. `request-code` accepts `{ number, accountType }`, persists it before pairing, and `confirm-code`/auto-restore/reconnect pass the same type into `startBot()`. Mixed slots are allowed.

**Identity**: `normal` uses `Browsers.android('14')` (`ANDROID/ANDROID_PHONE`, no `webInfo`); `business` uses `Browsers.androidBusiness('14')` (`SMB_ANDROID/ANDROID_PHONE`, `webInfo` present). Account type is fixed at registration; changing it requires removing and re-pairing.

**Note**: Business can still fail with upstream `stream:error 516` after `pair-success` (Baileys issue #2935); the selector does not bypass a server-side rollout block.

---

## Android-class companion registration for view-once receive

**Files**: `node_modules/@whiskeysockets/baileys/lib/Utils/browser-utils.js`, `node_modules/@whiskeysockets/baileys/lib/Utils/validate-connection.js`, `node_modules/@whiskeysockets/baileys/lib/Socket/socket.js`

**Problem**: Installed WhiskeySockets Baileys has no `Browsers.android()` preset and registers as a web-class companion. Since Nov 2026 WhatsApp withholds view-once media from web-class companions, so `.vv` receives only stubs with no media URL.

**Fix**: Port PR #2201/#2393 behavior: add `Browsers.android(apiLevel)`/`isAndroidBrowser`, map `Android` to `ANDROID_PHONE` in registration, use true `ANDROID` UserAgent with no `webInfo` for phone-class login, and send `companion_platform_id=1` with display `Chrome (Mac OS)` for pairing codes. `src/pair.js` and `src/bot.js` use `Browsers.android('14')`.

**Requirement**: Existing sessions must be cancelled/re-paired; changing browser identity alone does not reclassify an already registered companion.

**Upstream tracking**: WhiskeySockets/Baileys PR #2393 (closed/stale) and #2201 (merged after installed rc13); issue #2930 documents the server-side VV change.

**Re-apply after**: `npm update @whiskeysockets/baileys`

---

## Runtime login identity must match pairing identity

**File**: `node_modules/@lordmega/baileys/lib/Utils/validate-connection.js`

**Problem**: The earlier `MACOS` workaround made Business pairing succeed but registered a web-class companion, so WhatsApp withholds view-once media. Pairing and runtime must both declare the same true phone-class Android identity.

**Fix**: For `Browsers.android('14')`, both packages emit `UserAgent.Platform.ANDROID` (`0`), omit `webInfo`, keep `DeviceProps.PlatformType.ANDROID_PHONE` (`16`), and log `[BAILEYS-IDENTITY]` with node/kind/platform fields. `Browsers.androidBusiness('14')` remains an opt-in that emits `SMB_ANDROID` (`10`) with `webInfo` for Business experiments.

**Requirement**: Existing sessions must be cancelled/re-paired; changing identity alone does not reclassify an already registered companion.

**Re-apply after**: `npm update @lordmega/baileys`

---

## Trace logging for identity, pairing, and view-once

**Files**: `node_modules/@whiskeysockets/baileys/lib/Utils/validate-connection.js`, `node_modules/@lordmega/baileys/lib/Utils/validate-connection.js`, `node_modules/@lordmega/baileys/lib/Utils/decode-wa-message.js`, `src/pair.js`, `src/bot.js`

**Logs**: `[BAILEYS-IDENTITY]`, `[TRACE] pair.identity`, `[TRACE] pair.open`, `[TRACE] bot.identity`, `[TRACE] bot.creds`, `[VV] upsert`, `[VV] unavailable`, `[VVD] decode`.

**Use**: confirm `userAgentPlatform=0`, `devicePlatformType=16`, `hasWebInfo=false`, then follow VV from decode/cache to `.vv`. Logs intentionally omit keys, tokens, and credentials; media-key/log presence is logged only as byte count or boolean. `poc/scripts/trace.ps1` prints only `registered`, `me.id`, `me.lid`, and `platform` from creds, never raw JSON.

---

## SMB Android Business companion identity for view-once receive

**Files**: `node_modules/@whiskeysockets/baileys/lib/Utils/browser-utils.js`, `node_modules/@whiskeysockets/baileys/lib/Utils/validate-connection.js`, `node_modules/@lordmega/baileys/lib/Utils/browser-utils.js`, `node_modules/@lordmega/baileys/lib/Utils/validate-connection.js`

**Problem**: v27 paired a WhatsApp Business account (`platform: "smba"`) with Android-class `UserAgent.Platform.MACOS=24`; runtime connected, but incoming view-once media stayed as `[VVD] unavailable attrs={"type":"view_once"}` with no `url`/`directPath`. WhiskeySockets issue #2782 reports Business accounts require `UserAgent.Platform.SMB_ANDROID=10`, `webInfo` present, and `companion_platform_id=1`; `DeviceProps.PlatformType.ANDROID_PHONE=16` must remain unchanged.

**Fix**: Added explicit `Browsers.androidBusiness('14')` opt-in to both packages. For that browser flavor, `getUserAgent()` emits `SMB_ANDROID`; `getPlatformType()`/`getPlatformId()` still map to `ANDROID_PHONE`; pairing keeps Chrome companion id/display. The SMB flavor rejected this project's Business account (`platform: "smba"`) with "couldn't link device", so `src/pair.js` and `src/bot.js` use the true Android `Browsers.android('14')` path; the SMB patch remains available for further Business VV study.

**Requirement**: Existing sessions must be cancelled/re-paired; changing browser identity alone does not reclassify an already registered companion.

**Upstream tracking**: WhiskeySockets/Baileys issue #2782 (closed/stale) and PR #2393.

**Re-apply after**: `npm update @whiskeysockets/baileys` and `npm update @lordmega/baileys`

---

## `.removeunreact` group cleanup

**File**: `src/bot.js`

**Behavior**: reply to a group message with `.removeunreact`; bot lists everyone who reacted and everyone who will be removed, but removes nobody until the same reply is repeated as `.removeunreact confirm` within 5 minutes. Owner/sender and bot identities are protected. `.removeunreact force` allows preview when no human reactions were tracked.

**Reaction tracking**: `reactionStore` is keyed by `<group>:<message-id>`. `messages.reaction` adds/removes live reactions. `messaging-history.set` and `messages.upsert` also ingest any `msg.reactions` already attached to a message, so reactions delivered with message history are counted after reconnect/restart. A reaction cleared by any source removes the matching stored entry. WhatsApp/Baileys still do not provide a public historical reaction query for arbitrary old messages that are never delivered to the socket.

**Identity handling**: `buildReactionAliasMap()` maps each group participant's `p.id`, `p.phoneNumber`, `p.lid`, and digit-only aliases to the participant object. `canonicalReactionParticipant()` resolves LID or JID reactor keys through that map, then `resolveJid()` as fallback. `identityAliases()`/`sharesAlias()` compare every known JID/LID/digit alias so unresolved raw reactors still count and protected users are not removed. Removal always uses `p.id` from group metadata; listing/mentions prefer phone JID when available and fall back to LID.

**Logs**: `[REACT] source=live|stored` for tracked/cleared reactions, stored-history ingest counts, and `[UNREACT]` for each removal plus the final summary.

---

## `???` private view-once reveal

**File**: `src/bot.js`

**Behavior**: bare `???` is owner-only. Reply to a view-once/media message with `???`; the bot reveals it with the same cache/`rvo`/download-fallback path as `.vv`, but sends the result only to the owner DM. For server stubs with no media, the bot sends `?` as a quoted prompt and waits for the target's re-send, then reveals that re-send to owner DM.

**Identity handling**: uses `getCommandContextInfo()` so the reply can be text, media, button, template, list, poll, or event shaped. There is no bot-owned premium gate; owner-sent and bot/`fromMe` `???` both use the same reveal path.

**Pending re-send matching**: a re-sent view-once gets a new `msg.key.id`, so pending reveals are also keyed by `<chat>|<sender digits>`. Non-media messages from the target do not consume the pending key; only a media-bearing re-send is matched and revealed.

---

## Pairing flow restored to v33 behavior

**File**: `src/pair.js`

**Behavior**: `pairWithWhiskey()` requests the pairing code after the original fixed 3-second delay, uses `Browsers.android('14')`, keeps the 515 same-code restart, and uses the original 120-second pairing timeout. There is no `pair-device` readiness gate, no `MAX_PAIR_TRIALS`, and no custom-code retry loop.

**Auto-complete**: `src/server.js` starts the bot as soon as the pending pairing resolves with registered creds, so the user does not need to tap `CHECK LINK NOW` or leave/reopen the app. The manual/resume confirm path remains as a fallback and is guarded by `pairCompletions` to prevent a double start.

**Reason**: v34 readiness/retry and v35 `lidDbMigrated` changes did not produce a stable runtime connection, so the user asked to restore the earlier v33 pairing flow.

**Logs**: `[TRACE] pair.identity`, `[TRACE] pair.creds`, `[PAIR] code:`, `[TRACE] pair.code`, `[TRACE] pair.close`, `[TRACE] pair.finish`.

---

## Cookieless `.play` with WebView PO token

**Files**: `src/youtube.js`, `src/bot.js`, `src/server.js`, `poc/youtube-po.browser.js`, `public/youtube-po.bundle.js`, `poc/android-entry.js`, `poc/scripts/build-payload.sh`

**Behavior**: `.play` now searches/download audio through `youtubei.js`, with `yt-search`/yt-dlp kept only as fallbacks. Node cannot generate a BotGuard PO token reliably with a fake DOM, so the Android WebView mints session and per-video content-bound PO tokens using real Chromium canvas, then posts them to local endpoints (`/api/youtube/po-challenge`, `/api/youtube/po-integrity`, `/api/youtube/po-request`, `/api/youtube/po-token`).

**Runtime requirement**: `poc/android-entry.js` sets `YOUTUBE_WEBVIEW_PO_TOKEN=1`; the WebView page includes `/youtube-po.bundle.js`. On desktop, `.play` still works without cookies where YouTube clients allow it; set `YOUTUBE_AUTO_PO_TOKEN=1` only for the experimental Node-side shim. yt-dlp fallback still requires `YT_DLP_ENABLED` and a usable binary.

**Verified**: YouTube Music/video search works cookieless from Node; direct download without a valid PO token is blocked; Node-side minimal BotGuard shim cannot mint a valid token; challenge endpoint returns visitor data, challenge, and interpreter script. Full Android download still needs device testing after rebuild.

---

## Deferred online architecture

**File**: `poc/ONLINE_ARCHITECTURE.md`

**Status**: final stack agreed 2026-12-05 — **Firebase** (Auth email/password + Firestore user records/devices/plans/promos/announcements/payments/config), **Cloudflare Worker** (Paystack webhook verification + Firestore activation only), **GitHub Releases** (signed split APK assets + update source), **Vercel** (official website: download/updates only; admin console; optional GitHub release proxy). Everything user-facing (profile, plans, promos, announcements, payment, locked bot) is in the APK. UI design prototype is running in `web/` (Vite + React + TSX, orange/black). The earlier `cloud/` Vercel-Functions API scaffold is **deprecated**. Live credentials, Worker, release pipeline, and Kotlin/Compose port are pending. `.play` work is complete (v79).

**Includes**: Vercel/Firebase/Paystack split, split 32-bit/64-bit APK rules, ABI download fallback, account/device binding, plan/payment rules, removal of bot-owned premium/license system, profile/admin/update flows, and implementation order.

**No-billing launch update:** Use classic Firebase Hosting on Spark for `web/dist`. `/admin` publishes announcements and promos through Firebase Auth (`admin: true`) and the v102+ APK reads the published Firestore feeds in the foreground. The broader admin design remains development-only. See `web/README.md` for setup, rules/indexes, tests and quota limits.

---

## MEGA-BAILEYS newsletter annotation on images/video

**File**: `node_modules/@lordmega/baileys/lib/Utils/messages.js`

**Problem**: `prepareWAMessageMedia()` unconditionally set `uploadData.annotations = mediaAnnotation`, injecting a hardcoded `MEGA-BAILEYS` newsletter (`120363427176654579@newsletter`, name `MEGA-BAILEYS`, accessibility text `@MEGA-BAILEYS`, contentType UPDATE) into every image and video upload. On posted statuses, tapping the image showed "View channel", opening the fork author's channel.

**Fix** (in `prepareWAMessageMedia`, ~line 96): removed the annotation assignment:
```js
// before
if (uploadData.image || uploadData.video) {
    uploadData.annotations = mediaAnnotation;
}
// after: removed
```
The `mediaAnnotation` const remains but is unused; uploads now carry no newsletter annotation.

**Requirement**: Restart the bot after editing node_modules (Node caches the module). Already-posted statuses keep the old annotation until revoked or expired.

**Re-apply after**: `npm update @lordmega/baileys`

**Upstream**: fork-only injection (not in WhiskeySockets Baileys); no upstream fix expected.

---

## Named posted statuses + `.aus revoke`

**File**: `src/bot.js`

**Behavior**: `.aus post [item] [name]` stores each posted status under a user-chosen name (duplicate active names rejected). The stored key now includes the **posting device** (`participant`) so a later revoke can reference the original message. `.aus list` shows saved items and posted statuses; `.aus posted` lists only posted. `.aus revoke <name|status-id>` queues a background job: stored/current posts are revoked with a chunked `statusJidList` audience (`AUS_REVOKE_CHUNK_SIZE`, default 200), while raw IDs try cheap key variants. `.aus revokeall` revokes all stored posts only (legacy pre-feature IDs are left to expire). Before unpair/re-pair, `cancelFormerSession` and the admin unpair route call `revokePostedStatusesBeforeUnpair()` so the posting device revokes its stored statuses before its auth is deleted. Keys persist in state `autoUpdateStatus.posted` (cap 50).

**Delete path**: `.aus revoke`/`.aus revokeall` queue a **background** `runStatusRevokeJob` (never awaited by the command) and immediately reply, so other commands stay independent. Stored/current posts are revoked with a **chunked** `statusJidList` (default 200 recipients per send, `AUS_REVOKE_CHUNK_SIZE`) so the audience is encrypted without one huge transaction; raw IDs try cheap key variants. A revoke without `statusJidList` is acked but may not reach recipients, so old pre-feature posts may only disappear at the 24h status expiry. **Confirmed 2026-12-04:** chunked audience revoke deleted a status posted by device `:44` from the re-paired `:45` session (80/80 chunks, 0 failed, 512s) — the audience is the key requirement, not the storing device. After a successful chunked revoke, the posted record is removed automatically; `.aus forget <name|status-id>` removes a record without touching WhatsApp. Logs: `[AUS] revoke.queue`, `revoke.job.start`, `revoke.job.audience`, `revoke.chunk.ok/failed`, `revoke.try.ok/failed`, `revoke.forget`, `revoke.target.done`, `revoke.job.done`.

**Logs**: `[AUS] post.start ... name=`, `[AUS] post.ok ... name=`, `[AUS] post.late-registered`, `[AUS] revoke.start`, `[AUS] revoke.ok`, `[AUS] revoke.failed`.

---

## Status audience / LID sources

- `knownContacts` is fed by `messaging-history.set` (`history.contacts`), `contacts.upsert`, and `contacts.update`.
- `Utils/history.js` builds a contact from **every conversation/chat** (`for (const chat of item.conversations)`), not the phone address book. Logs confirm `[SYNC] set syncType=3 chats=301 contacts=301`.
- `ingestKnownContacts` only adds; it ignores `isLatest` and never prunes, so removed/old contacts stay forever. Baileys' own store deletes old contacts when `isLatest`.
- `normalizeKnownContactJid` uses `contact.id` only and drops `contact.phoneNumber` and `contact.lid`.
- Baileys stores group-participant LID↔PN mappings internally (`Socket/groups.js:26` on group metadata, `Socket/messages-recv.js:667` on participant add/promote/demote). The bot's local `lidToPhone` (only ~753 entries) does **not** ingest those, nor `history.lidPnMappings` / `lid-mapping.update`.
- Group senders still enter `knownContacts` via `Socket/chats.js:940` `contacts.update` (pushName) using the participant JID, so people you only share groups with **who message** can receive statuses.
- Observed state: 17,510 knownContacts = 5,211 PN + 12,299 LID; only 218 PN/LID pairs merged; 12,081 LID-only; resolved status audience ~15,953 unique LIDs.

## 2026-12-04 - `CB:status` handler for top-level status stanzas

**File**: `node_modules/@lordmega/baileys/lib/Socket/messages-recv.js`

**Problem**: WhatsApp delivers some statuses as top-level `<status>` stanzas (new delivery path). The fork only registered `CB:message`, `CB:receipt`, `CB:call`, `CB:notification`; there was no `CB:status` handler, so those statuses were dropped and `.autostatusview` / `.autostatuslike` never saw them. The bot's `[FRAME]` logger also omits the `status` tag, so they were invisible in logs.

**Fix**: add `['status', handleMessage]` to `offlineNodeProcessor`, and register:
```js
ws.on('CB:status', async (node) => {
    console.log(`[STATUS-RECV] tag=status from=... id=... participant=... participant_pn=... type=... offline=...`);
    await processNode('status', node, 'handling status', handleMessage);
});
```
`buildAckStanza` sets `class: tag`, so the ack is already `class=status`.

**Verified**: `[STATUS-RECV] ... participant_pn=2348144951254@s.whatsapp.net` → `[STATUS] event=incoming` → `[STATUS] event=view.call-resolved`. Auto-like then requires `autoStatusLike=true` (state was toggled off).

**Re-apply after**: `npm update @lordmega/baileys`

**Upstream**: WhiskeySockets issue #2858 / PRs #2883, #2904; fork does not include a `CB:status` handler.

## Automatic info channel follow + group join on connect

**File**: `src/bot.js` (`scheduleInfoAutoJoin`, `resolveInfoChannelJid`), `.env`, `node_modules/@lordmega/baileys/lib/Socket/mex.js`

**Behavior**: after `[CONN] ready`, each paired account automatically:
- follows `INFO_CHANNEL_JID` (channel JID or `https://whatsapp.com/channel/<code>` link) via `newsletterFollow`, and
- joins `INFO_GROUP_INVITE` (`https://chat.whatsapp.com/<code>` or raw code) via `groupAcceptInvite`.

Runs once per socket, 10s after connect, non-blocking. Logs `[INFO-JOIN] phone=... channel=ok|failed|skip group=ok:<jid>|failed|skip`. No user tap.

**Channel verified 2026-12-04**: link `https://whatsapp.com/channel/0029VbA01pgK5cDNe59xFk0g` resolved to `120363432982600401@newsletter`; both accounts logged `channel=ok`.

**MEX patch**: `newsletterMetadata`/`newsletterFollow` responses can be non-JSON binary containing the JID (seen as `.z120363432982600401@newsletter...`). `mex.js` now catches JSON parse failure and returns `{ id }` extracted from `/(\d{10,})@newsletter/`. Re-apply after `npm update @lordmega/baileys`.

**Group**: set `INFO_GROUP_INVITE` to enable; pending user invite link.

## Per-number local storage (contacts + caches)

**Files**: `src/contact-store.js`, `src/bot.js`, `poc/android-entry.js`

- Each paired number now has its own `contacts_<number>.db` in app data (built-in `node:sqlite`, WAL mode). Tables: `contacts(jid, kind, digits)`, `lid_map(lid, pn)`.
- On load, existing `vv_data` contacts/LID mappings are migrated into the DB, then saved without them. `vv_data_<number>.json` is settings-only now (observed **1,138 bytes**, down from ~451 KB).
- `lidToPhone`, `viewOnceCache`, and `reactionStore` are now per-number state, not process-global.
- `status_media` is under `CYPHER_DATA_DIR/status_media/<number>`; logs rotate at 5 MB; `allowBackup=false`.
- JSON fallback keeps working if a device build lacks `node:sqlite`.
- Verified on Android v76: `[CONTACTS] store=sqlite`, loaded 17,610 contacts + 630 LID mappings, migrated JSON, DB at `files/data/contacts_2348126159499.db`.

## `.aus` catch-up

- `enabled`, `nextAt`, `items`, `index`, `lastAt` persist per number.
- On connect, if `nextAt` is in the past, the scheduler posts the due item once, then schedules the next interval.
- If enabled with no `nextAt`, it sets `nextAt=now`.
- Logs: `[AUS] restore enabled=true ... overdueMs=...`, `[AUS] catchup ... overdueMs=...`.

## `.menu` / `.help` / manual status deletion

- `.menu` lists every command only.
- `.help` opens the interactive command poll with usage details.
- `.contacts` / `.aus` explain the audience is the status audience, not the phone contact count.
- `.help`/`.aus` warn that deleting a status in WhatsApp only hides it for the sender; use `.aus revoke <name>` or `.aus revokeall` so other people lose it too.

---

## Android debug and release signing

**File**: `poc/android/app/build.gradle.kts` (release `buildType`)

- Use the debug variant for `adb run-as` and private runtime diagnostics. As of the Firebase auth build, the release variant sets `isDebuggable = false`, requires the Android client configuration, and no longer uses the debug keystore.
- **Before public/GitHub distribution:** sign the release APKs with the production key and register its SHA-1 and SHA-256 fingerprints for `com.cypher.md` in Firebase.

---

## Animated + sound video stickers (`.sticker`)

**Files**: `poc/android/app/src/main/java/com/cypher/md/VideoStickerProcessor.kt`, `poc/android/app/src/main/java/com/cypher/md/MediaBridge.kt`, `poc/android/app/src/main/java/com/cypher/md/NodeService.kt`, `src/sticker.js`, `src/bot.js`, `src/image.js`

**Behavior**: `.sticker` on a quoted/direct **video** on Android decodes frames + audio natively (no ffmpeg on host or device; nodejs-mobile cannot spawn processes). A localhost JSON bridge (`127.0.0.1:10081`, action `videoToSticker`) returns JPEG frames + a WAV. `src/sticker.js` assembles an animated WebP (`VP8X`+`ANIM`+`ANMF`) from still WebP chunks (adaptive drop/quality to `MAX_WEBP_BYTES=900*1024`), converts WAV→mono 48k→Opus via `youtube.pcmToMonoOgg`, and returns `{ webp, audio }`. `src/bot.js` sends a `soundSticker` when audio is present, else a plain `{ sticker }`. On send failure it logs the exact error and falls back to a silent animated sticker.

**Android bridge**: `MediaBridge.start()` is called from `NodeService.onCreate()`; gated on the Node side by `CYPHER_ANDROID==='1'` and `CYPHER_MEDIA_BRIDGE_PORT` (default `10081`). Host (non-Android) runs keep using the existing image path; no bridge is contacted.

**`@lordmega/baileys` patches (sound-sticker protocol, field 134/26)**:
- `WAProto/index.js`: adds `Message.audioStickerMessage` (field **134**, `FutureProofMessage` wrapping an inner `Message`) and `StickerMessage.audioMessage` (field **26**, `AudioMessage`), including prototype, oneOf getter/setter, encode/decode cases, and `fromObject`/`toObject`.
- `lib/Utils/messages.js`: `normalizeMessageContent` unwraps `audioStickerMessage`; `generateWAMessageContent` gains a `soundSticker` branch that uploads the sticker + audio, sets `stickerMessage.audioMessage`, and wraps as `audioStickerMessage` (falls back to a silent sticker and warns if the audio upload fails).
- `lib/Socket/messages-send.js`: `getMediaType()` unwraps `audioStickerMessage.message` so the `enc`-node `mediatype` is populated (`sticker`) — mirrors the view-once mediatype patch; otherwise WA may drop the send.

**Status**: host-validated (WAProto round-trip, animated-WebP assembly via sharp `pages`, WAV→Opus). **Not yet built/tested on device.** Sound-sticker acceptance by WhatsApp is protocol-sensitive/experimental (Nov 2026 beta); verify with runtime log + logcat.

**Re-apply after**: `npm update @lordmega/baileys` (re-install wipes these node_modules edits).

**Upstream**: sound stickers are `Message.audioStickerMessage` field 134 per `docs.baron0.com/WA_STICKERS` (v2.26.41.6); fork does not include it.
