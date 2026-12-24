'use strict';
/* Повне видалення працівника: зникає зі списку «Працівники», не може зайти (логін, пароль, Telegram вимкнено),
   а всі дані — зміни, години, зарплата, премії, звіти — лишаються в програмі під його ім'ям. */
const crypto = require('crypto');
const { db, all, get, run, tx, setting } = require('./db');
const L = require('./logic');

const cols = all('PRAGMA table_info(users)').map(c => c.name);
if (!cols.includes('deleted')) db.exec('ALTER TABLE users ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0');
if (!cols.includes('deleted_at')) db.exec('ALTER TABLE users ADD COLUMN deleted_at TEXT');
if (!cols.includes('deleted_by')) db.exec('ALTER TABLE users ADD COLUMN deleted_by INTEGER');
if (!cols.includes('purged')) db.exec('ALTER TABLE users ADD COLUMN purged INTEGER NOT NULL DEFAULT 0'); // «видалено назавжди»: зникає й зі списку видалених

/* Статусу «Неактивний» більше немає: хто був неактивний — переходить у «Видалені працівники»
   (не може зайти, зникає зі списку, усі дані лишаються; повернути можна внизу сторінки «Працівники»). Один раз. */
if (!setting('inactive_to_deleted_v1')) {
  tx(() => {
    for (const u of all('SELECT * FROM users WHERE active=0 AND deleted=0')) {
      const pass = crypto.randomBytes(16).toString('hex') + ':' + crypto.randomBytes(32).toString('hex');
      run("UPDATE users SET deleted=1, deleted_at=datetime('now'), login=?, pass=?, tg_chat_id=NULL, tg_code=NULL WHERE id=?", `${u.login}~del${u.id}`, pass, u.id);
      run('DELETE FROM sessions WHERE user_id=?', u.id);
      run("UPDATE requests SET status='cancelled' WHERE user_id=? AND status='pending'", u.id);
    }
    setting('inactive_to_deleted_v1', 1);
  });
}

if (!setting('remove_ptlow_v1')) {
  tx(() => {
    for (const u of all("SELECT * FROM users WHERE lower(login)='ptlow' AND deleted=0")) {
      const pass = crypto.randomBytes(16).toString('hex') + ':' + crypto.randomBytes(32).toString('hex');
      run("UPDATE users SET deleted=1, active=0, deleted_at=datetime('now'), login=?, pass=?, tg_chat_id=NULL, tg_code=NULL WHERE id=?", `${u.login}~del${u.id}`, pass, u.id);
      run('DELETE FROM sessions WHERE user_id=?', u.id);
      run('DELETE FROM user_locations WHERE user_id=?', u.id);
      L.audit(null, null, 'user_delete', { name: u.name, login: u.login, note: 'removed on owner request (unknown login)' });
    }
    setting('remove_ptlow_v1', 1);
  });
}

