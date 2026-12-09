import { ok, requireMethod, readJson, handle, safeString } from '../lib/http.js';
import { authenticate, iso } from '../lib/auth.js';
import { db } from '../lib/firebase.js';
import { buildEntitlement } from '../lib/entitlement.js';

export default async function handler(req, res) {
  if (!requireMethod(req, res, ['POST'])) return;
  await handle(res, async () => {
    const decoded = await authenticate(req);
    const body = await readJson(req);
    const now = new Date();
    const userRef = db().doc(`users/${decoded.uid}`);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      ok(res, { entitlement: { active: false, plan: null, expiresAt: null, daysLeft: 0 }, forceUpdate: null });
      return;
    }
    const user = userSnap.data();

    await userRef.set({
      updatedAt: now,
      lastSeenAt: now,
      lastAppVersion: safeString(body.appVersion, 32),
      lastAbi: safeString(body.abi, 32),
      lastBotState: safeString(body.botState, 40),
      lastNumberCount: Math.max(0, Math.min(20, Number(body.numberCount) || 0)),
      lastVersionCode: Math.max(0, Number(body.versionCode) || 0)
    }, { merge: true });

    if (user.activeDeviceKey) {
      await db().doc(`devices/${user.activeDeviceKey}`).set({
        lastSeenAt: now,
        info: { ...(user.activeDevice || {}), appVersion: safeString(body.appVersion, 32), abi: safeString(body.abi, 32), lastSeenAt: now }
      }, { merge: true }).catch(() => null);
    }

    let forceUpdate = null;
    const updateSnap = await db().doc('updates/latest').get().catch(() => null);
    if (updateSnap?.exists) {
      const update = updateSnap.data();
      const clientCode = Number(body.versionCode) || 0;
      if (update.force && clientCode && clientCode < Number(update.versionCode || 0)) {
        forceUpdate = {
          required: true,
          versionCode: Number(update.versionCode) || 0,
          versionName: update.versionName || '',
          message: update.message || '',
          publishedAt: iso(update.publishedAt)
        };
      }
    }

    ok(res, {
      entitlement: buildEntitlement(user, user.activeDeviceKey || null),
      forceUpdate
    });
  });
}
