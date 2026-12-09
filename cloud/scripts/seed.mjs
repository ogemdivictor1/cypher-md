import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loadEnv } from './_env.mjs';

loadEnv();

const message = process.argv.slice(2).join(' ').trim();
if (!message) {
  console.log('Usage: node scripts/seed.mjs "Welcome to CYPHER MD"');
  process.exit(0);
}

const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
if (!projectId || !clientEmail || !privateKey) {
  console.error('Missing Firebase Admin env in .env.local or the shell.');
  process.exit(1);
}

if (!getApps().length) {
  initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
}

const now = new Date();
const ref = await getFirestore().collection('announcements').add({
  message,
  active: true,
  createdAt: now,
  updatedAt: now
});
console.log(`Announcement created: ${ref.id}`);
