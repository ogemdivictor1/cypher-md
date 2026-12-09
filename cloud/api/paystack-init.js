import { randomBytes } from 'node:crypto';
import { ok, requireMethod, readJson, handle, badRequest, notFound, conflict, safeString } from '../lib/http.js';
import { authenticate } from '../lib/auth.js';
import { db, FieldValue } from '../lib/firebase.js';
import { getPlan, isPaidPlan, extendPlanFields, currency, expiryToMillis } from '../lib/plans.js';
import { buildEntitlement } from '../lib/entitlement.js';
import { initializeTransaction, paystackConfigured } from '../lib/paystack.js';
import { HttpError } from '../lib/http.js';

function reference() {
  return `cmd_${Date.now()}_${randomBytes(6).toString('hex')}`;
}

async function validatePromo(code) {
  if (!code) return null;
  const normalized = safeString(code, 40).toUpperCase();
  if (!normalized) return null;
  const snap = await db().doc(`promos/${normalized}`).get();
  if (!snap.exists) return { code: normalized, valid: false, reason: 'Invalid promo code' };
  const promo = snap.data();
  const expiresMs = expiryToMillis(promo.expiresAt);
  const maxUses = Number(promo.maxUses) || 0;
  const uses = Number(promo.uses) || 0;
  if (promo.active === false) return { code: normalized, valid: false, reason: 'Promo is inactive' };
  if (expiresMs && expiresMs < Date.now()) return { code: normalized, valid: false, reason: 'Promo has expired' };
  if (maxUses && uses >= maxUses) return { code: normalized, valid: false, reason: 'Promo usage limit reached' };
  const percentOff = Math.max(0, Math.min(100, Number(promo.percentOff) || 0));
  if (!percentOff) return { code: normalized, valid: false, reason: 'Promo has no discount' };
  return { code: normalized, valid: true, percentOff };
}

export default async function handler(req, res) {
  if (!requireMethod(req, res, ['POST'])) return;
  await handle(res, async () => {
    const decoded = await authenticate(req);
    const body = await readJson(req);
    const planId = safeString(body.plan, 32);
    if (!isPaidPlan(planId)) throw badRequest('Choose a paid plan.');
    const plan = getPlan(planId);
    if (!plan?.price) throw new HttpError(503, 'PLAN_PRICE_MISSING', 'This plan has no price configured yet.');

    const userSnap = await db().doc(`users/${decoded.uid}`).get();
    if (!userSnap.exists) throw notFound('Account not found. Open the app first.');
    const user = userSnap.data();

    const promo = await validatePromo(body.promo);
    if (promo && !promo.valid) throw badRequest(promo.reason, { promo: promo.code });
    const percentOff = promo?.valid ? promo.percentOff : 0;
    const amountNgn = Math.max(0, Math.round(plan.price * (100 - percentOff) / 100));
    const amountKobo = amountNgn * 100;
    const now = new Date();

    if (amountKobo <= 0) {
      const ref = reference();
      const paymentRef = db().doc(`payments/${ref}`);
      const userRef = db().doc(`users/${decoded.uid}`);
      await db().runTransaction(async (tx) => {
        const currentSnap = await tx.get(userRef);
        const current = currentSnap.data();
        const fields = extendPlanFields(current, planId, now.getTime());
        tx.set(userRef, {
          ...fields,
          updatedAt: now,
          lastPaidAt: now,
          lastPaymentReference: ref
        }, { merge: true });
        tx.set(paymentRef, {
          uid: decoded.uid,
          email: decoded.email || current.email || '',
          plan: planId,
          amount: 0,
          amountKobo: 0,
          currency: currency(),
          status: 'success',
          method: 'promo',
          promo: promo?.valid ? promo.code : null,
          percentOff,
          createdAt: now,
          paidAt: now
        });
        if (promo?.valid) tx.update(db().doc(`promos/${promo.code}`), { uses: FieldValue.increment(1) });
      });
      const fresh = (await userRef.get()).data();
      ok(res, {
        free: true,
        activated: true,
        reference: ref,
        plan: planId,
        amount: 0,
        currency: currency(),
        entitlement: buildEntitlement(fresh, fresh.activeDeviceKey || null)
      });
      return;
    }

    if (!paystackConfigured()) {
      throw new HttpError(503, 'PAYSTACK_NOT_CONFIGURED', 'Payments are not configured yet.');
    }

    const ref = reference();
    const paymentRef = db().doc(`payments/${ref}`);
    await paymentRef.set({
      uid: decoded.uid,
      email: decoded.email || user.email || '',
      plan: planId,
      amount: amountNgn,
      amountKobo,
      currency: currency(),
      status: 'pending',
      promo: promo?.valid ? promo.code : null,
      percentOff,
      createdAt: now
    });

    try {
      const callbackUrl = `${(process.env.APP_BASE_URL || '').replace(/\/$/, '')}/profile`;
      const tx = await initializeTransaction({
        email: decoded.email || user.email,
        amountKobo,
        reference: ref,
        callbackUrl,
        metadata: { uid: decoded.uid, plan: planId, promo: promo?.valid ? promo.code : null, percentOff }
      });
      await paymentRef.set({
        authorizationUrl: tx.authorization_url,
        accessCode: tx.access_code,
        paystackReference: tx.reference
      }, { merge: true });
      ok(res, {
        free: false,
        reference: ref,
        authorizationUrl: tx.authorization_url,
        accessCode: tx.access_code,
        plan: planId,
        amount: amountNgn,
        amountKobo,
        currency: currency(),
        promo: promo?.valid ? { code: promo.code, percentOff } : null
      });
    } catch (err) {
      await paymentRef.set({ status: 'init_failed', error: safeString(err?.message, 200), updatedAt: new Date() }, { merge: true }).catch(() => null);
      throw err;
    }
  });
}
