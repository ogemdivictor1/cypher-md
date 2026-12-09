import { initializeApp, applicationDefault, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { loadEnv } from './_env.mjs';

// Explicit project mode uses administrator credentials on the owner's PC, not the legacy API env.
const projectArg = process.argv.indexOf('--project');
if (projectArg === -1) loadEnv();

const email = process.argv[2];
const remove = process.argv.includes('--remove');
if (!email || email.startsWith('--')) {
  console.error('Usage: node scripts/set-admin.mjs admin@example.com [--project PROJECT_ID] [--remove]');
  process.exit(1);
}

const projectId = projectArg === -1 ? process.env.FIREBASE_PROJECT_ID : process.argv[projectArg + 1];
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();

if (!projectId || projectId.startsWith('--') || (projectArg === -1 && (!clientEmail || !privateKey))) {
  console.error('Supply --project PROJECT_ID with Application Default Credentials, or configure the legacy Admin SDK environment.');
  process.exit(1);
}

if (!getApps().length) {
  initializeApp({ projectId, credential: projectArg === -1 ? cert({ projectId, clientEmail, privateKey }) : applicationDefault() });
}

const user = await getAuth().getUserByEmail(email);
if (!remove && (!user.emailVerified || user.disabled)) throw new Error('Verify the publisher email and enable the account first.');
const claims = { ...user.customClaims };
if (remove) delete claims.admin; else claims.admin = true;
await getAuth().setCustomUserClaims(user.uid, claims);
console.log(`${remove ? 'Removed' : 'Granted'} admin for ${email} (uid=${user.uid}).`);
console.log('The user must sign out and back in (or refresh their token) for the claim to take effect.');
