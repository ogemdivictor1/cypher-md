import { ok, requireMethod, handle, notFound } from '../lib/http.js';
import { authenticate, publicProfile, iso } from '../lib/auth.js';
import { db } from '../lib/firebase.js';
import { buildEntitlement } from '../lib/entitlement.js';
import { planCatalog } from '../lib/plans.js';

export default async function handler(req, res) {
  if (!requireMethod(req, res, ['GET'])) return;
  await handle(res, async () => {
    const decoded = await authenticate(req);
    const userSnap = await db().doc(`users/${decoded.uid}`).get();
    if (!userSnap.exists) throw notFound('Account not found. Open the app and sign in again.');
    const user = userSnap.data();

    const paymentsSnap = await db()
      .collection('payments')
      .where('uid', '==', decoded.uid)
      .orderBy('createdAt', 'desc')
      .limit(20)
      .get()
      .catch(() => ({ docs: [] }));
    const payments = paymentsSnap.docs.map((doc) => {
      const data = doc.data();
      return {
        reference: doc.id,
        plan: data.plan,
        amount: data.amount,
        currency: data.currency,
        status: data.status,
        createdAt: iso(data.createdAt),
        paidAt: iso(data.paidAt)
      };
    });

    const announcementsSnap = await db()
      .collection('announcements')
      .where('active', '==', true)
      .orderBy('createdAt', 'desc')
      .limit(5)
      .get()
      .catch(() => ({ docs: [] }));
    const announcements = announcementsSnap.docs.map((doc) => ({
      id: doc.id,
      message: doc.data().message || '',
      createdAt: iso(doc.data().createdAt)
    }));

    ok(res, {
      user: publicProfile(user),
      entitlement: buildEntitlement(user, user.activeDeviceKey || null),
      plans: planCatalog(),
      payments,
      announcements
    });
  });
}
