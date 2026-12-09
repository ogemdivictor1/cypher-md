import { ok, requireMethod, readJson, handle, badRequest } from '../lib/http.js';
import { authenticate, normalizeDevice, bindDevice, ensureWebUser, publicProfile } from '../lib/auth.js';
import { buildEntitlement } from '../lib/entitlement.js';
import { planCatalog, FREE_PLAN_DAYS } from '../lib/plans.js';

export default async function handler(req, res) {
  if (!requireMethod(req, res, ['POST'])) return;
  await handle(res, async () => {
    const decoded = await authenticate(req);
    const body = await readJson(req);
    const client = body.client === 'web' ? 'web' : 'android';

    let user;
    let deviceKey = null;
    if (client === 'web') {
      user = await ensureWebUser(decoded);
    } else {
      if (!body.device || typeof body.device !== 'object') {
        throw badRequest('device is required for client=android.');
      }
      const info = normalizeDevice(body.device);
      const bound = await bindDevice(decoded, info);
      user = bound.user;
      deviceKey = bound.deviceKey;
    }

    ok(res, {
      client,
      user: publicProfile(user),
      entitlement: buildEntitlement(user, deviceKey),
      plans: planCatalog(),
      freeDays: FREE_PLAN_DAYS
    });
  });
}
