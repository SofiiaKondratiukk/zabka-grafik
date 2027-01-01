'use strict';
const { db, all, get, run } = require('./db');

// ---------- time helpers ----------
const TZ = 'Europe/Warsaw';
function warsawNow() {
  const s = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  const [d, t] = s.split(' ');
  const [h, m] = t.split(':').map(Number);
  return { date: d, min: h * 60 + m };
}
const pd = d => new Date(d + 'T00:00:00Z');
const fd = dt => dt.toISOString().slice(0, 10);
const addDays = (d, n) => { const x = pd(d); x.setUTCDate(x.getUTCDate() + n); return fd(x); };
const dow = d => (pd(d).getUTCDay() + 6) % 7; // 0=Mon..6=Sun
const weekStart = d => addDays(d, -dow(d));
const monthOf = d => d.slice(0, 7);
const monthRange = m => { const [y, mo] = m.split('-').map(Number); const last = new Date(Date.UTC(y, mo, 0)).getUTCDate(); return [m + '-01', m + '-' + String(last).padStart(2, '0')]; };
const prevMonth = m => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 2, 1)); return fd(d).slice(0, 7); };
const hm = min => min == null ? '' : String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
const parseHM = s => { if (s == null || s === '') return null; if (typeof s === 'number') return s; const m = /^(\d{1,2}):(\d{2})$/.exec(String(s).trim()); if (!m) return NaN; return +m[1] * 60 + +m[2]; };
function dates(from, to) { const r = []; for (let d = from; d <= to; d = addDays(d, 1)) r.push(d); return r; }
const DELIVERY_DOW = [0, 2, 3, 4]; // лише для демо-даних; день доставки визначає адміністратор у графіку
const TIMED = ['s1', 's2', 'rs', 's1x', 's2x', 'rsx']; // *x — друга частина розділеної зміни (заміна)

function defaults(date, slot) {
  const sun = dow(date) === 6;
  if (slot === 's1') return { start: sun ? 480 : 360, end: 870 };
  if (slot === 's2') return { start: 870, end: 1380 };
  if (slot === 'rs') return { start: 1080, end: 1380 };
  return { start: null, end: null };
}

const palletPay = p => (p && p > 0) ? 120 + (p - 1) * 80 : 0;
/** Людина в цей день у цій локації на навчанні (у графіку або через «Додатковий час / навчання») — тоді палети за доставку рахуються на 50%. */
function trainingOnDay(locId, date, userId) {
  if (!userId) return false;
  try { if (get('SELECT 1 FROM sched_training WHERE location_id=? AND date=? AND user_id=?', locId, date, userId)) return true; } catch (e) { /* таблиці ще нема */ }
  return !!get("SELECT 1 FROM adjustments WHERE deleted=0 AND kind='training' AND location_id=? AND date=? AND user_id=?", locId, date, userId);
}
const TRAINING_PALLET_SHARE = 0.5;

// ---------- users / access ----------
const userName = id => id ? ((get('SELECT name FROM users WHERE id=?', id) || {}).name || '?') : '';
/** Адміністратор (будь-який) — повний доступ до всього. 'owner' — стара назва ролі, діє так само. */
const isAdminUser = user => !!user && (user.role === 'admin' || user.role === 'owner');
function locationsFor(user) {
  if (isAdminUser(user)) return all('SELECT * FROM locations WHERE active=1 ORDER BY sort,id');
  return all(`SELECT DISTINCT l.* FROM locations l LEFT JOIN user_locations ul ON ul.location_id=l.id AND ul.user_id=?
    WHERE l.active=1 AND (ul.user_id IS NOT NULL OR l.admin_id=? OR l.deputy_id=?) ORDER BY l.sort,l.id`, user.id, user.id, user.id);
}
function isAdmin(user, locId) {
  if (!user) return false;
  return isAdminUser(user);
}
function adminLocIds(user) {
  if (isAdminUser(user)) return all('SELECT id FROM locations').map(r => r.id);
  return [];
}
const canRates = user => isAdminUser(user);
/** День доставки — коли в опублікованому графіку хтось вписаний у колонку «Доставки». */
function isDeliveryDay(locId, date) {
  const s = get("SELECT user_id FROM shifts WHERE location_id=? AND date=? AND slot='dl' AND user_id IS NOT NULL AND cancelled=0", locId, date);
  return !!s && isPublished(locId, date);
}
function isClosed(locId, date) { return !!get('SELECT 1 FROM months WHERE location_id=? AND month=?', locId, monthOf(date)); }
function isPublished(locId, date) { return (get('SELECT status FROM weeks WHERE location_id=? AND week=?', locId, weekStart(date)) || {}).status === 'published'; }

