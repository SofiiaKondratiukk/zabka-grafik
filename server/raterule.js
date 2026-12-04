'use strict';
/* Особлива ставка за доставку під час зміни.
   Напр. Dietla 68: у пн, ср, пт працівник, який на своїй зміні ще й приймає доставу, отримує 35 zł/год за години цього дня
   (якщо його звичайна ставка нижча). Палети в такі дні окремо не оплачуються (налаштовується). */
const { all, get, setting } = require('./db');

function rules() { try { return JSON.parse(setting('rate_rules') || '[]'); } catch (e) { return []; } }
function seed() {
  if (setting('rate_rules_seed_v1')) return;
  const loc = get("SELECT id FROM locations WHERE name LIKE 'Dietla%' ORDER BY id LIMIT 1");
  if (!loc) return;
  if (!rules().length) setting('rate_rules', JSON.stringify([{ location_id: loc.id, dows: [0, 2, 4], rate: 35, pallets: false }]));
  setting('rate_rules_seed_v1', 1);
}

/** Хто приймав доставу в локації цього дня: підтверджена доставка, інакше — людина в графіку на «Доставки». */
function deliveryWho(locId, from, to) {
  const who = {};
  for (const s of all("SELECT date, user_id FROM shifts WHERE location_id=? AND slot='dl' AND cancelled=0 AND user_id IS NOT NULL AND date BETWEEN ? AND ?", locId, from, to)) who[s.date] = s.user_id;
  for (const d of all('SELECT date, user_id FROM deliveries WHERE location_id=? AND user_id IS NOT NULL AND date BETWEEN ? AND ?', locId, from, to)) who[d.date] = d.user_id;
  return who;
}

/** Позначає записи (людина + день + локація), де діє особлива ставка: rec.special = {rate, pallets}. */
function mark(recs, locIds, from, to) {
  seed();
  const L = require('./logic');
  for (const r of rules()) {
    if (!locIds.includes(r.location_id) || !(r.rate > 0)) continue;
    const who = deliveryWho(r.location_id, from, to);
    for (const rec of recs) {
      if (rec.location_id !== r.location_id || !rec.sched || !(r.dows || []).includes(L.dow(rec.date))) continue;
      if (who[rec.date] === rec.user_id) rec.special = { rate: Number(r.rate), pallets: !!r.pallets };
    }
  }
}

/** Для звіту «Доставки»: чи оплачуються палети цієї доставки окремо. */
function palletsPaid(locId, date, userId) {
  const L = require('./logic');
  const r = rules().find(x => x.location_id === locId && (x.dows || []).includes(L.dow(date)));
  if (!r || r.pallets) return true;
  return !get("SELECT 1 FROM shifts WHERE location_id=? AND date=? AND user_id=? AND cancelled=0 AND slot IN ('s1','s2','rs','s1x','s2x','rsx')", locId, date, userId);
}

function register(app, { wrap, bad, forbid }) {
  app.get('/api/rate-rules', wrap(req => { if (!require('./logic').isAdminUser(req.user)) forbid(); seed(); return rules(); }));
  app.put('/api/rate-rules', wrap(req => {
    const L = require('./logic');
    if (!L.isAdminUser(req.user)) forbid();
    const list = (req.body.rules || []).map(r => ({ location_id: Number(r.location_id), dows: [...new Set((r.dows || []).map(Number).filter(d => d >= 0 && d <= 6))].sort(), rate: Math.round(Number(String(r.rate).replace(',', '.')) * 100) / 100, pallets: !!r.pallets }))
      .filter(r => get('SELECT 1 FROM locations WHERE id=?', r.location_id) && r.dows.length && r.rate > 0);
    setting('rate_rules', JSON.stringify(list)); setting('rate_rules_seed_v1', 1);
    for (const r of list) L.audit(req.user, r.location_id, 'rate_rule', { rate: r.rate, dows: r.dows.join(','), pallets: r.pallets });
    if (!list.length) L.audit(req.user, null, 'rate_rule', { removed: true });
    return { ok: true };
  }));
}
module.exports = { rules, mark, palletsPaid, register };