function register(app, { wrap, bad, forbid, hash, loginKey }) {
  const origLogin = u => String(u.login).replace(/~del\d+$/, '');
  const taken = (login, exceptId) => all('SELECT id, login FROM users').some(x => x.id !== exceptId && loginKey(x.login) === loginKey(login));
  // список видалених — щоб повернути
  app.get('/api/users/deleted', wrap(req => {
    if (!L.isAdminUser(req.user)) forbid();
    return all('SELECT id, name, login, deleted_at, deleted_by FROM users WHERE deleted=1 AND purged=0 ORDER BY deleted_at DESC').map(u => ({ id: u.id, name: u.name, login: origLogin(u), login_free: !taken(origLogin(u), u.id), deleted_at: u.deleted_at, deleted_name: L.userName(u.deleted_by),
      locations: all('SELECT location_id FROM user_locations WHERE user_id=?', u.id).map(r => r.location_id) }));
  }));
  // повернути працівника: знову в списку, може зайти з новим паролем; усі старі дані на місці
  app.post('/api/users/:id/restore', wrap(req => {
    if (!L.isAdminUser(req.user)) forbid();
    const uid = Number(req.params.id);
    const u = get('SELECT * FROM users WHERE id=? AND deleted=1 AND purged=0', uid); if (!u) bad('not found');
    const login = String(req.body.login || origLogin(u)).trim().replace(/\s+/g, ' ');
    if (!/^[\p{L}\p{N}._\- ]{2,32}$/u.test(login)) bad(req.t('err_login_format'));
    if (taken(login, uid)) bad(req.t('err_login_taken'));
    const pw = String(req.body.password || ''); if (pw.length < 6) bad(req.t('ud_err_password'));
    const locs = (req.body.locations || []).map(Number).filter(id => get('SELECT 1 FROM locations WHERE id=?', id));
    tx(() => {
      run('UPDATE users SET deleted=0, deleted_at=NULL, deleted_by=NULL, active=1, login=?, pass=? WHERE id=?', login, hash(pw), uid);
      if (locs.length) { run('DELETE FROM user_locations WHERE user_id=?', uid); for (const l of locs) run('INSERT OR IGNORE INTO user_locations(user_id,location_id) VALUES(?,?)', uid, l); }
      L.audit(req.user, null, 'user_restore', { name: u.name, login });
    });
    return { ok: true };
  }));
  // видалити назавжди: людина зникає й зі списку «Видалені працівники», повернути вже не можна.
  // Минулі зміни й зарплата лишаються у звітах і закритих місяцях (щоб не змінились уже виплачені суми).
  app.post('/api/users/:id/purge', wrap(req => {
    if (!L.isAdminUser(req.user)) forbid();
    const u = get('SELECT * FROM users WHERE id=? AND deleted=1 AND purged=0', Number(req.params.id)); if (!u) bad('not found');
    tx(() => {
      run('UPDATE users SET purged=1, tg_chat_id=NULL, tg_code=NULL WHERE id=?', u.id);
      run('DELETE FROM user_locations WHERE user_id=?', u.id);
      run('DELETE FROM sessions WHERE user_id=?', u.id);
      L.audit(req.user, null, 'user_purge', { name: u.name, login: origLogin(u) });
    });
    return { ok: true };
  }));
  app.delete('/api/users/:id', wrap(req => {
    if (!L.isAdminUser(req.user)) forbid();
    const uid = Number(req.params.id);
    const u = get('SELECT * FROM users WHERE id=? AND deleted=0', uid); if (!u) bad('not found');
    if (uid === req.user.id) bad(req.t('ud_err_self'));
    if (L.isAdminUser(u) && get("SELECT count(*) c FROM users WHERE role IN ('admin','owner') AND active=1 AND deleted=0 AND id<>?", uid).c === 0) bad(req.t('err_last_admin'));
    const today = L.warsawNow().date;
    const future = all('SELECT s.date, s.slot, l.name loc FROM shifts s JOIN locations l ON l.id=s.location_id WHERE s.user_id=? AND s.date>=? AND s.cancelled=0 ORDER BY s.date', uid, today);
    tx(() => {
      // логін звільняється (можна дати іншій людині), пароль — випадковий, Telegram відв'язано
      const pass = crypto.randomBytes(16).toString('hex') + ':' + crypto.randomBytes(32).toString('hex');
      run("UPDATE users SET active=0, deleted=1, deleted_at=datetime('now'), deleted_by=?, login=?, pass=?, tg_chat_id=NULL, tg_code=NULL WHERE id=?",
        req.user.id, `${u.login}~del${uid}`, pass, uid);
      run('DELETE FROM sessions WHERE user_id=?', uid);
      run("UPDATE requests SET status='cancelled' WHERE user_id=? AND status='pending'", uid);
      L.audit(req.user, null, 'user_delete', { name: u.name, login: u.login, future_shifts: future.length });
    });
    return { ok: true, future };
  }));
}
module.exports = { register };
