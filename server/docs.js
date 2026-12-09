'use strict';
/* Документи працівника для перевірки (аудиту): сертифікат Lotto, санепід, логін Spożywcza Pro (і за бажанням підтвердження пройдених szkoleń).
   Бачать і змінюють лише сам працівник і адміністратори. */
const { db, all, get, run } = require('./db');

db.exec(`CREATE TABLE IF NOT EXISTS user_docs (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, kind TEXT NOT NULL, name TEXT, mime TEXT, data BLOB NOT NULL,
  created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS ix_user_docs ON user_docs(user_id, kind);
CREATE TABLE IF NOT EXISTS user_doc_info (
  user_id INTEGER NOT NULL, kind TEXT NOT NULL, valid_until TEXT, login TEXT, note TEXT, updated_by INTEGER, updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY(user_id, kind));`);

const KINDS = ['lotto', 'sanepid', 'spozywcza'];
const MAX_FILES = 6, MAX_BYTES = 8 * 1024 * 1024;
const MIME_OK = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/;

function register(app, { wrap, bad, forbid }) {
  const L = require('./logic');
  const canSee = (req, uid) => { if (!(req.user.id === uid || L.isAdminUser(req.user))) forbid(); };
  const userOf = uid => get('SELECT id, name FROM users WHERE id=?', uid) || bad('not found');
  const view = uid => KINDS.map(kind => ({
    kind,
    info: get('SELECT valid_until, login, note, updated_at FROM user_doc_info WHERE user_id=? AND kind=?', uid, kind) || {},
    files: all('SELECT id, name, mime, created_at, created_by FROM user_docs WHERE user_id=? AND kind=? ORDER BY id', uid, kind).map(f => ({ ...f, by: L.userName(f.created_by) })),
  }));

  app.get('/api/docs/:uid', wrap(req => {
    const uid = Number(req.params.uid); canSee(req, uid);
    return { user: userOf(uid), kinds: view(uid) };
  }));

  app.post('/api/docs/:uid/file', wrap(req => {
    const uid = Number(req.params.uid); canSee(req, uid); userOf(uid);
    const b = req.body || {};
    if (!KINDS.includes(b.kind)) bad('kind');
    const mime = String(b.mime || '').toLowerCase();
    if (!MIME_OK.test(mime)) bad(req.t('err_doc_type'));
    const buf = Buffer.from(String(b.data || '').replace(/^data:[^,]+,/, ''), 'base64');
    if (!buf.length) bad(req.t('err_required'));
    if (buf.length > MAX_BYTES) bad(req.t('err_doc_big'));
    if (get('SELECT count(*) c FROM user_docs WHERE user_id=? AND kind=?', uid, b.kind).c >= MAX_FILES) bad(req.t('err_doc_count', { n: MAX_FILES }));
    const name = String(b.name || '').replace(/[\\/\r\n]/g, ' ').slice(0, 120) || 'document';
    const id = run('INSERT INTO user_docs(user_id,kind,name,mime,data,created_by) VALUES(?,?,?,?,?,?)', uid, b.kind, name, mime, buf, req.user.id).lastInsertRowid;
    L.audit(req.user, null, 'doc_add', { user: L.userName(uid), kind: b.kind, name });
    return { ok: true, id: Number(id) };
  }));

  app.put('/api/docs/:uid/info', wrap(req => {
    const uid = Number(req.params.uid); canSee(req, uid); userOf(uid);
    const b = req.body || {};
    if (!KINDS.includes(b.kind)) bad('kind');
    const vu = /^\d{4}-\d{2}-\d{2}$/.test(b.valid_until || '') ? b.valid_until : null;
    const login = b.login == null ? null : String(b.login).trim().slice(0, 120) || null;
    const note = b.note == null ? null : String(b.note).trim().slice(0, 300) || null;
    run(`INSERT INTO user_doc_info(user_id,kind,valid_until,login,note,updated_by,updated_at) VALUES(?,?,?,?,?,?,datetime('now'))
      ON CONFLICT(user_id,kind) DO UPDATE SET valid_until=excluded.valid_until, login=excluded.login, note=excluded.note, updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
      uid, b.kind, vu, login, note, req.user.id);
    L.audit(req.user, null, 'doc_info', { user: L.userName(uid), kind: b.kind, valid_until: vu, login: login ? '✓' : '' });
    return { ok: true };
  }));

  app.get('/api/docs/file/:id', wrap((req, res) => {
    const f = get('SELECT * FROM user_docs WHERE id=?', Number(req.params.id)); if (!f) bad('not found');
    canSee(req, f.user_id);
    const buf = Buffer.from(f.data);
    res.setHeader('Content-Type', f.mime || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.name || 'document')}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Length', buf.length);
    res.end(buf);
  }));

  app.delete('/api/docs/file/:id', wrap(req => {
    const f = get('SELECT id, user_id, kind, name FROM user_docs WHERE id=?', Number(req.params.id)); if (!f) bad('not found');
    canSee(req, f.user_id);
    run('DELETE FROM user_docs WHERE id=?', f.id);
    L.audit(req.user, null, 'doc_delete', { user: L.userName(f.user_id), kind: f.kind, name: f.name });
    return { ok: true };
  }));

  // адміністратор: хто що вже додав
  app.get('/api/docs-summary', wrap(req => {
    if (!L.isAdminUser(req.user)) forbid();
    const users = all("SELECT id, name FROM users WHERE active=1 AND deleted=0 ORDER BY name");
    const files = all('SELECT user_id, kind, count(*) c FROM user_docs GROUP BY user_id, kind');
    const info = all('SELECT user_id, kind, valid_until, login FROM user_doc_info');
    return users.map(u => ({ id: u.id, name: u.name, kinds: Object.fromEntries(KINDS.map(k => {
      const fc = (files.find(x => x.user_id === u.id && x.kind === k) || {}).c || 0;
      const inf = info.find(x => x.user_id === u.id && x.kind === k) || {};
      return [k, { files: fc, valid_until: inf.valid_until || null, login: !!inf.login }];
    })) }));
  }));
}
module.exports = { register, KINDS };
