'use strict';
/* Навчання в графіку: до зміни (напр. 1-ї) можна додати людину на навчання з конкретними годинами (напр. 06:00–10:00).
   Оплачується за ставкою навчання, коли час минув і графік опубліковано. Це не порушує правило «одна людина на зміну». */
const { db, all, get, run } = require('./db');

db.exec(`CREATE TABLE IF NOT EXISTS sched_training (
  id INTEGER PRIMARY KEY, location_id INTEGER NOT NULL, date TEXT NOT NULL, slot TEXT NOT NULL, user_id INTEGER NOT NULL,
  start INTEGER NOT NULL, end INTEGER NOT NULL, comment TEXT, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS ix_sched_training ON sched_training(location_id, date);`);

const SLOTS = ['s1', 's2', 'rs', 'dl']; // dl — навчання на доставці (палети): без годин, 50% оплати за палети
function forWeek(locId, from, to) {
  const L = require('./logic');
  return all('SELECT * FROM sched_training WHERE location_id=? AND date BETWEEN ? AND ? ORDER BY start', locId, from, to).map(r => ({ ...r, name: L.userName(r.user_id) }));
}
/** Додає хвилини навчання до записів зарплати (computeRecords). */
function credit(rec, locIds, from, to, userId, now) {
  const L = require('./logic');
  const ph = locIds.map(() => '?').join(',');
  for (const s of all(`SELECT * FROM sched_training WHERE location_id IN (${ph}) AND date BETWEEN ? AND ?${userId ? ' AND user_id=' + Number(userId) : ''}`, ...locIds, from, to)) {
    if (!L.isPublished(s.location_id, s.date)) continue;
    if (s.slot === 'dl') { // палети: половина суми за підтверджену доставку цього дня
      const del = get('SELECT pallets FROM deliveries WHERE location_id=? AND date=? AND pallets IS NOT NULL', s.location_id, s.date);
      if (!del) continue;
      const r = rec(s.location_id, s.user_id, s.date);
      r.trPal = (r.trPal || 0) + L.palletPay(del.pallets) * L.TRAINING_PALLET_SHARE; r.trPalCount = (r.trPalCount || 0) + 1;
      (r.trainings = r.trainings || []).push(s);
      continue;
    }
    if (!(s.date < now.date || (s.date === now.date && s.end <= now.min))) continue;
    const r = rec(s.location_id, s.user_id, s.date);
    r.training += s.end - s.start;
    (r.trainings = r.trainings || []).push(s);
  }
}

function register(app, { wrap, bad, forbid, notify, tFor }) {
  const L = require('./logic');
  const admin = req => { if (!L.isAdminUser(req.user)) forbid(); };
  app.post('/api/training', wrap(req => {
    admin(req);
    const b = req.body || {}; const t = req.t;
    const locId = Number(b.location_id); const loc = get('SELECT * FROM locations WHERE id=?', locId); if (!loc) bad('location');
    const date = String(b.date || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) bad('date');
    const slot = SLOTS.includes(b.slot) ? b.slot : 's1';
    if (L.isClosed(locId, date)) bad(t('err_month_closed', { month: L.monthOf(date) }));
    const uid = Number(b.user_id); const u = get('SELECT * FROM users WHERE id=? AND active=1', uid); if (!u) bad(t('tr_err_who'));
    const isPal = slot === 'dl';
    const start = isPal ? 0 : L.parseHM(b.start), end = isPal ? 0 : L.parseHM(b.end);
    if (!isPal && (start == null || end == null || !(start < end))) bad(t('tr_err_time'));
    if (isPal && get("SELECT 1 FROM sched_training WHERE location_id=? AND date=? AND user_id=? AND slot='dl'", locId, date, uid)) bad(t('tr_err_pal_dup', { name: u.name }));
    // людина не може бути одночасно на своїй зміні / іншому навчанні
    const busy = all("SELECT s.*, l.name loc FROM shifts s JOIN locations l ON l.id=s.location_id WHERE s.user_id=? AND s.date=? AND s.cancelled=0 AND s.slot IN ('s1','s2','rs','s1x','s2x','rsx')", uid, date)
      .find(s => !isPal && s.start < end && start < s.end);
    if (busy) bad(t('tr_err_busy', { name: u.name, where: `${busy.loc} · ${t('slot_' + busy.slot.replace(/x$/, ''))} ${L.hm(busy.start)}–${L.hm(busy.end)}` }));
    const busy2 = isPal ? null : all("SELECT * FROM sched_training WHERE user_id=? AND date=? AND slot!='dl'", uid, date).find(s => s.start < end && start < s.end);
    if (busy2) bad(t('tr_err_busy', { name: u.name, where: `${t('tr_short')} ${L.hm(busy2.start)}–${L.hm(busy2.end)}` }));
    const id = run('INSERT INTO sched_training(location_id,date,slot,user_id,start,end,comment,created_by) VALUES(?,?,?,?,?,?,?,?)', locId, date, slot, uid, start, end, String(b.comment || '').slice(0, 200), req.user.id).lastInsertRowid;
    L.audit(req.user, locId, 'training_add', { date, slot: t('slot_' + slot), name: u.name, time: isPal ? t('tr_pal_lbl') : `${L.hm(start)}–${L.hm(end)}` });
    if (L.isPublished(locId, date)) { const tt = tFor(uid); notify(uid, tt('n_training', { loc: loc.name, date, time: isPal ? tt('tr_pal_lbl') : `${L.hm(start)}–${L.hm(end)}` }), 'shift'); }
    return { ok: true, id: Number(id) };
  }));
  app.delete('/api/training/:id', wrap(req => {
    admin(req);
    const s = get('SELECT * FROM sched_training WHERE id=?', Number(req.params.id)); if (!s) bad('not found');
    if (L.isClosed(s.location_id, s.date)) bad(req.t('err_month_closed', { month: L.monthOf(s.date) }));
    run('DELETE FROM sched_training WHERE id=?', s.id);
    const tm = tt => s.slot === 'dl' ? tt('tr_pal_lbl') : `${L.hm(s.start)}–${L.hm(s.end)}`;
    L.audit(req.user, s.location_id, 'training_delete', { date: s.date, name: L.userName(s.user_id), time: tm(req.t) });
    if (L.isPublished(s.location_id, s.date)) { const tt = tFor(s.user_id); notify(s.user_id, tt('n_training_del', { loc: (get('SELECT name FROM locations WHERE id=?', s.location_id) || {}).name, date: s.date, time: tm(tt) }), 'shift'); }
    return { ok: true };
  }));
}
module.exports = { forWeek, credit, register };
