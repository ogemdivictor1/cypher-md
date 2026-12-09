import { ok, requireMethod, readJson, query, handle, badRequest, notFound, fail, safeString } from '../lib/http.js';
import { requireAdmin, publicProfile, iso } from '../lib/auth.js';
import { adminAuth, db, FieldValue } from '../lib/firebase.js';
import { getPlan, isPaidPlan, extendPlanFields, computeEntitlement, DAY_MS, expiryToMillis } from '../lib/plans.js';

function userView(doc) {
  const data = doc.data ? doc.data() : doc;
  return { ...publicProfile(data), entitlement: computeEntitlement(data) };
}

async function stats() {
  const users = db().collection('users');
  const total = (await users.count().get()).data().count;
  const active = (await users.where('planExpiresAt', '>', new Date()).count().get()).data().count;
  const blocked = (await users.where('status', '==', 'blocked').count().get()).data().count;
  const recent = await db().collection('payments').where('status', '==', 'success').orderBy('createdAt', 'desc').limit(500).get();
  const revenue = recent.docs.reduce((sum, doc) => sum + (Number(doc.data().amount) || 0), 0);
  return { totalUsers: total, activePlans: active, blocked, recentRevenue: revenue, recentPayments: recent.size };
}

async function listUsers(req) {
  const uid = safeString(query(req, 'uid'), 128);
  if (uid) {
    const snap = await db().doc(`users/${uid}`).get();
    return { users: snap.exists ? [userView(snap)] : [] };
  }
  const search = safeString(query(req, 'search'), 320).toLowerCase();
  let snap;
  if (search.includes('@')) {
    snap = await db().collection('users').where('email', '==', search).limit(50).get();
  } else if (search) {
    snap = await db().collection('users').orderBy('email').startAt(search).endAt(`${search}\uf8ff`).limit(50).get();
  } else {
    snap = await db().collection('users').orderBy('createdAt', 'desc').limit(50).get();
  }
  return { users: snap.docs.map(userView) };
}

async function updateUser(body) {
  const uid = safeString(body.uid, 128);
  if (!uid) throw badRequest('uid is required.');
  const userRef = db().doc(`users/${uid}`);
  const snap = await userRef.get();
  if (!snap.exists) throw notFound('User not found.');
  const user = snap.data();
  const now = new Date();
  const action = safeString(body.action, 40);

  if (action === 'setPlan') {
    const planId = safeString(body.plan, 32);
    if (!getPlan(planId)) throw badRequest('Unknown plan.');
    const fields = body.expiresAt
      ? { plan: planId, planStartedAt: user.planStartedAt || now, planExpiresAt: new Date(body.expiresAt) }
      : extendPlanFields(user, planId, now.getTime());
    await userRef.set({ ...fields, updatedAt: now }, { merge: true });
  } else if (action === 'extend') {
    const days = Math.max(1, Math.min(3650, Number(body.days) || 0));
    if (!days) throw badRequest('days is required.');
    const base = Math.max(now.getTime(), expiryToMillis(user.planExpiresAt));
    await userRef.set({
      plan: user.plan || 'month_30',
      planStartedAt: user.planStartedAt || now,
      planExpiresAt: new Date(base + days * DAY_MS),
      updatedAt: now
    }, { merge: true });
  } else if (action === 'cancel') {
    await userRef.set({ planExpiresAt: now, updatedAt: now }, { merge: true });
  } else if (action === 'block') {
    await userRef.set({ status: 'blocked', updatedAt: now }, { merge: true });
  } else if (action === 'unblock') {
    await userRef.set({ status: 'active', updatedAt: now }, { merge: true });
  } else if (action === 'resetDevice') {
    const key = user.activeDeviceKey;
    await userRef.set({
      activeDeviceKey: FieldValue.delete(),
      activeDevice: FieldValue.delete(),
      updatedAt: now
    }, { merge: true });
    if (key) await db().doc(`devices/${key}`).delete().catch(() => null);
  } else if (action === 'revoke') {
    await adminAuth().revokeRefreshTokens(uid);
    await userRef.set({ tokensRevokedAt: now, updatedAt: now }, { merge: true });
  } else {
    throw badRequest('Unknown action.');
  }

  const fresh = await userRef.get();
  return { user: userView(fresh) };
}

async function listPromos() {
  const snap = await db().collection('promos').orderBy('createdAt', 'desc').limit(100).get();
  return {
    promos: snap.docs.map((doc) => ({
      code: doc.id,
      ...doc.data(),
      createdAt: iso(doc.data().createdAt),
      expiresAt: iso(doc.data().expiresAt)
    }))
  };
}

