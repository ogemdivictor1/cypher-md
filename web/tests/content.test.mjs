import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, collection, doc, setDoc, getDocFromServer, getDocsFromServer, limit, orderBy, query, onSnapshot, Timestamp, where, terminate } from 'firebase/firestore';
import { editPost, publishPost, publishPromo, recent, visibility } from '../src/site/content.ts';
import { prices, setPrices, subscribers, updateSubscriber, userCounts, receipts } from '../src/site/management.ts';

const projectId = 'demo-cypher';
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '', fsHost = process.env.FIRESTORE_EMULATOR_HOST ?? '';
for (const host of [authHost, fsHost]) assert.match(host, /^(127\.0\.0\.1|localhost):\d+$/, 'Both local emulators are required');
function client(t) {
  const app = initializeApp({ projectId, apiKey: 'demo-only', appId: 'demo-test' }, randomUUID());
  const auth = getAuth(app), db = getFirestore(app);
  connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
  const [host, port] = fsHost.split(':'); connectFirestoreEmulator(db, host, Number(port));
  t.after(async () => { await terminate(db); await deleteApp(app); });
  return { auth, db };
}
async function account(t, admin = false, verified = true) {
  const c = client(t), email = `${randomUUID()}@example.test`, password = randomUUID();
  const { user } = await createUserWithEmailAndPassword(c.auth, email, password);
  // Local emulator admin fixture only. These are not browser permissions.
  const res = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:update`, {
    method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: user.uid, emailVerified: verified, customAttributes: JSON.stringify({ admin }) })
  });
  assert.equal(res.status, 200, 'Emulator created test claims');
  await signOut(c.auth); await signInWithEmailAndPassword(c.auth, email, password);
  return c.db;
}
const denied = p => assert.rejects(p, e => e.code === 'permission-denied');

// Attach BEFORE publication: proves an already-open phone-shaped query gets additions and removals.
function watch(q, feed) {
  let last, failure; const pending = new Set();
  const stop = onSnapshot(q, { includeMetadataChanges: true }, s => {
    if (!s.metadata.fromCache) { last = s.docs; for (const check of pending) check(); }
  }, e => { failure = e; for (const check of pending) check(); });
  function until(predicate, phase) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(check); reject(new Error(`${feed} ${phase}: no matching server snapshot in 40s (last server size=${last?.length ?? 'none'})`)); }, 40000);
      function check() {
        if (!failure && (!last || !predicate(last))) return;
        clearTimeout(timer); pending.delete(check); failure ? reject(failure) : resolve(last);
      }
      pending.add(check); check();
    });
  }
  return { until, stop };
}

test('website publishes posts and promos to verified live readers; hiding removes them and readers cannot publish', { timeout: 120000 }, async t => {
  const admin = await account(t, true), reader = await account(t), anonymous = client(t).db, unverified = await account(t, false, false);
  const postQuery = db => query(collection(db, 'announcements'), where('active', '==', true), orderBy('createdAt', 'desc'), limit(30));
  const offerQuery = db => query(collection(db, 'promos'), where('active', '==', true), where('expiresAt', '>', Timestamp.now()), orderBy('expiresAt'), limit(30));
  const posts = watch(postQuery(reader), 'announcements'), offers = watch(offerQuery(reader), 'promos');
  try {
    await Promise.all([posts.until(() => true,'initial'), offers.until(() => true,'initial')]);
    const post = await publishPost(admin, 'Release notes', 'Available in the app now.', 'release');
    const code = `TEST-${randomUUID().slice(0, 8).toUpperCase()}`;
    const promo = { code, label: 'Test deal', percentOff: 25, appliesTo: 'month_30', endDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10), maxUses: 0 };
    await publishPromo(admin, promo);
    const arrivals = await Promise.all([posts.until(ds => ds.some(d => d.id === post.id),'publish'), offers.until(ds => ds.some(d => d.id === code),'publish')]);
    assert.equal(arrivals[0].find(d => d.id === post.id).data().message, 'Available in the app now.');
    const data = arrivals[1].find(d => d.id === code).data();
    assert.equal(data.percentOff, 25); assert.equal(data.appliesTo, 'month_30'); assert.equal(data.uses, 0);
    await assert.rejects(publishPromo(admin, promo), /already exists/);
    await editPost(admin,post.id,'Revised headline','Updated content.','maintenance');
    await publishPromo(admin,{...promo,percentOff:30},true);
    await Promise.all([posts.until(ds=>ds.some(d=>d.id===post.id && d.get('message')==='Updated content.'),'edit'),
      offers.until(ds=>ds.some(d=>d.id===code && d.get('percentOff')===30 && d.get('uses')===0),'edit')]);
    await denied(getDocsFromServer(recent(reader, 'announcements')));
    await denied(getDocsFromServer(postQuery(anonymous))); await denied(getDocsFromServer(offerQuery(unverified)));
    await denied(publishPost(reader, 'Title', 'Body', 'promo')); await denied(visibility(reader, 'promos', code, false));
    await Promise.all([visibility(admin, 'announcements', post.id, false), visibility(admin, 'promos', code, false)]);
    await Promise.all([posts.until(ds => !ds.some(d => d.id === post.id),'hide'), offers.until(ds => !ds.some(d => d.id === code),'hide')]);
    await denied(getDocFromServer(doc(reader, 'announcements', post.id))); await denied(getDocFromServer(doc(reader, 'promos', code)));
    assert.equal((await getDocFromServer(doc(admin, 'promos', code))).data().active, false);
  } finally { posts.stop(); offers.stop(); }
});

test('operations pages respect admin-only access and preserve account/device ownership and catalog updates', { timeout: 60000 }, async t => {
  const admin = await account(t, true), reader = await account(t);
  const { uid, email } = getAuth(reader.app).currentUser;
  const key = (randomUUID()+randomUUID()).replaceAll('-', ''), userRef=doc(admin,'users',uid), deviceRef=doc(admin,'devices',key);
  const trial=Timestamp.fromMillis(Date.now()-86400000), expires=Timestamp.fromMillis(Date.now()+86400000);
  await setDoc(userRef,{ email, activeDeviceKey:key, trialStartedAt:trial, plan:'year_365', planExpiresAt:expires });
  await setDoc(deviceRef,{ uid, model:'Review phone' });
  const page=await subscribers(admin,10,undefined,email);
  assert.equal(page.rows[0].device,'Review phone'); assert.equal(page.rows[0].status,'active');
  await denied(subscribers(reader,10)); await denied(setPrices(reader,{id:'month_30',price:1200}));
  await denied(updateSubscriber(reader,uid,'extend')); await denied(updateSubscriber(reader,uid,'block'));
  await setPrices(admin,{id:'month_30',price:3000}); await setPrices(admin,'raise');
  assert.equal((await prices(admin)).find(p=>p.id==='month_30').price,3300);
  await updateSubscriber(admin,uid,'extend'); await updateSubscriber(admin,uid,'block');
  const updated=(await getDocFromServer(userRef)).data(); assert.equal(updated.plan,'year_365');
  assert.equal(updated.planExpiresAt.toMillis(),expires.toMillis()+30*86400000); assert.equal(updated.status,'blocked');
  await updateSubscriber(admin,uid,'unblock'); await updateSubscriber(admin,uid,'unbind');
  assert.equal((await getDocFromServer(userRef)).data().activeDeviceKey,null); assert.equal((await getDocFromServer(deviceRef)).exists(),false);
  assert.equal((await getDocFromServer(userRef)).data().trialStartedAt.toMillis(),trial.toMillis());
  assert.ok((await userCounts(admin)).total>=1); assert.ok(Array.isArray((await receipts(admin)).rows));
});
