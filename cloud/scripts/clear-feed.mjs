import { initializeApp, cert, getApps, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loadEnv } from './_env.mjs';

loadEnv();

const apply = process.argv.includes('--apply');
const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();

const explicit = Boolean(projectId && clientEmail && privateKey);
if (!explicit && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  console.error('Missing Firebase Admin env (FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY) or GOOGLE_APPLICATION_CREDENTIALS.');
  process.exit(1);
}
if (!getApps().length) {
  initializeApp(explicit
    ? { credential: cert({ projectId, clientEmail, privateKey }) }
    : { credential: applicationDefault(), projectId: projectId || undefined });
}
const db = getFirestore();

console.log(`Project: ${projectId}  mode: ${apply ? 'APPLY (delete)' : 'dry-run'}`);

let total = 0;
for (const name of ['announcements', 'promos']) {
  const snap = await db.collection(name).get();
  total += snap.size;
  console.log(`\n[${name}] ${snap.size} document(s)`);
  for (const doc of snap.docs.slice(0, 50)) {
    const d = doc.data() || {};
    const label = String(d.title ?? d.label ?? '').slice(0, 80);
    console.log(`  - ${doc.id} :: ${label} :: active=${d.active}`);
  }
  if (snap.size > 50) console.log(`  ... ${snap.size - 50} more`);
  if (apply && snap.size) {
    let deleted = 0;
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = db.batch();
      for (const doc of snap.docs.slice(i, i + 400)) batch.delete(doc.ref);
      await batch.commit();
      deleted += Math.min(400, snap.docs.length - i);
    }
    console.log(`  deleted ${deleted}`);
  }
}

console.log(`\n${apply ? 'Done.' : 'Dry-run only (pass --apply to delete).'} Total documents: ${total}`);
