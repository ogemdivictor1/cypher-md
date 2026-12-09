import { ok, requireMethod } from '../lib/http.js';
import { firebaseConfigured } from '../lib/firebase.js';
import { entitlementConfigured } from '../lib/entitlement.js';
import { paystackConfigured } from '../lib/paystack.js';

export default function handler(req, res) {
  if (!requireMethod(req, res, ['GET'])) return;
  ok(res, {
    service: 'cypher-md-cloud',
    time: new Date().toISOString(),
    configured: {
      firebaseAdmin: firebaseConfigured(),
      firebaseWeb: Boolean(process.env.FIREBASE_WEB_API_KEY && process.env.FIREBASE_AUTH_DOMAIN && process.env.FIREBASE_WEB_APP_ID),
      entitlement: entitlementConfigured(),
      paystack: paystackConfigured(),
      devicePepper: Boolean(process.env.DEVICE_PEPPER)
    }
  });
}
