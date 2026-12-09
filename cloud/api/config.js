import { ok, requireMethod } from '../lib/http.js';
import { planCatalog, FREE_PLAN_DAYS, currency } from '../lib/plans.js';

export default function handler(req, res) {
  if (!requireMethod(req, res, ['GET'])) return;
  const firebase = {
    apiKey: process.env.FIREBASE_WEB_API_KEY || '',
    authDomain: process.env.FIREBASE_AUTH_DOMAIN || '',
    projectId: process.env.FIREBASE_PROJECT_ID || '',
    appId: process.env.FIREBASE_WEB_APP_ID || '',
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || '',
    measurementId: process.env.FIREBASE_MEASUREMENT_ID || ''
  };
  ok(res, {
    app: 'CYPHER MD',
    firebase,
    firebaseConfigured: Boolean(firebase.apiKey && firebase.authDomain && firebase.projectId && firebase.appId),
    paystackPublicKey: process.env.PAYSTACK_PUBLIC_KEY || '',
    plans: planCatalog(),
    freeDays: FREE_PLAN_DAYS,
    currency: currency(),
    adminConsole: '/admin'
  });
}
