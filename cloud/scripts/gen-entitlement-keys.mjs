import { generateKeyPairSync } from 'node:crypto';

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const privateB64 = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
const publicB64 = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');

console.log('Add these to cloud/.env.local (and to Vercel project env):');
console.log('');
console.log(`ENTITLEMENT_PRIVATE_KEY=${privateB64}`);
console.log(`ENTITLEMENT_PUBLIC_KEY=${publicB64}`);
console.log('');
console.log('The PRIVATE key stays server-only. Embed the PUBLIC key in the Android app.');
