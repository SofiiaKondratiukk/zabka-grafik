'use strict';
/* Особлива ставка на конкретний день і зміну (напр. 31.12 вечір, 1.01 ранок — 35 zł/год).
   Задає адміністратор у графіку. Години цієї зміни оплачуються за цією ставкою (доплата до неї — як «особлива ставка»). */
const { db, all, get, run } = require('./db');
const L = require('./logic');

db.exec(`CREATE TABLE IF NOT EXISTS day_rates (
  location_id INTEGER NOT NULL, date TEXT NOT NULL, slot TEXT NOT NULL, rate REAL NOT NULL,
  created_by INTEGER, created_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (location_id, date, slot))`);

const SLOTS = ['s1', 's2', 'rs'];

/** { 'YYYY-MM-DD': { s1: 35, ... } } для тижня локації */
function forWeek(locId, week) {
  const out = {};
  for (const r of all('SELECT date, slot, rate FROM day_rates WHERE location_id=? AND date BETWEEN ? AND ?', locId, week, L.addDays(week, 6))) (out[r.date] = out[r.date] || {})[r.slot] = r.rate;
  return out;
}
function range(locIds, from, to) {
  if (!locIds.length) return [];
  return all(`SELECT location_id, date, slot, rate FROM day_rates WHERE location_id IN (${locIds.map(() => '?').join(',')}) AND date BETWEEN ? AND ?`, ...locIds, from, to);
}

function register(app, { wrap, bad, forbid }) {
  app.put('/api/day-rates', wrap(req => {
    const b = req.body || {}; const locId = Number(b.location_id); const date = String(b.date || ''); const slot = String(b.slot || '');
    if (!L.isAdmin(req.user, locId)) forbid();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !SLOTS.includes(slot)) bad(req.t('err_required'));
    if (L.isClosed(locId, date)) bad(req.t('err_month_closed', { month: L.monthOf(date) }));
    const old = get('SELECT rate FROM day_rates WHERE location_id=? AND date=? AND slot=?', locId, date, slot);
    const raw = b.rate == null ? '' : String(b.rate).replace(',', '.').trim();
    if (raw === '') {
      run('DELETE FROM day_rates WHERE location_id=? AND date=? AND slot=?', locId, date, slot);
      L.audit(req.user, locId, 'day_rate', { date, slot, from: old ? old.rate : null, to: null });
      return { ok: true, rate: null };
    }
    const rate = Math.round(Number(raw) * 100) / 100;
    if (!(rate > 0 && rate < 1000)) bad(req.t('err_day_rate'));
    run(`INSERT INTO day_rates(location_id,date,slot,rate,created_by) VALUES(?,?,?,?,?)
      ON CONFLICT(location_id,date,slot) DO UPDATE SET rate=excluded.rate, created_by=excluded.created_by, created_at=datetime('now')`, locId, date, slot, rate, req.user.id);
    L.audit(req.user, locId, 'day_rate', { date, slot, from: old ? old.rate : null, to: rate });
    return { ok: true, rate };
  }));
}
module.exports = { forWeek, range, register };
