'use strict';
/*
 * Розділення зміни: напр. 2-га зміна 14:30–23:00 — працівник А до 18:00, з 18:00 до 23:00 його заміняє Б.
 * Друга частина зберігається як окремий запис зі слотом «s2x» (аналогічно «s1x», «rsx») і оплачується тому, хто її відпрацював.
 */
const { all, get, run, tx } = require('./db');
const L = require('./logic');
const { notify } = require('./notify');
const { tr } = require('../public/i18n.js');

const tFor = uid => { const u = get('SELECT lang FROM users WHERE id=?', uid); return (k, p) => tr((u && u.lang) || 'uk', k, p); };
const locName = id => (get('SELECT name FROM locations WHERE id=?', id) || {}).name || '';

function register(app, h) {
  const { wrap, needAdmin, bad } = h;
  const open = (req, s) => { if (L.isClosed(s.location_id, s.date)) bad(req.t('err_month_closed', { month: L.monthOf(s.date) })); };

  app.post('/api/shifts/:id/split', wrap(req => {
    const t = req.t;
    const s = get('SELECT * FROM shifts WHERE id=?', Number(req.params.id)); if (!s) bad('not found');
    needAdmin(req, s.location_id); open(req, s);
    if (!['s1', 's2', 'rs'].includes(s.slot) || !s.user_id || s.cancelled) bad(t('err_split_slot'));
    if (get('SELECT 1 FROM shifts WHERE location_id=? AND date=? AND slot=?', s.location_id, s.date, s.slot + 'x')) bad(t('err_split_exists'));
    const time = L.parseHM(req.body.time);
    if (time == null || isNaN(time) || time <= s.start || time >= s.end) bad(t('err_split_time', { from: L.hm(s.start), to: L.hm(s.end) }));
    const uid = Number(req.body.user_id);
    if (!uid || uid === s.user_id) bad(t('err_split_user'));
    if (!get('SELECT 1 FROM user_locations ul JOIN users u ON u.id=ul.user_id WHERE ul.user_id=? AND ul.location_id=? AND u.active=1', uid, s.location_id)) bad(t('err_not_member', { name: L.userName(uid) || '?' }));
    const part = { location_id: s.location_id, date: s.date, slot: s.slot + 'x', user_id: uid, start: time, end: s.end, cancelled: 0 };
    const errors = L.validate([{ ...s, end: time }, part], {}, t);
    if (errors.length) bad(t('err_rules'), { errors });
    const comment = String(req.body.comment || '').trim().slice(0, 300);
    tx(() => {
      run('UPDATE shifts SET end=? WHERE id=?', time, s.id);
      run('INSERT INTO shifts(location_id,date,slot,user_id,start,end,plan_user_id,plan_start,plan_end) VALUES(?,?,?,?,?,?,?,?,?)', part.location_id, part.date, part.slot, uid, time, s.end, uid, time, s.end);
      L.audit(req.user, s.location_id, 'shift_split', { date: s.date, slot: t('slot_' + s.slot), first: `${L.userName(s.user_id)} ${L.hm(s.start)}–${L.hm(time)}`, second: `${L.userName(uid)} ${L.hm(time)}–${L.hm(s.end)}`, comment });
    });
    for (const [u, key] of [[s.user_id, 'n_split_first'], [uid, 'n_split_second']]) {
      const tt = tFor(u);
      notify(u, tt(key, { loc: locName(s.location_id), date: s.date, slot: tt('slot_' + s.slot), a: L.userName(s.user_id), b: L.userName(uid), from: L.hm(s.start), time: L.hm(time), to: L.hm(s.end), comment: comment ? ` — ${comment}` : '' }), 'shift');
    }
    return { ok: true };
  }));

  // скасувати розділення: друга частина повертається першому працівнику
  app.delete('/api/shifts/:id/split', wrap(req => {
    const x = get('SELECT * FROM shifts WHERE id=?', Number(req.params.id)); if (!x || !/x$/.test(x.slot)) bad('not found');
    needAdmin(req, x.location_id); open(req, x);
    const s = get('SELECT * FROM shifts WHERE location_id=? AND date=? AND slot=?', x.location_id, x.date, x.slot.slice(0, -1));
    tx(() => {
      if (s) run('UPDATE shifts SET end=? WHERE id=?', x.end, s.id);
      run('DELETE FROM shifts WHERE id=?', x.id);
      L.audit(req.user, x.location_id, 'shift_unsplit', { date: x.date, slot: req.t('slot_' + x.slot.slice(0, -1)), removed: `${L.userName(x.user_id)} ${L.hm(x.start)}–${L.hm(x.end)}`, back_to: s ? L.userName(s.user_id) : '' });
    });
    for (const u of [x.user_id, s && s.user_id].filter(Boolean)) { const tt = tFor(u); notify(u, tt('n_unsplit', { loc: locName(x.location_id), date: x.date, slot: tt('slot_' + x.slot.slice(0, -1)) }), 'shift'); }
    return { ok: true };
  }));
}
module.exports = { register };
