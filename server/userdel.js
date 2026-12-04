'use strict';
/* Повне видалення працівника: зникає зі списку «Працівники», не може зайти (логін, пароль, Telegram вимкнено),
   а всі дані — зміни, години, зарплата, премії, звіти — лишаються в програмі під його ім'ям. */
const crypto = require('crypto');
const { db, all, get, run, tx } = require('./db');
const L = require('./logic');

const cols = all('PRAGMA table_info(users)').map(c => c.name);
if (!cols.includes('deleted')) db.exec('ALTER TABLE users ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0');
if (!cols.includes('deleted_at')) db.exec('ALTER TABLE users ADD COLUMN deleted_at TEXT');
if (!cols.includes('deleted_by')) db.exec('ALTER TABLE users ADD COLUMN deleted_by INTEGER');

function register(app, { wrap, bad, forbid }) {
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
