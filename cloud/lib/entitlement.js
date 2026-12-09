import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { computeEntitlement } from './plans.js';

const b64url = (value) => Buffer.from(value).toString('base64url');

export function entitlementConfigured() {
  return Boolean(process.env.ENTITLEMENT_PRIVATE_KEY);
}

function privateKey() {
  return createPrivateKey({
    key: Buffer.from(process.env.ENTITLEMENT_PRIVATE_KEY, 'base64'),
    format: 'der',
    type: 'pkcs8'
  });
}

function publicKey() {
  return createPublicKey({
    key: Buffer.from(process.env.ENTITLEMENT_PUBLIC_KEY, 'base64'),
    format: 'der',
    type: 'spki'
  });
}

export function signEntitlement(payload) {
  if (!entitlementConfigured()) return null;
  const header = b64url(JSON.stringify({ alg: 'ES256', typ: 'CYPHER-ENT' }));
  const body = b64url(JSON.stringify(payload));
  const signature = sign('sha256', Buffer.from(`${header}.${body}`), privateKey());
  return `${header}.${body}.${signature.toString('base64url')}`;
}

export function verifyEntitlement(token) {
  if (!token || !process.env.ENTITLEMENT_PUBLIC_KEY) return null;
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  const [header, body, signature] = parts;
  const ok = verify('sha256', Buffer.from(`${header}.${body}`), publicKey(), Buffer.from(signature, 'base64url'));
  if (!ok) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

export function buildEntitlement(user, deviceKey = null, now = Date.now()) {
  const ent = computeEntitlement(user, now);
  const payload = {
    v: 1,
    uid: user.uid,
    deviceKey: deviceKey || user.activeDeviceKey || null,
    plan: ent.plan,
    active: ent.active,
    blocked: ent.blocked,
    expiresAt: ent.expiresAt,
    daysLeft: ent.daysLeft,
    iat: new Date(now).toISOString()
  };
  return {
    ...ent,
    signed: entitlementConfigured(),
    token: signEntitlement(payload)
  };
}
