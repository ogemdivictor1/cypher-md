import { createHash } from 'node:crypto';
import { adminAuth, db, FieldValue } from './firebase.js';
import { bearerToken, badRequest, unauthorized, forbidden, conflict, HttpError, safeString } from './http.js';
import { freePlanFields } from './plans.js';

const HEX64 = /^[a-f0-9]{64}$/i;

export async function authenticate(req) {
  const token = bearerToken(req);
  if (!token) throw unauthorized('Missing Firebase ID token.');
  try {
    return await adminAuth().verifyIdToken(token, true);
  } catch (err) {
    throw unauthorized('Invalid or expired Firebase ID token.', { reason: safeString(err?.code || err?.message, 80) });
  }
}

export async function requireAdmin(req) {
  const decoded = await authenticate(req);
  const email = safeString(decoded.email, 320).toLowerCase();
  const allowed = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  if (decoded.admin === true || (email && allowed.includes(email))) return decoded;
  throw forbidden('Admin access required.');
}

export function normalizeDevice(input) {
  const device = input && typeof input === 'object' ? input : {};
  const androidIdHash = safeString(device.androidIdHash, 128).toLowerCase();
  if (!HEX64.test(androidIdHash)) {
    throw badRequest('device.androidIdHash must be a 64-char SHA-256 hex string.');
  }
  return {
    androidIdHash,
    installId: safeString(device.installId, 128),
    abi: safeString(device.abi, 32),
    appVersion: safeString(device.appVersion, 32),
    model: safeString(device.model, 80),
    brand: safeString(device.brand, 80),
    manufacturer: safeString(device.manufacturer, 80),
    board: safeString(device.board, 80),
    hardware: safeString(device.hardware, 80),
    fingerprint: safeString(device.fingerprint, 160),
    screen: safeString(device.screen, 40),
    cpu: safeString(device.cpu, 120)
  };
}

export function deviceKeyFor(androidIdHash) {
  const pepper = process.env.DEVICE_PEPPER || '';
  if (!pepper) throw new HttpError(500, 'DEVICE_PEPPER_MISSING', 'DEVICE_PEPPER is not configured.');
  return createHash('sha256').update(`${pepper}:${androidIdHash}`).digest('hex');
}

export function iso(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (typeof value.toMillis === 'function') return new Date(value.toMillis()).toISOString();
  if (typeof value === 'string') return value;
  return null;
}

export function publicProfile(user) {
  if (!user) return null;
  const activeDevice = user.activeDevice
    ? {
        model: user.activeDevice.model || '',
        brand: user.activeDevice.brand || '',
        manufacturer: user.activeDevice.manufacturer || '',
        abi: user.activeDevice.abi || '',
        appVersion: user.activeDevice.appVersion || '',
        lastSeenAt: iso(user.activeDevice.lastSeenAt)
      }
    : null;
  return {
    uid: user.uid,
    email: user.email || '',
    status: user.status || 'active',
    createdAt: iso(user.createdAt),
    plan: user.plan || null,
    planStartedAt: iso(user.planStartedAt),
    planExpiresAt: iso(user.planExpiresAt),
    activeDevice,
    lastSeenAt: iso(user.lastSeenAt),
    lastWebLoginAt: iso(user.lastWebLoginAt)
  };
}

function deviceRecord(info, now) {
  return {
    model: info.model,
    brand: info.brand,
    manufacturer: info.manufacturer,
    board: info.board,
    hardware: info.hardware,
    fingerprint: info.fingerprint,
    screen: info.screen,
    cpu: info.cpu,
    abi: info.abi,
    appVersion: info.appVersion,
    installId: info.installId,
    lastSeenAt: now
  };
}

export async function bindDevice(decoded, info) {
  const uid = decoded.uid;
  const deviceKey = deviceKeyFor(info.androidIdHash);
  const userRef = db().doc(`users/${uid}`);
  const deviceRef = db().doc(`devices/${deviceKey}`);
  let created = false;

  await db().runTransaction(async (tx) => {
    const userSnap = await tx.get(userRef);
    const deviceSnap = await tx.get(deviceRef);
    const user = userSnap.exists ? userSnap.data() : null;
    const device = deviceSnap.exists ? deviceSnap.data() : null;
    const now = new Date();

    if (device && device.uid && device.uid !== uid) {
      throw conflict('DEVICE_IN_USE', 'This phone is already bound to a different CYPHER MD account. Use the correct account or contact support.');
    }
    if (user?.activeDeviceKey && user.activeDeviceKey !== deviceKey) {
      throw conflict('DEVICE_MISMATCH', 'This account is bound to another phone.', {
        activeDevice: user.activeDevice
          ? { model: user.activeDevice.model || '', brand: user.activeDevice.brand || '', lastSeenAt: iso(user.activeDevice.lastSeenAt) }
          : null
      });
    }

    if (!user) {
      created = true;
      const free = freePlanFields(now.getTime());
      tx.set(userRef, {
        uid,
        email: decoded.email || null,
        createdAt: now,
        updatedAt: now,
        status: 'active',
        ...free,
        activeDeviceKey: deviceKey,
        activeDevice: deviceRecord(info, now),
        lastSeenAt: now,
        schemaVersion: 1
      });
    } else {
      tx.set(userRef, {
        updatedAt: now,
        lastSeenAt: now,
        email: user.email || decoded.email || null,
        activeDeviceKey: deviceKey,
        activeDevice: deviceRecord(info, now),
        ...(user.planExpiresAt ? {} : freePlanFields(now.getTime()))
      }, { merge: true });
    }

    tx.set(deviceRef, {
      uid,
      deviceKey,
      createdAt: device?.createdAt || now,
      lastSeenAt: now,
      info: deviceRecord(info, now)
    }, { merge: true });
  });

  const user = (await userRef.get()).data();
  return { user, deviceKey, created };
}

export async function ensureWebUser(decoded) {
  const uid = decoded.uid;
  const userRef = db().doc(`users/${uid}`);
  const snap = await userRef.get();
  const now = new Date();
  if (!snap.exists) {
    const free = freePlanFields(now.getTime());
    await userRef.set({
      uid,
      email: decoded.email || null,
      createdAt: now,
      updatedAt: now,
      status: 'active',
      ...free,
      lastWebLoginAt: now,
      schemaVersion: 1
    });
  } else {
    await userRef.set({ updatedAt: now, lastWebLoginAt: now, email: snap.data().email || decoded.email || null }, { merge: true });
  }
  return (await userRef.get()).data();
}

export async function touchUser(uid, patch = {}) {
  const userRef = db().doc(`users/${uid}`);
  await userRef.set({ updatedAt: new Date(), ...patch }, { merge: true });
  return (await userRef.get()).data();
}

export { FieldValue };