// ---------- hard rules ----------
/**
 * Validate a set of proposed shifts for given dates.
 * proposed: array of shift objects {id?, location_id, date, slot, user_id, start, end, cancelled}
 * replacing all existing shifts with same (location_id,date,slot) or same id.
 * opts.strictHandover: require s1.end == s2.start (schedule editing).
 */
function validate(proposed, opts = {}, t = (k, p) => k) {
  const errors = [];
  const byDate = {};
  for (const p of proposed) (byDate[p.date] = byDate[p.date] || []).push(p);
  for (const date of Object.keys(byDate)) {
    const existing = all('SELECT * FROM shifts WHERE date=?', date);
    const map = new Map();
    for (const s of existing) map.set(s.location_id + ':' + s.slot, s);
    for (const p of byDate[date]) {
      if (p.id) for (const [k, s] of map) if (s.id === p.id) map.delete(k);
      map.set(p.location_id + ':' + p.slot, p);
    }
    const list = [...map.values()].filter(s => s.user_id && !s.cancelled);
    const touchedLocs = new Set(byDate[date].map(p => p.location_id));
    const touchedUsers = new Set(byDate[date].map(p => p.user_id).filter(Boolean));
    // basic time checks
    for (const s of list) {
      if (!TIMED.includes(s.slot)) continue;
      if (s.start == null || s.end == null || isNaN(s.start) || isNaN(s.end) || s.start < 0 || s.end > 1440 || s.start >= s.end)
        errors.push(t('err_time', { date, slot: t('slot_' + s.slot), name: userName(s.user_id) }));
    }
    // per location: shifts (incl. split parts *x) never overlap — always one person; strict handover when editing schedule
    for (const loc of touchedLocs) {
      const act = sl => { const s = map.get(loc + ':' + sl); return s && s.user_id && !s.cancelled ? s : null; };
      for (const group of [['s1', 's1x', 's2', 's2x'], ['rs', 'rsx']]) {
        const g = group.map(act).filter(Boolean).sort((a, b) => a.start - b.start);
        for (let i = 1; i < g.length; i++) if (g[i - 1].end > g[i].start)
          errors.push(t('err_overlap_slots', { date, a: userName(g[i - 1].user_id), b: userName(g[i].user_id), t1: hm(g[i - 1].end), t2: hm(g[i].start) }));
      }
      const first = act('s1x') || act('s1'), s2 = act('s2');
      if (opts.strictHandover && first && s2 && first.end < s2.start) errors.push(t('err_handover', { date, t1: hm(first.end), t2: hm(s2.start) }));
    }
    // per user: no overlapping intervals (any location)
    const byUser = {};
    for (const s of list) if (TIMED.includes(s.slot)) (byUser[s.user_id] = byUser[s.user_id] || []).push(s);
    for (const uid of Object.keys(byUser)) {
      if (!touchedUsers.has(+uid)) continue;
      const arr = byUser[uid].sort((a, b) => a.start - b.start);
      for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
        const a = arr[i], b = arr[j];
        if (a.start < b.end && b.start < a.end) {
          const la = (get('SELECT name FROM locations WHERE id=?', a.location_id) || {}).name;
          const lb = (get('SELECT name FROM locations WHERE id=?', b.location_id) || {}).name;
          errors.push(t('err_user_overlap', { date, name: userName(+uid), a: `${t('slot_' + a.slot)} ${la} ${hm(a.start)}–${hm(a.end)}`, b: `${t('slot_' + b.slot)} ${lb} ${hm(b.start)}–${hm(b.end)}` }));
        }
      }
    }
  }
  return [...new Set(errors)];
}

