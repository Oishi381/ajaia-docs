const express = require('express'), Database = require('better-sqlite3'), multer = require('multer');
const mammoth = require('mammoth'), { marked } = require('marked'), sanitize = require('sanitize-html');
const path = require('path'), crypto = require('crypto');

const SECRET = process.env.SESSION_SECRET || 'dev-secret-change-me';
const sign = v => v + '.' + crypto.createHmac('sha256', SECRET).update(String(v)).digest('hex').slice(0, 24);
const clean = h => sanitize(h, {
  allowedTags: ['p','h1','h2','h3','b','strong','i','em','u','ul','ol','li','br','div','span','blockquote','a'],
  allowedAttributes: { a: ['href'] }
});
const esc = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

function createApp(dbFile = process.env.DB_FILE || 'data.db') {
  const db = new Database(dbFile);
  db.exec(`
    create table if not exists users(id integer primary key, email text unique not null, name text not null);
    create table if not exists docs(id integer primary key, title text not null, content text not null default '',
      owner_id integer not null references users(id), updated_at text not null);
    create table if not exists shares(doc_id integer not null references docs(id) on delete cascade,
      user_id integer not null references users(id), role text not null check(role in ('editor','viewer')),
      primary key(doc_id, user_id));`);
  for (const [e, n] of [['alice@example.com','Alice'],['bob@example.com','Bob'],['carol@example.com','Carol']])
    db.prepare('insert or ignore into users(email,name) values(?,?)').run(e, n);

  const app = express();
  app.locals.db = db;
  app.use(express.json({ limit: '2mb' }));
  app.use(express.static(path.join(__dirname, 'public')));
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });

  // --- mocked auth: signed cookie holding user id ---
  app.use((req, res, next) => {
    const m = /(?:^|;\s*)uid=([^;]+)/.exec(req.headers.cookie || '');
    if (m) {
      const [id] = decodeURIComponent(m[1]).split('.');
      if (sign(id) === decodeURIComponent(m[1])) req.user = db.prepare('select * from users where id=?').get(id);
    }
    next();
  });
  const need = (req, res, next) => req.user ? next() : res.status(401).json({ error: 'Not logged in' });

  // returns 'owner' | 'editor' | 'viewer' | null
  const roleOf = (docId, user) => {
    const d = db.prepare('select owner_id from docs where id=?').get(docId);
    if (!d) return undefined;
    if (d.owner_id === user.id) return 'owner';
    const s = db.prepare('select role from shares where doc_id=? and user_id=?').get(docId, user.id);
    return s ? s.role : null;
  };
  const load = (req, res, next) => {
    const r = roleOf(req.params.id, req.user);
    if (r === undefined) return res.status(404).json({ error: 'Document not found' });
    if (r === null) return res.status(403).json({ error: 'You do not have access to this document' });
    req.role = r; next();
  };
  const canEdit = (req, res, next) => req.role === 'viewer' ? res.status(403).json({ error: 'View-only access' }) : next();
  const ownerOnly = (req, res, next) => req.role !== 'owner' ? res.status(403).json({ error: 'Only the owner can do this' }) : next();
  const validTitle = t => typeof t === 'string' && t.trim().length > 0 && t.length <= 200;
  const now = () => new Date().toISOString();

  app.get('/api/users', (req, res) => res.json(db.prepare('select email,name from users').all()));
  app.post('/api/login', (req, res) => {
    const u = db.prepare('select * from users where email=?').get(String(req.body.email || '').toLowerCase().trim());
    if (!u) return res.status(404).json({ error: 'Unknown user' });
    res.setHeader('Set-Cookie', `uid=${encodeURIComponent(sign(u.id))}; Path=/; HttpOnly; SameSite=Lax`);
    res.json(u);
  });
  app.post('/api/logout', (req, res) => { res.setHeader('Set-Cookie', 'uid=; Path=/; Max-Age=0'); res.json({ ok: true }); });
  app.get('/api/me', need, (req, res) => res.json(req.user));

  app.get('/api/docs', need, (req, res) => {
    const owned = db.prepare(`select id,title,updated_at,'owner' as role,null as owner_name from docs where owner_id=? order by updated_at desc`).all(req.user.id);
    const shared = db.prepare(`select d.id,d.title,d.updated_at,s.role,u.name as owner_name from shares s
      join docs d on d.id=s.doc_id join users u on u.id=d.owner_id where s.user_id=? order by d.updated_at desc`).all(req.user.id);
    res.json({ owned, shared });
  });
  app.post('/api/docs', need, (req, res) => {
    const title = req.body.title === undefined ? 'Untitled document' : req.body.title;
    if (!validTitle(title)) return res.status(400).json({ error: 'Title must be 1-200 characters' });
    const r = db.prepare('insert into docs(title,content,owner_id,updated_at) values(?,?,?,?)').run(title.trim(), '', req.user.id, now());
    res.status(201).json({ id: r.lastInsertRowid });
  });
  app.get('/api/docs/:id', need, load, (req, res) => {
    const d = db.prepare('select d.*,u.name as owner_name from docs d join users u on u.id=d.owner_id where d.id=?').get(req.params.id);
    const shares = req.role === 'owner'
      ? db.prepare('select u.email,u.name,s.role from shares s join users u on u.id=s.user_id where s.doc_id=?').all(req.params.id) : [];
    res.json({ ...d, role: req.role, shares });
  });
  app.put('/api/docs/:id', need, load, canEdit, (req, res) => {
    const { title, content } = req.body;
    if (title !== undefined && !validTitle(title)) return res.status(400).json({ error: 'Title must be 1-200 characters' });
    if (content !== undefined && (typeof content !== 'string' || content.length > 1_000_000)) return res.status(400).json({ error: 'Invalid content' });
    const cur = db.prepare('select title,content from docs where id=?').get(req.params.id);
    db.prepare('update docs set title=?,content=?,updated_at=? where id=?')
      .run(title !== undefined ? title.trim() : cur.title, content !== undefined ? clean(content) : cur.content, now(), req.params.id);
    res.json({ ok: true, updated_at: now() });
  });
  app.delete('/api/docs/:id', need, load, ownerOnly, (req, res) => {
    db.prepare('delete from shares where doc_id=?').run(req.params.id);
    db.prepare('delete from docs where id=?').run(req.params.id);
    res.json({ ok: true });
  });

  app.post('/api/docs/:id/share', need, load, ownerOnly, (req, res) => {
    const role = req.body.role === 'viewer' ? 'viewer' : 'editor';
    const target = db.prepare('select * from users where email=?').get(String(req.body.email || '').toLowerCase().trim());
    if (!target) return res.status(404).json({ error: 'No user with that email (try bob@example.com or carol@example.com)' });
    if (target.id === req.user.id) return res.status(400).json({ error: 'You already own this document' });
    db.prepare('insert into shares(doc_id,user_id,role) values(?,?,?) on conflict(doc_id,user_id) do update set role=excluded.role')
      .run(req.params.id, target.id, role);
    res.json({ email: target.email, name: target.name, role });
  });
  app.delete('/api/docs/:id/share/:email', need, load, ownerOnly, (req, res) => {
    const t = db.prepare('select id from users where email=?').get(req.params.email);
    if (t) db.prepare('delete from shares where doc_id=? and user_id=?').run(req.params.id, t.id);
    res.json({ ok: true });
  });

  // Upload .txt / .md / .docx -> new editable document
  app.post('/api/upload', need, upload.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file received' });
    const ext = path.extname(req.file.originalname).toLowerCase();
    try {
      let html;
      if (ext === '.txt') html = req.file.buffer.toString('utf8').split(/\r?\n\r?\n/).map(p => `<p>${esc(p).replace(/\r?\n/g, '<br>')}</p>`).join('');
      else if (ext === '.md') html = marked.parse(req.file.buffer.toString('utf8'));
      else if (ext === '.docx') html = (await mammoth.convertToHtml({ buffer: req.file.buffer })).value;
      else return res.status(400).json({ error: 'Unsupported file type. Use .txt, .md or .docx' });
      const title = path.basename(req.file.originalname, ext).slice(0, 200) || 'Imported document';
      const r = db.prepare('insert into docs(title,content,owner_id,updated_at) values(?,?,?,?)').run(title, clean(html), req.user.id, now());
      res.status(201).json({ id: r.lastInsertRowid });
    } catch (e) { res.status(422).json({ error: 'Could not read that file: ' + e.message }); }
  });

  app.use((err, req, res, next) => {
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File too large (max 2 MB)' });
    console.error(err); res.status(500).json({ error: 'Server error' });
  });
  return app;
}
module.exports = { createApp };
if (require.main === module) {
  const port = process.env.PORT || 3000;
  createApp().listen(port, () => console.log('Listening on http://localhost:' + port));
}
