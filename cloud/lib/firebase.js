import { initializeApp, getApps, getApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { HttpError } from './http.js';

let app = null;

function privateKey() {
  const raw = process.env.FIREBASE_PRIVATE_KEY || '';
  return raw.replace(/\\n/g, '\n').trim();
}

export function firebaseConfigured() {
  return Boolean(
    process.env.FIREBASE_PROJECT_ID &&
    process.env.FIREBASE_CLIENT_EMAIL &&
    process.env.FIREBASE_PRIVATE_KEY
  );
}

function ensureApp() {
  if (app) return app;
  if (getApps().length) {
    app = getApp();
    return app;
  }
  if (!firebaseConfigured()) {
    throw new HttpError(500, 'FIREBASE_NOT_CONFIGURED', 'Firebase Admin env vars are missing (FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY).');
  }
  app = initializeApp({
    credential: cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: privateKey()
    }),
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || `${process.env.FIREBASE_PROJECT_ID}.appspot.com`
  });
  return app;
}

export function adminAuth() {
  ensureApp();
  return getAuth();
}

export function db() {
  ensureApp();
  return getFirestore();
}

export function bucket() {
  ensureApp();
  return getStorage().bucket();
}

export { FieldValue, Timestamp };
