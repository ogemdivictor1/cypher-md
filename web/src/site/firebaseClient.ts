import { initializeApp, type FirebaseOptions } from 'firebase/app';
import { browserSessionPersistence, connectAuthEmulator, getAuth, setPersistence } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';

const liveProject = 'cypher-md-aa391';

async function connect() {
  const loopbackDev = import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const review = loopbackDev && import.meta.env.VITE_LOCAL_REVIEW === 'true';
  const emulated = review || (loopbackDev && import.meta.env.VITE_CONTENT_EMULATORS === 'true');
  const projectId = emulated ? (review ? 'demo-cypher-review' : 'demo-cypher') : liveProject;
  let config: FirebaseOptions;
  if (emulated) config = { projectId, apiKey: 'demo-only', appId: '1:1234567890:web:1234567890abcdef' };
  else if (import.meta.env.VITE_FIREBASE_APP_ID || import.meta.env.VITE_FIREBASE_API_KEY) {
    config = { projectId: liveProject, authDomain: `${liveProject}.firebaseapp.com`, apiKey: import.meta.env.VITE_FIREBASE_API_KEY, appId: import.meta.env.VITE_FIREBASE_APP_ID };
  } else {
    const response = await fetch('/__/firebase/init.json', { headers: { Accept: 'application/json' } });
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
      throw new Error(`GET /__/firebase/init.json: HTTP ${response.status}, ${response.headers.get('content-type')}. Configure the Firebase Web app as described in web/README.md.`);
    }
    config = await response.json();
  }
  if (!config.apiKey || !config.appId || config.projectId !== projectId) throw new Error('Firebase Web configuration is incomplete or targets a different project.');
  const app = initializeApp(config);
  const auth = getAuth(app), db = getFirestore(app);
  if (emulated) {
    connectAuthEmulator(auth, `http://127.0.0.1:${review ? 19097 : 9099}`, { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', review ? 18087 : 8080);
  }
  await setPersistence(auth, browserSessionPersistence);
  return { auth, db, emulated };
}

export type Client = Awaited<ReturnType<typeof connect>>;
let pending: Promise<Client> | undefined;
export const getClient = () => pending ??= connect().catch(e => { pending = undefined; throw e; });

export function failure(operation: string, error: unknown) {
  const message = (error instanceof Error ? error.message : String(error))
    .replace(/https?:\/\/\S+\?\S+|[\w.+-]+@[\w.-]+|[\w=/-]{32,}/g, '[redacted]').slice(0, 320);
  const detail = `${operation}: ${message}`;
  console.error(detail, error instanceof Error ? error.stack?.split('\n').slice(1, 4).join('\n').replace(/\?\S+/g, '') : '');
  return detail;
}
