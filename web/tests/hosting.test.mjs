import assert from 'node:assert/strict';
import test from 'node:test';

// Run via firebase emulators:exec --only hosting, against the built production site.
const base = 'http://127.0.0.1:5000';
test('classic Hosting serves the public page and direct admin route but not the pairing mock', async () => {
  const home = await fetch(base), admin = await fetch(`${base}/admin`);
  assert.equal(home.status, 200); assert.equal(admin.status, 200);
  const html = await home.text();
  assert.equal(await admin.text(), html); assert.match(html, /CYPHER MD/);
  assert.equal(await (await fetch(`${base}/admin/users`)).text(), html);
  const entry = html.match(/src="(\/assets\/[^"<>]+\.js)"/)?.[1];
  assert.ok(entry);
  const js = await fetch(base + entry);
  assert.equal(js.status, 200); assert.match(js.headers.get('cache-control') ?? '', /immutable/);
  for (const path of ['/app', '/design/admin', '/runtime.html', '/socket.io/socket.io.js', '/local-build/release.json', '/local-build/cypher-md-test.apk']) assert.equal((await fetch(base + path)).status, 404, path);
});
