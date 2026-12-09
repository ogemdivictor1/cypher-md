import { requireMethod, handle, query, header, fail } from '../lib/http.js';
import { db, bucket } from '../lib/firebase.js';

const ABIS = new Set(['arm64-v8a', 'armeabi-v7a']);

function inferAbi(req) {
  const arch = String(header(req, 'sec-ch-ua-arch') || '').toLowerCase();
  const bitness = String(header(req, 'sec-ch-ua-bitness') || '').replace(/"/g, '');
  if (arch.includes('arm') && bitness === '32') return 'armeabi-v7a';
  if (arch.includes('arm') && bitness === '64') return 'arm64-v8a';
  return 'arm64-v8a';
}

export default async function handler(req, res) {
  if (!requireMethod(req, res, ['GET'])) return;
  await handle(res, async () => {
    const requested = query(req, 'abi');
    const abi = ABIS.has(requested) ? requested : inferAbi(req);
    const snap = await db().doc('updates/latest').get();
    const target = snap.exists ? snap.data().abis?.[abi] : null;
    if (!target?.path) {
      fail(res, 404, 'APK_NOT_PUBLISHED', `No ${abi} APK has been published yet.`);
      return;
    }
    const [url] = await bucket().file(target.path).getSignedUrl({
      action: 'read',
      expires: Date.now() + 10 * 60 * 1000
    });
    res.statusCode = 302;
    res.setHeader('location', url);
    res.setHeader('cache-control', 'no-store');
    res.end();
  });
}