// ---------- computing worked time ----------
function shiftCredited(s, now) {
  if (!s.user_id || s.cancelled || !TIMED.includes(s.slot)) return false;
  if (!isPublished(s.location_id, s.date)) return false;
  return s.date < now.date || (s.date === now.date && s.end <= now.min);
}

/** Records per (location,user,date). */
function computeRecords(locIds, from, to, userId) {
  const now = warsawNow();
  if (!locIds.length) return [];
  const ph = locIds.map(() => '?').join(',');
  const uf = userId ? ' AND user_id=' + Number(userId) : '';
  const recs = new Map();
  const rec = (loc, uid, date) => {
    const k = loc + ':' + uid + ':' + date;
    if (!recs.has(k)) recs.set(k, { location_id: loc, user_id: uid, date, shifts: [], sched: 0, extra: 0, training: 0, pallets: 0, deliveries: 0, adj: [], planned: [] });
    return recs.get(k);
  };
  for (const s of all(`SELECT * FROM shifts WHERE location_id IN (${ph}) AND date BETWEEN ? AND ?${uf} ORDER BY date, start`, ...locIds, from, to)) {
    if (!TIMED.includes(s.slot) || !s.user_id) continue;
    const r = rec(s.location_id, s.user_id, s.date);
    if (shiftCredited(s, now)) { r.shifts.push(s); r.sched += s.end - s.start; }
    else if (!s.cancelled && isPublished(s.location_id, s.date)) r.planned.push(s);
  }
  for (const a of all(`SELECT * FROM adjustments WHERE deleted=0 AND location_id IN (${ph}) AND date BETWEEN ? AND ?${uf}`, ...locIds, from, to)) {
    const r = rec(a.location_id, a.user_id, a.date);
    if (a.kind === 'training') r.training += a.minutes; else r.extra += a.minutes;
    r.adj.push(a);
  }
  for (const d of all(`SELECT * FROM deliveries WHERE pallets IS NOT NULL AND location_id IN (${ph}) AND date BETWEEN ? AND ?${uf}`, ...locIds, from, to)) {
    if (!d.user_id) continue;
    const r = rec(d.location_id, d.user_id, d.date);
    r.pallets += d.pallets; r.deliveries += 1; r.delivery = d;
  }
  require('./training').credit(rec, locIds, from, to, userId, now); // навчання, задане в графіку
  const list = [...recs.values()];
  require('./raterule').mark(list, locIds); // особлива ставка 1-ї зміни (напр. Dietla пн/ср/пт: 35 zł)
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

/* Історія ставок: user_rate_hist(user_id, until, rate, training_rate) — ставка, що діяла ДО дати until включно.
   Нема запису на дату — діє поточна ставка працівника. */
db.exec('CREATE TABLE IF NOT EXISTS user_rate_hist (user_id INTEGER NOT NULL, until TEXT NOT NULL, rate REAL NOT NULL, training_rate REAL, PRIMARY KEY (user_id, until))');
function rateOn(user, date) {
  const h = get('SELECT rate, training_rate FROM user_rate_hist WHERE user_id=? AND until>=? ORDER BY until LIMIT 1', user.id, date);
  return h ? { rate: h.rate, training_rate: h.training_rate != null ? h.training_rate : user.training_rate } : { rate: user.rate, training_rate: user.training_rate };
}
function money(rec, user) {
  user = { ...user, ...rateOn(user, rec.date) }; // ставка, що діяла того дня
  const sp = rec.special; // особлива ставка за години цієї зміни (напр. Dietla 1-ша зміна пн/ср/пт)
  const hoursSum = (rec.sched + rec.extra) / 60 * user.rate + rec.training / 60 * user.training_rate + (sp ? sp.min / 60 * Math.max(0, sp.rate - user.rate) : 0)
    + (rec.dayRates || []).reduce((a, d) => a + d.min / 60 * Math.max(0, d.rate - user.rate), 0); // особлива ставка на день (з графіка)
  const palletSum = (rec.deliveries && !(sp && !sp.pallets) ? 40 * rec.deliveries + 80 * rec.pallets : 0) + (rec.trPal || 0); // == sum(120+(p-1)*80); + навчання на палетах (50%)
  return { hoursSum, palletSum, total: hoursSum + palletSum };
}

// ---------- warnings ----------
function warnings(locIds, from, to, t = k => k) {
  const now = warsawNow();
  const start = get("SELECT value FROM settings WHERE key='start_date'")?.value || '2000-01-01';
  if (from < start) from = start;
  const out = [];
  for (const locId of locIds) {
    const loc = get('SELECT * FROM locations WHERE id=?', locId);
    if (!loc || !loc.active) continue;
    for (const d of dates(from, to)) {
      // 1. delivery day (someone is in the «Доставки» column) without confirmed pallets
      if (isDeliveryDay(locId, d) && (d < now.date || (d === now.date && now.min >= 23 * 60))) {
        const del = get('SELECT * FROM deliveries WHERE location_id=? AND date=? AND pallets IS NOT NULL', locId, d);
        if (!del) out.push({ key: `dl:${locId}:${d}`, location_id: locId, date: d, kind: 'delivery', text: t('warn_delivery') });
      }
      // 2. empty slot in published week
      if (isPublished(locId, d) && d >= now.date) {
        const slots = loc.has_restock ? ['s1', 's2', 'rs'] : ['s1', 's2'];
        for (const sl of slots) {
          const s = get('SELECT * FROM shifts WHERE location_id=? AND date=? AND slot=?', locId, d, sl);
          if (!s || !s.user_id || s.cancelled) out.push({ key: `empty:${locId}:${d}:${sl}`, location_id: locId, date: d, slot: sl, kind: 'empty', text: t('warn_empty', { slot: t('slot_' + sl) }) });
        }
      }
    }
    // 3. pending requests > 24h
    for (const r of all("SELECT * FROM requests WHERE location_id=? AND status='pending' AND created_at <= datetime('now','-24 hours')", locId))
      out.push({ key: `req:${r.id}`, location_id: locId, date: r.date || r.created_at.slice(0, 10), kind: 'request', request_id: r.id, text: t('warn_request', { name: userName(r.user_id), type: t('rq_' + r.type) }) });
  }
  out.push(...require('./money').warnings(locIds, from, to, t)); // премії/штрафи/мінуси/аванси
  const acked = new Set(all('SELECT key FROM acks').map(r => r.key));
  return out.filter(w => !acked.has(w.key)).sort((a, b) => a.date.localeCompare(b.date));
}

function audit(user, locId, action, details) {
  run('INSERT INTO audit(user_id, location_id, action, details) VALUES(?,?,?,?)', user ? user.id : null, locId || null, action, typeof details === 'string' ? details : JSON.stringify(details));
}

module.exports = { rateOn, isAdminUser, warsawNow, addDays, dow, weekStart, monthOf, monthRange, prevMonth, hm, parseHM, dates, defaults, palletPay, trainingOnDay, TRAINING_PALLET_SHARE, DELIVERY_DOW, isDeliveryDay, TIMED,
  userName, locationsFor, isAdmin, adminLocIds, canRates, isClosed, isPublished, validate, computeRecords, money, warnings, audit, shiftCredited };