async function savePromo(body) {
  const code = safeString(body.code, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!code) throw badRequest('code is required.');
  const percentOff = Math.max(1, Math.min(100, Number(body.percentOff) || 0));
  if (!percentOff) throw badRequest('percentOff must be 1-100.');
  const maxUses = Math.max(0, Math.min(1000000, Number(body.maxUses) || 0));
  const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
  const ref = db().doc(`promos/${code}`);
  const exists = (await ref.get()).exists;
  await ref.set({
    code,
    percentOff,
    maxUses,
    active: body.active !== false,
    expiresAt,
    ...(exists ? {} : { uses: 0, createdAt: new Date() }),
    updatedAt: new Date()
  }, { merge: true });
  return { code, percentOff, maxUses, active: body.active !== false, expiresAt };
}

async function listAnnouncements() {
  const snap = await db().collection('announcements').orderBy('createdAt', 'desc').limit(100).get();
  return { announcements: snap.docs.map((doc) => ({ id: doc.id, ...doc.data(), createdAt: iso(doc.data().createdAt) })) };
}

async function saveAnnouncement(body) {
  const message = safeString(body.message, 1000);
  if (!message) throw badRequest('message is required.');
  const ref = await db().collection('announcements').add({
    message,
    active: body.active !== false,
    createdAt: new Date(),
    updatedAt: new Date()
  });
  return { id: ref.id, message, active: body.active !== false };
}

async function listUpdates() {
  const latestSnap = await db().doc('updates/latest').get();
  const historySnap = await db().collection('updates').orderBy('versionCode', 'desc').limit(20).get().catch(() => ({ docs: [] }));
  return {
    latest: latestSnap.exists ? { ...latestSnap.data(), publishedAt: iso(latestSnap.data().publishedAt) } : null,
    history: historySnap.docs.map((doc) => ({ id: doc.id, ...doc.data(), publishedAt: iso(doc.data().publishedAt) }))
  };
}

async function saveUpdate(body) {
  const versionCode = Math.max(1, Number(body.versionCode) || 0);
  if (!versionCode) throw badRequest('versionCode is required.');
  const payload = {
    versionCode,
    versionName: safeString(body.versionName, 32),
    message: safeString(body.message, 1000),
    force: body.force === true,
    abis: body.abis && typeof body.abis === 'object' ? body.abis : {},
    publishedAt: new Date(),
    updatedAt: new Date()
  };
  await db().doc('updates/latest').set(payload);
  await db().doc(`updates/${versionCode}`).set(payload);
  return { update: { ...payload, publishedAt: iso(payload.publishedAt) } };
}

export default async function handler(req, res) {
  if (!requireMethod(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  await handle(res, async () => {
    await requireAdmin(req);
    const resource = safeString(query(req, 'resource'), 40) || 'stats';

    if (resource === 'stats') {
      if (!requireMethod(req, res, ['GET'])) return;
      ok(res, { stats: await stats() });
      return;
    }
    if (resource === 'users') {
      if (req.method === 'GET') { ok(res, await listUsers(req)); return; }
      if (req.method === 'PATCH') { ok(res, await updateUser(await readJson(req))); return; }
      requireMethod(req, res, ['GET', 'PATCH']);
      return;
    }
    if (resource === 'promos') {
      if (req.method === 'GET') { ok(res, await listPromos()); return; }
      if (req.method === 'POST') { ok(res, await savePromo(await readJson(req))); return; }
      if (req.method === 'DELETE') {
        const code = safeString(query(req, 'code'), 40).toUpperCase();
        if (!code) throw badRequest('code is required.');
        await db().doc(`promos/${code}`).delete();
        ok(res, { deleted: code });
        return;
      }
      requireMethod(req, res, ['GET', 'POST', 'DELETE']);
      return;
    }
    if (resource === 'announcements') {
      if (req.method === 'GET') { ok(res, await listAnnouncements()); return; }
      if (req.method === 'POST') { ok(res, await saveAnnouncement(await readJson(req))); return; }
      if (req.method === 'DELETE') {
        const id = safeString(query(req, 'id'), 128);
        if (!id) throw badRequest('id is required.');
        await db().doc(`announcements/${id}`).delete();
        ok(res, { deleted: id });
        return;
      }
      requireMethod(req, res, ['GET', 'POST', 'DELETE']);
      return;
    }
    if (resource === 'updates') {
      if (req.method === 'GET') { ok(res, await listUpdates()); return; }
      if (req.method === 'POST') { ok(res, await saveUpdate(await readJson(req))); return; }
      requireMethod(req, res, ['GET', 'POST']);
      return;
    }
    fail(res, 404, 'UNKNOWN_RESOURCE', `Unknown admin resource: ${resource}`);
  });
}
