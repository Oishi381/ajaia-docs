const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { createApp } = require('../server');

const dbFile = path.join(os.tmpdir(), `ajaia-${Date.now()}.db`);
let server, base, app;
test.before(async () => { app = createApp(dbFile); server = app.listen(0); base = 'http://localhost:' + server.address().port; });
test.after(() => {
  server.close(); app.locals.db.close();
  try { fs.rmSync(dbFile, { force: true }); } catch {}
});

async function call(cookie, method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}
const login = async email => (await call(null, 'POST', '/api/login', { email })).cookie;

test('sharing: owner/shared distinction, access control, roles, sanitisation', async () => {
  const alice = await login('alice@example.com'), bob = await login('bob@example.com');
  const { body: { id } } = await call(alice, 'POST', '/api/docs', {});
  await call(alice, 'PUT', `/api/docs/${id}`, { title: 'Plan', content: '<p>Hello <b>world</b></p><script>alert(1)</script>' });

  assert.equal((await call(bob, 'GET', `/api/docs/${id}`)).status, 403, 'unshared doc is private');
  assert.equal((await call(null, 'GET', `/api/docs/${id}`)).status, 401, 'login required');

  assert.equal((await call(alice, 'POST', `/api/docs/${id}/share`, { email: 'bob@example.com', role: 'viewer' })).status, 200);
  const list = (await call(bob, 'GET', '/api/docs')).body;
  assert.equal(list.owned.length, 0); assert.equal(list.shared[0].title, 'Plan'); assert.equal(list.shared[0].role, 'viewer');
  const doc = (await call(bob, 'GET', `/api/docs/${id}`)).body;
  assert.equal(doc.content, '<p>Hello <b>world</b></p>', 'formatting kept, script stripped');
  assert.equal((await call(bob, 'PUT', `/api/docs/${id}`, { title: 'X' })).status, 403, 'viewer cannot edit');
  assert.equal((await call(bob, 'POST', `/api/docs/${id}/share`, { email: 'carol@example.com' })).status, 403, 'only owner shares');

  await call(alice, 'POST', `/api/docs/${id}/share`, { email: 'bob@example.com', role: 'editor' });
  assert.equal((await call(bob, 'PUT', `/api/docs/${id}`, { title: 'Renamed' })).status, 200, 'editor can edit');
  assert.equal((await call(bob, 'DELETE', `/api/docs/${id}`)).status, 403, 'editor cannot delete');
});

test('validation and markdown upload', async () => {
  const alice = await login('alice@example.com');
  assert.equal((await call(alice, 'POST', '/api/docs', { title: '   ' })).status, 400);
  const fd = new FormData(); fd.append('file', new Blob(['# Title\n\n- one\n- two']), 'notes.md');
  const r = await fetch(base + '/api/upload', { method: 'POST', headers: { Cookie: alice }, body: fd });
  assert.equal(r.status, 201); const { id } = await r.json();
  const d = (await call(alice, 'GET', `/api/docs/${id}`)).body;
  assert.equal(d.title, 'notes'); assert.match(d.content, /<h1[^>]*>Title<\/h1>/); assert.match(d.content, /<li>one<\/li>/);
  const bad = new FormData(); bad.append('file', new Blob(['x']), 'a.exe');
  assert.equal((await fetch(base + '/api/upload', { method: 'POST', headers: { Cookie: alice }, body: bad })).status, 400);
});
