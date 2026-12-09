// Run with the Auth AND Firestore emulators under the dedicated demo project (see README.md).
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import test from 'node:test';

const project = 'demo-cypher';
function localHost(name) {
  const host = process.env[name];
  assert.match(host ?? '', /^(localhost|127\.0\.0\.1):\d+$/, `Local ${name} required`);
  return `http://${host}`;
}
const auth = localHost('FIREBASE_AUTH_EMULATOR_HOST');
const db = localHost('FIRESTORE_EMULATOR_HOST');
const documents = `projects/${project}/databases/(default)/documents`;
const password = () => `app-${randomUUID()}`;
const hash = text => createHash('sha256').update(text).digest('hex');
const text = stringValue => ({ stringValue });

async function request(url, { method = 'GET', token, body, status = 200 } = {}) {
  const res = await fetch(url, { method, headers: {
    'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` })
  }, ...(body && { body: JSON.stringify(body) }) });
  const data = await res.json();
  // Never print accounts, credentials, verification codes or response bodies on failure.
  assert.equal(res.status, status, `${method} ${new URL(url).pathname}: ${res.status} ${data.error?.status ?? data.error?.code ?? ''}`);
  return data;
}
function action(op, body, status = 200) {
  return request(`${auth}/identitytoolkit.googleapis.com/v1/accounts:${op}?key=demo`, {
    method: 'POST', body: { returnSecureToken: true, ...body }, status
  });
}
function google(email, idToken, verified = true) {
  // Strict JSON is the Auth emulator's documented mock identity-provider input.
  const claims = { sub: hash(email), email, email_verified: verified };
  return action('signInWithIdp', { requestUri: 'http://localhost', ...(idToken && { idToken }),
    postBody: new URLSearchParams({ providerId: 'google.com', id_token: JSON.stringify(claims) }).toString() });
}
const write = (path, fields, stamp) => ({ update: { name: `${documents}/${path}`, fields },
  ...(stamp && { updateTransforms: [{ fieldPath: stamp, setToServerValue: 'REQUEST_TIME' }] }) });
const commit = (token, writes, status = 200) => request(`${db}/v1/${documents}:commit`, { method: 'POST', token, body: { writes }, status });
const read = (path, token, status = 200) => request(`${db}/v1/${documents}/${path}`, { token, status });
function enrollment(user, key, more = {}) {
  return [write(`users/${user.localId}`, { email: text(user.email), displayName: text('Emulator test'), activeDeviceKey: text(key), ...more }, 'trialStartedAt'),
    write(`devices/${key}`, { uid: text(user.localId), model: text('Test') }, 'boundAt')];
}
async function verifyEmail(user) {
  await action('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: user.idToken });
  const { oobCodes } = await request(`${auth}/emulator/v1/projects/${project}/oobCodes`);
  const code = oobCodes.find(c => c.email === user.email && c.requestType === 'VERIFY_EMAIL');
  assert.ok(code, 'Verification email issued');
  await action('update', { oobCode: code.oobCode });
}

test('Google-first onboarding requires a linked app password; either provider returns the same bound account', async () => {
  const email = `google-${randomUUID()}@example.test`, pass = password(), key = hash(email);
  const first = await google(email);
  const docs = enrollment(first, key);
  await commit(first.idToken, docs, 403);
  await action('update', { idToken: first.idToken, email, password: pass });
  const again = await google(email); // interrupted before proof: still cannot start a trial
  assert.equal(again.localId, first.localId);
  await commit(again.idToken, docs, 403);
  const byPassword = await action('signInWithPassword', { email, password: pass });
  assert.equal(byPassword.localId, first.localId);
  await commit(byPassword.idToken, docs);
  for (const u of [byPassword, await google(email)]) {
    assert.equal(u.localId, first.localId);
    assert.equal((await read(`devices/${key}`, u.idToken)).fields.uid.stringValue, u.localId);
  }
  await action('signInWithPassword', { email, password: password() }, 400);
  const { oobCodes } = await request(`${auth}/emulator/v1/projects/${project}/oobCodes`);
  assert.ok(!oobCodes.some(c => c.email === email && c.requestType === 'VERIFY_EMAIL'), 'verified Google enrollment required no email link');
});

test('a Google identity with an unverified address can set a password but cannot enroll until verified', async () => {
  const email = `unverified-google-${randomUUID()}@example.test`, pass = password(), key = hash(email);
  const g = await google(email, undefined, false);
  await action('update', { idToken: g.idToken, email, password: pass });
  const signed = await action('signInWithPassword', { email, password: pass });
  assert.equal(signed.localId, g.localId);
  await commit(signed.idToken, enrollment(signed, key), 403);
  await verifyEmail(signed);
  const refreshed = await action('signInWithPassword', { email, password: pass });
  await commit(refreshed.idToken, enrollment(refreshed, key));
  await read(`devices/${key}`, refreshed.idToken);
});

test('verified email-first enrollment, explicit Google link, reset, and server-only entitlement changes', async () => {
  const email = `email-${randomUUID()}@example.test`, pass = password(), key = hash(email);
  const signup = await action('signUp', { email, password: pass });
  const docs = enrollment(signup, key), profile = `users/${signup.localId}`;
  await commit(signup.idToken, docs, 403);
  await verifyEmail({ ...signup, email });
  const u = await action('signInWithPassword', { email, password: pass });
  await commit(u.idToken, [docs[0]], 403); // device must be created in the same atomic commit
  await commit(u.idToken, enrollment(u, key, { plan: text('year_365') }), 403);
  await commit(u.idToken, enrollment(u, key));
  const linked = await google(email, u.idToken);
  assert.equal(linked.localId, u.localId);
  assert.equal((await google(email)).localId, u.localId);
  await read(`devices/${key}`, linked.idToken);
  await commit(u.idToken, enrollment(u, hash(randomUUID())), 403);

  const otherEmail = `other-${randomUUID()}@example.test`, otherPassword = password();
  const other = await action('signUp', { email: otherEmail, password: otherPassword });
  await verifyEmail({ ...other, email: otherEmail });
  const second = await action('signInWithPassword', { email: otherEmail, password: otherPassword });
  await read(profile, second.idToken, 403);
  await commit(second.idToken, enrollment(second, key), 403);
  await commit(u.idToken, [write(`payments/${randomUUID()}`, { uid: text(u.localId), status: text('success') })], 403);

  const { fields } = await read(profile, u.idToken);
  const expired = { ...fields, planExpiresAt: { timestampValue: '2001-01-01T00:00:00Z' } };
  await commit(u.idToken, [write(profile, expired)], 403);
  await commit('owner', [write(profile, expired)]); // local emulator admin fixture only
  await read(`devices/${key}`, u.idToken, 403);
  await commit('owner', [write(profile, { ...fields, status: text('blocked') })]);
  await read(`devices/${key}`, linked.idToken, 403);

  await action('sendOobCode', { requestType: 'PASSWORD_RESET', email });
  const { oobCodes } = await request(`${auth}/emulator/v1/projects/${project}/oobCodes`);
  const reset = oobCodes.find(c => c.email === email && c.requestType === 'PASSWORD_RESET');
  assert.ok(reset, 'Reset email issued');
  const verifiedReset = await action('resetPassword', { oobCode: reset.oobCode });
  assert.equal(verifiedReset.email, email);
  const replacement = password();
  await action('resetPassword', { oobCode: reset.oobCode, newPassword: replacement });
  await action('resetPassword', { oobCode: reset.oobCode }, 400); // one-time link consumed
  assert.equal((await action('signInWithPassword', { email, password: replacement })).localId, u.localId);
});
