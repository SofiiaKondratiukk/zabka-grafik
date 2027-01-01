'use strict';
/* Одноразові виправлення даних, які виконуються під час запуску (кожне — лише один раз). Нікого не вимикають. */
const { all, run, setting } = require('./db');
const L = require('./logic');
const { notify } = require('./notify');

function fixHook() {
  const crypto = require('crypto');
  const r = run("UPDATE tasks SET deleted=1 WHERE deleted=0 AND (text LIKE '📊 Тест: перевірити%' OR text LIKE '📊 Test: sprawdzić%')");
  const nadw = all("SELECT id FROM locations WHERE name LIKE 'Nadwi%' ORDER BY id LIMIT 1")[0];
  if (nadw) setting('hook_loc', String(nadw.id));
  setting('hook_key', crypto.randomBytes(18).toString('hex'));
  L.audit(null, null, 'hook_settings', { test_tasks_removed: Number(r.changes), loc: nadw ? nadw.id : '—', key: 'regenerated' });
  return `тестових завдань прибрано: ${r.changes}; локація: ${nadw ? nadw.id : '—'}; новий ключ`;
}

// Запит №122 (додатковий час 20.12.2026): записався на локацію, вибрану в застосунку, а зміна була на іншій — перенести туди
function fixReq122() {
  const a = all("SELECT * FROM adjustments WHERE request_id=122 AND kind IN ('extra','training')")[0];
  if (!a) return 'не знайдено';
  if (all('SELECT 1 FROM shifts WHERE user_id=? AND date=? AND location_id=? AND cancelled=0', a.user_id, a.date, a.location_id).length) return 'зміна на цій локації є — без змін';
  const other = all('SELECT DISTINCT location_id FROM shifts WHERE user_id=? AND date=? AND cancelled=0 AND location_id<>?', a.user_id, a.date, a.location_id);
  if (other.length !== 1) return 'інша локація не однозначна — без змін';
  const to = other[0].location_id;
  if (L.isClosed(a.location_id, a.date) || L.isClosed(to, a.date)) return 'місяць закрито — без змін';
  run('UPDATE adjustments SET location_id=? WHERE id=?', to, a.id);
  run('UPDATE requests SET location_id=? WHERE id=122', to);
  L.audit(null, to, 'adj_moved', { request: 122, user: L.userName(a.user_id), date: a.date, minutes: a.minutes, from: a.location_id, to });
  return `перенесено на локацію ${to}`;
}

// Грудень 2026: доставки, де людину в графіку замінили вже після внесення палет — палети за людиною з графіка (лише відкриті місяці)
function fixDlSync() {
  const rows = all(`SELECT d.id, d.location_id, d.date, d.user_id, d.pallets, s.user_id AS sched FROM deliveries d
    JOIN shifts s ON s.location_id=d.location_id AND s.date=d.date AND s.slot='dl'
    WHERE d.pallets IS NOT NULL AND s.user_id IS NOT NULL AND d.user_id IS NOT s.user_id AND d.date >= '2026-12-01'`);
  let n = 0;
  for (const r of rows) {
    if (L.isClosed(r.location_id, r.date)) continue;
    run('UPDATE deliveries SET user_id=? WHERE id=?', r.sched, r.id);
    L.audit(null, r.location_id, 'delivery_reassign', { date: r.date, pallets: r.pallets, from: L.userName(r.user_id), to: L.userName(r.sched) });
    n++;
  }
  return `доставок виправлено: ${n}`;
}

// Мінімальна погодинна ставка з 01.01.2027: 31,40 → 32,30 zł брутто. До 31.12.2026 лишається 31,40.
function fixMinRate2027() {
  let n = 0;
  for (const u of all('SELECT * FROM users WHERE abs(rate - 31.4) < 0.001')) {
    run('INSERT OR REPLACE INTO user_rate_hist(user_id, until, rate, training_rate) VALUES(?,?,?,?)', u.id, '2026-12-31', u.rate, u.training_rate);
    run('UPDATE users SET rate=32.3 WHERE id=?', u.id);
    n++;
  }
  if (Math.abs(Number(setting('base_rate') || 31.4) - 31.4) < 0.001) setting('base_rate', 32.3);
  L.audit(null, null, 'rate_change_2027', { from: 31.4, to: 32.3, since: '2027-01-01', workers: n });
  return `ставку змінено: ${n}`;
}

// З 01.01.2027 особлива ставка 35 → 36 zł/год (Dietla: 1-ша зміна з доставою). Грудень і раніше — 35.
function fixRule36() {
  const R = require('./raterule'); let n = 0;
  R.changeFrom('2027-01-01', r => (Math.abs(r.rate - 35) < 0.001 ? (n++, { ...r, rate: 36 }) : r));
  L.audit(null, null, 'rate_rule', { rate: 36, since: '2027-01-01', rules: n });
  return `правил змінено: ${n}`;
}

function run_(h) {
  if (!setting('fix_rule36_2027_v1')) {
    require('./raterule').mark([], []); // сід правила, якщо ще нема
    setting('fix_rule36_2027_v1', 1);
    try { console.log('fix rule 36: ' + fixRule36()); } catch (e) { console.error('fix rule 36 failed', e.message); }
  }
  if (!setting('fix_minrate_2027_v1')) {
    setting('fix_minrate_2027_v1', 1);
    try { require('./logic'); console.log('fix min rate 2027: ' + fixMinRate2027()); } catch (e) { console.error('fix min rate 2027 failed', e.message); }
  }
  if (!setting('fix_dlsync_v1')) {
    setting('fix_dlsync_v1', 1);
    try { console.log('fix dlsync: ' + fixDlSync()); } catch (e) { console.error('fix dlsync failed', e.message); }
  }
  if (!setting('fix_req122_v1')) {
    setting('fix_req122_v1', 1);
    try { console.log('fix req122: ' + fixReq122()); } catch (e) { console.error('fix req122 failed', e.message); }
  }
  if (!setting('fix_hook_v1')) {
    setting('fix_hook_v1', 1);
    try { console.log('fix hook: ' + fixHook()); } catch (e) { console.error('fix hook failed', e.message); }
  }
  // разове виправлення облікового запису (листопад 2026) уже виконано — більше нічого не робить
  if (!setting('fix_andrii2_v2')) setting('fix_andrii2_v2', 1);
}
module.exports = { run: run_ };
