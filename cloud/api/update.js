import { ok, requireMethod, handle, query } from '../lib/http.js';
import { db } from '../lib/firebase.js';
import { iso } from '../lib/auth.js';

const ABIS = new Set(['arm64-v8a', 'armeabi-v7a']);

export default async function handler(req, res) {
  if (!requireMethod(req, res, ['GET'])) return;
  await handle(res, async () => {
    const abi = ABIS.has(query(req, 'abi')) ? query(req, 'abi') : 'arm64-v8a';
    const clientCode = Math.max(0, Number(query(req, 'versionCode')) || 0);
    const snap = await db().doc('updates/latest').get();
    if (!snap.exists) {
      ok(res, { available: false, latest: null });
      return;
    }
    const update = snap.data();
    const target = update.abis?.[abi] || null;
    const latestCode = Number(update.versionCode) || 0;
    const available = Boolean(latestCode && clientCode && latestCode > clientCode);
    ok(res, {
      available,
      latest: {
        versionCode: latestCode,
        versionName: update.versionName || '',
        message: update.message || '',
        force: Boolean(update.force),
        publishedAt: iso(update.publishedAt),
        abi,
        sizeBytes: Number(target?.size || 0),
        downloadUrl: target ? `/api/download?abi=${encodeURIComponent(abi)}` : ''
      },
      abis: Object.keys(update.abis || {})
    });
  });
}
