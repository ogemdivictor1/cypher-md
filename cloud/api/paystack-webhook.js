import { readRawBody, header, handle, fail, ok, safeString } from '../lib/http.js';
import { db, FieldValue } from '../lib/firebase.js';
import { extendPlanFields, getPlan, isPaidPlan } from '../lib/plans.js';
import { verifyTransaction, verifyWebhookSignature, paystackConfigured } from '../lib/paystack.js';

export const config = { api: { bodyParser: false } };

function metadataOf(data) {
  const value = data?.metadata;
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return {};
    }
  }
  return typeof value === 'object' ? value : {};
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    fail(res, 405, 'METHOD_NOT_ALLOWED', 'Use POST.');
    return;
  }
  await handle(res, async () => {
    const alreadyParsed = req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body);
    const raw = await readRawBody(req);
    const signature = header(req, 'x-paystack-signature');
    let signatureOk = false;
    if (signature && paystackConfigured()) {
      try {
        signatureOk = verifyWebhookSignature(raw, signature);
      } catch (err) {
        console.error(`[PAYSTACK] webhook signature check failed error=${safeString(err?.message, 200)}`);
      }
      if (!signatureOk && !alreadyParsed) {
        fail(res, 401, 'INVALID_SIGNATURE', 'Webhook signature verification failed.');
        return;
      }
    }

    let event;
    try {
      event = JSON.parse(raw);
    } catch {
      fail(res, 400, 'INVALID_JSON', 'Webhook body is not valid JSON.');
      return;
    }

    if (event?.event !== 'charge.success') {
      ok(res, { ignored: true, event: safeString(event?.event, 60) });
      return;
    }

    const data = event.data || {};
    const reference = safeString(data.reference, 120);
    if (!reference) {
      fail(res, 400, 'NO_REFERENCE', 'Webhook has no transaction reference.');
      return;
    }

    const paymentRef = db().doc(`payments/${reference}`);
    const paymentSnap = await paymentRef.get();
    if (!paymentSnap.exists) {
      console.warn(`[PAYSTACK] webhook for unknown reference=${reference}`);
      ok(res, { ignored: true, reason: 'unknown-reference' });
      return;
    }
    const payment = paymentSnap.data();
    if (payment.status === 'success') {
      ok(res, { idempotent: true, reference });
      return;
    }

    // Defense in depth: confirm with Paystack, even when the signature is valid.
    const verified = await verifyTransaction(reference);
    if (verified?.status !== 'success') {
      console.warn(`[PAYSTACK] webhook verify not success reference=${reference} status=${safeString(verified?.status, 40)}`);
      ok(res, { ignored: true, reason: 'not-success' });
      return;
    }
    const paidKobo = Number(verified.amount) || 0;
    if (paidKobo !== Number(payment.amountKobo)) {
      console.error(`[PAYSTACK] amount mismatch reference=${reference} paid=${paidKobo} expected=${payment.amountKobo}`);
      fail(res, 400, 'AMOUNT_MISMATCH', 'Paid amount does not match the pending payment.');
      return;
    }

    const meta = metadataOf(data);
    const planId = safeString(payment.plan || meta.plan, 32);
    if (!isPaidPlan(planId) || !getPlan(planId)) {
      console.error(`[PAYSTACK] invalid plan reference=${reference} plan=${planId}`);
      fail(res, 400, 'INVALID_PLAN', 'Payment references an unknown plan.');
      return;
    }

    const userRef = db().doc(`users/${payment.uid}`);
    const now = new Date();
    await db().runTransaction(async (tx) => {
      const currentPaymentSnap = await tx.get(paymentRef);
      const currentPayment = currentPaymentSnap.data();
      if (currentPayment?.status === 'success') return;
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists) throw new Error(`User ${payment.uid} not found for reference ${reference}`);
      const user = userSnap.data();
      const fields = extendPlanFields(user, planId, now.getTime());
      tx.set(userRef, {
        ...fields,
        updatedAt: now,
        lastPaidAt: now,
        lastPaymentReference: reference,
        status: user.status === 'blocked' ? 'blocked' : 'active'
      }, { merge: true });
      tx.set(paymentRef, {
        status: 'success',
        paidAt: now,
        paystackStatus: verified.status,
        gatewayResponse: safeString(verified.gateway_response, 120),
        channel: safeString(verified.channel, 40)
      }, { merge: true });
      const promoCode = safeString(payment.promo || meta.promo, 40).toUpperCase();
      if (promoCode) {
        tx.update(db().doc(`promos/${promoCode}`), { uses: FieldValue.increment(1) });
      }
    });

    console.log(`[PAYSTACK] activated uid=${payment.uid} plan=${planId} reference=${reference} amount=${paidKobo}`);
    ok(res, { activated: true, reference, plan: planId });
  });
}
