'use strict';
/*
 * Додатковий час: повна історія (усі записи, включно з анульованими) і анулювання навіть після підтвердження.
 * Анульований запис не видаляється: зберігається, хто, коли й чому анулював.
 */
const { db, all, get, run } = require('./db');
const L = require('./logic');
const { notify } = require('./notify');
const { tr } = require('../public/i18n.js');

for (const col of ['annulled_by INTEGER', 'annulled_at TEXT', 'annul_reason TEXT']) {
  try { db.exec(`ALTER TABLE adjustments ADD COLUMN ${col}`); } catch (_) { /* уже є */ }
}
const tFor = uid => { const u = get('SELECT lang FROM users WHERE id=?', uid); return (k, p) => tr((u && u.lang) || 'uk', k, p); };
const locName = id => (get('SELECT name FROM locations WHERE id=?', id) || {}).name || '';

/** Анулювати запис (і підтверджений теж). */
function annul(req, a, reason) {
  if (a.deleted) throw Object.assign(new Error(req.t('err_adj_already_annulled')), { status: 400 });
  run("UPDATE adjustments SET deleted=1, annulled_by=?, annulled_at=datetime('now'), annul_reason=? WHERE id=?", req.user.id, reason || null, a.id);
  L.audit(req.user, a.location_id, 'adjustment_annul', { user: L.userName(a.user_id), date: a.date, kind: a.kind, minutes: a.minutes, comment: a.comment, reason: reason || '' });
  const t = tFor(a.user_id);
  notify(a.user_id, t('n_adj_annulled', { kind: t('kind_' + a.kind), minutes: (a.minutes > 0 ? '+' : '') + a.minutes, date: a.date, reason: reason ? ` — ${reason}` : '' }), 'decision');
}

/** Для графіка (лише адміністраторам): сума додаткового часу по днях і працівниках на локації. */
function weekMap(locId, from, to) {
  const out = {};
  for (const a of all("SELECT date, user_id, SUM(minutes) m, COUNT(*) n, GROUP_CONCAT(minutes || ' хв: ' || COALESCE(comment,''), ' | ') info FROM adjustments WHERE deleted=0 AND kind='extra' AND location_id=? AND date BETWEEN ? AND ? GROUP BY date, user_id", locId, from, to))
    (out[a.date] = out[a.date] || {})[a.user_id] = { m: a.m, n: a.n, info: a.info };
  return out;
}

function register(app, h) {
  const { wrap, needAdmin, bad, forbid } = h;
  const needAnyAdmin = req => { if (!L.isAdminUser(req.user)) forbid(); };
  // повна історія
  app.get('/api/adjustments', wrap(req => {
    needAnyAdmin(req);
    const q = req.query; const cond = []; const p = [];
    if (q.loc && q.loc !== 'all') { cond.push('location_id=?'); p.push(Number(q.loc)); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.from || '')) { cond.push('date>=?'); p.push(q.from); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.to || '')) { cond.push('date<=?'); p.push(q.to); }
    if (q.user) { cond.push('user_id=?'); p.push(Number(q.user)); }
    if (q.kind === 'extra' || q.kind === 'training') { cond.push('kind=?'); p.push(q.kind); }
    if (q.status === 'active') cond.push('deleted=0'); else if (q.status === 'annulled') cond.push('deleted=1');
    const rows = all(`SELECT * FROM adjustments ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY date DESC, id DESC LIMIT 1000`, ...p);
    return rows.map(a => ({ ...a, location: locName(a.location_id), user_name: L.userName(a.user_id), created_name: L.userName(a.created_by), approved_name: L.userName(a.approved_by),
      annulled_name: L.userName(a.annulled_by), closed: L.isClosed(a.location_id, a.date) }));
  }));
  app.post('/api/adjustments/:id/annul', wrap(req => {
    const a = get('SELECT * FROM adjustments WHERE id=?', Number(req.params.id)); if (!a) bad('not found');
    needAdmin(req, a.location_id);
    if (L.isClosed(a.location_id, a.date)) bad(req.t('err_month_closed', { month: L.monthOf(a.date) }));
    const reason = String(req.body.reason || '').trim().slice(0, 300);
    if (!reason) bad(req.t('err_comment_required'));
    annul(req, a, reason);
    return { ok: true };
  }));
}
module.exports = { register, annul, weekMap };
