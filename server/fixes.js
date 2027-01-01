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

function run_(h) {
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
