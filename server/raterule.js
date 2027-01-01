'use strict';
/* Особлива ставка за зміну в певні дні.
   Напр. Dietla 68: у пн, ср, пт 1-ша зміна оплачується 35 zł/год (бо людина на зміні ще й приймає доставу).
   Якщо ж у колонку «Доставки» на цей день вписано ІНШУ людину — 1-ша зміна отримує звичайну ставку (напр. 31,40),
   а людина на доставці — палети як завжди. Палети людини з особливою ставкою окремо не оплачуються (налаштовується). */
const { all, get, setting } = require('./db');

function norm(r) { return { ...r, slot: ['s1', 's2', 'rs'].includes(r.slot) ? r.slot : 's1' }; }
function rules() { try { return JSON.parse(setting('rate_rules') || '[]').map(norm); } catch (e) { return []; } }
/* Історія правил: rate_rules_hist = [{until:'YYYY-MM-DD', rules:[...]}] — набір правил, що діяв ДО дати until включно. */
function hist() { try { return JSON.parse(setting('rate_rules_hist') || '[]'); } catch (e) { return []; } }
function rulesOn(date) {
  const h = hist().filter(x => x.until >= date).sort((a, b) => a.until.localeCompare(b.until))[0];
  return h ? h.rules.map(norm) : rules();
}
/** Змінити ставку правил з дати: попередній набір лишається для днів до неї. */
function changeFrom(from, fn) {
  const L = require('./logic'); const until = L.addDays(from, -1);
  const h = hist(); if (!h.some(x => x.until >= until)) { h.push({ until, rules: rules() }); setting('rate_rules_hist', JSON.stringify(h)); }
  setting('rate_rules', JSON.stringify(rules().map(fn)));
}
function seed() {
  if (setting('rate_rules_seed_v1')) return;
  const loc = get("SELECT id FROM locations WHERE name LIKE 'Dietla%' ORDER BY id LIMIT 1");
  if (!loc) return;
  if (!rules().length) setting('rate_rules', JSON.stringify([{ location_id: loc.id, dows: [0, 2, 4], slot: 's1', rate: 35, pallets: false }]));
  setting('rate_rules_seed_v1', 1);
}

/** Хто на цій зміні (разом із другою частиною) і хто в колонці «Доставки». Особлива ставка діє, якщо доставки немає
    в графіку або там стоїть хтось із цієї ж зміни. */
function dayInfo(locId, date, slot) {
  const on = all('SELECT DISTINCT user_id FROM shifts WHERE location_id=? AND date=? AND cancelled=0 AND user_id IS NOT NULL AND slot IN (?,?)', locId, date, slot, slot + 'x').map(r => r.user_id);
  const dl = get("SELECT user_id FROM shifts WHERE location_id=? AND date=? AND slot='dl' AND cancelled=0 AND user_id IS NOT NULL", locId, date);
  const dlUser = dl ? dl.user_id : null;
  return { on, dlUser, active: !dlUser || on.includes(dlUser) };
}

/** Позначає записи (людина + день + локація): rec.special = {rate, min, pallets}; min — хвилини цієї зміни. */
function mark(recs, locIds) {
  seed();
  const L = require('./logic');
  const cache = {};
  const byDate = {};
  for (const rec of recs) {
    for (const r of (byDate[rec.date] = byDate[rec.date] || rulesOn(rec.date))) {
      if (!locIds.includes(r.location_id) || !(r.rate > 0)) continue;
      if (rec.location_id !== r.location_id || !(r.dows || []).includes(L.dow(rec.date))) continue;
      const min = rec.shifts.filter(s => s.slot === r.slot || s.slot === r.slot + 'x').reduce((a, s) => a + s.end - s.start, 0);
      if (!min) continue;
      const k = r.location_id + ':' + rec.date + ':' + r.slot;
      const info = cache[k] || (cache[k] = dayInfo(r.location_id, rec.date, r.slot));
      if (info.active) rec.special = { rate: Number(r.rate), min, pallets: !!r.pallets, slot: r.slot };
    }
  }
  // особлива ставка на конкретний день і зміну (задається в графіку) — має перевагу над правилом для тієї ж зміни
  if (!recs.length) return;
  const ds = recs.map(r => r.date).sort();
  for (const d of require('./dayrate').range(locIds, ds[0], ds[ds.length - 1])) {
    for (const rec of recs) {
      if (rec.location_id !== d.location_id || rec.date !== d.date) continue;
      const min = rec.shifts.filter(s => s.slot === d.slot || s.slot === d.slot + 'x').reduce((a, s) => a + s.end - s.start, 0);
      if (!min) continue;
      (rec.dayRates = rec.dayRates || []).push({ slot: d.slot, rate: Number(d.rate), min });
      if (rec.special && rec.special.slot === d.slot) delete rec.special;
    }
  }
}

/** Для звіту «Доставки»: чи оплачуються палети цієї доставки окремо. */
function palletsPaid(locId, date, userId) {
  const L = require('./logic');
  for (const r of rulesOn(date)) {
    if (r.location_id !== locId || r.pallets || !(r.dows || []).includes(L.dow(date))) continue;
    const info = dayInfo(locId, date, r.slot);
    if (info.active && info.on.includes(userId)) return false;
  }
  return true;
}

function register(app, { wrap, bad, forbid }) {
  app.get('/api/rate-rules', wrap(req => { if (!require('./logic').isAdminUser(req.user)) forbid(); seed(); return rules(); }));
  app.put('/api/rate-rules', wrap(req => {
    const L = require('./logic');
    if (!L.isAdminUser(req.user)) forbid();
    const list = (req.body.rules || []).map(r => norm({ location_id: Number(r.location_id), dows: [...new Set((r.dows || []).map(Number).filter(d => d >= 0 && d <= 6))].sort(), slot: r.slot, rate: Math.round(Number(String(r.rate).replace(',', '.')) * 100) / 100, pallets: !!r.pallets }))
      .filter(r => get('SELECT 1 FROM locations WHERE id=?', r.location_id) && r.dows.length && r.rate > 0);
    setting('rate_rules', JSON.stringify(list)); setting('rate_rules_seed_v1', 1);
    for (const r of list) L.audit(req.user, r.location_id, 'rate_rule', { rate: r.rate, dows: r.dows.join(','), slot: r.slot, pallets: r.pallets });
    if (!list.length) L.audit(req.user, null, 'rate_rule', { removed: true });
    return { ok: true };
  }));
}
module.exports = { rules, rulesOn, changeFrom, mark, palletsPaid, register };
