'use strict';
/* Бюджет локації за місяць: надходження, видатки, зарплата працівників цієї локації з програми, дохід адміністратора (решта).
   Кожна локація має свій бюджет; бачить і веде його адміністратор (або заступник) цієї локації. Кожен місяць — окремі дані. */
const { db, all, get, run, tx, setting } = require('./db');
const L = require('./logic');

db.exec(`
CREATE TABLE IF NOT EXISTS budget_entries (
  id INTEGER PRIMARY KEY, month TEXT NOT NULL, kind TEXT NOT NULL, category TEXT NOT NULL, amount REAL NOT NULL,
  date TEXT, comment TEXT, recurring_id INTEGER, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')),
  updated_by INTEGER, updated_at TEXT, deleted INTEGER NOT NULL DEFAULT 0, deleted_by INTEGER, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS budget_recurring (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, category TEXT NOT NULL, amount REAL NOT NULL, active INTEGER NOT NULL DEFAULT 1, sort INTEGER DEFAULT 0);
`);
const cols = t => all(`PRAGMA table_info(${t})`).map(c => c.name);
// міграція: бюджет окремо для кожної локації
if (!cols('budget_entries').includes('location_id')) db.exec('ALTER TABLE budget_entries ADD COLUMN location_id INTEGER');
if (!cols('budget_recurring').includes('location_id')) db.exec('ALTER TABLE budget_recurring ADD COLUMN location_id INTEGER');
db.exec('CREATE INDEX IF NOT EXISTS ix_budget_loc ON budget_entries(location_id, month)');
const bmCols = all("SELECT name FROM sqlite_master WHERE type='table' AND name='budget_months'").length ? cols('budget_months') : [];
if (bmCols.length && !bmCols.includes('location_id')) db.exec('ALTER TABLE budget_months RENAME TO budget_months_old');
db.exec(`CREATE TABLE IF NOT EXISTS budget_months (
  location_id INTEGER NOT NULL, month TEXT NOT NULL, filled INTEGER NOT NULL DEFAULT 0, closed_by INTEGER, closed_at TEXT, snapshot TEXT, PRIMARY KEY(location_id, month))`);
for (const c of ['saved_by INTEGER', 'saved_at TEXT', 'saved_summary TEXT']) if (!cols('budget_months').includes(c.split(' ')[0])) db.exec('ALTER TABLE budget_months ADD COLUMN ' + c);
if (!setting('budget_loc_v1')) {
  const locs = all('SELECT id, admin_id FROM locations ORDER BY sort, id');
  const def = locs.length ? locs[0].id : null;
  tx(() => {
    // записи без локації → локація, де автор запису є адміністратором
    for (const e of all('SELECT id, created_by FROM budget_entries WHERE location_id IS NULL')) {
      const l = locs.find(x => x.admin_id && x.admin_id === e.created_by);
      run('UPDATE budget_entries SET location_id=? WHERE id=?', l ? l.id : def, e.id);
    }
    // сталі позиції → копія для кожної локації
    const rec = all('SELECT * FROM budget_recurring WHERE location_id IS NULL');
    if (!rec.length && !all('SELECT 1 FROM budget_recurring').length) rec.push(...[['expense', 'Бухгалтер', 1107], ['expense', 'ZUS', 3250], ['expense', 'Zaliczka na podatek dochodowy', 1000]].map(([kind, category, amount], sort) => ({ kind, category, amount, active: 1, sort })));
    if (!locs.length) return; // локацій ще немає — міграція пізніше
    for (const l of locs) for (const r of rec) run('INSERT INTO budget_recurring(kind,category,amount,active,sort,location_id) VALUES(?,?,?,?,?,?)', r.kind, r.category, r.amount, r.active, r.sort, l.id);
    run('DELETE FROM budget_recurring WHERE location_id IS NULL');
    // позначки місяців: позиції вже додано в ці записи; закриття — заново по локаціях
    if (all("SELECT name FROM sqlite_master WHERE type='table' AND name='budget_months_old'").length) {
      for (const m of all('SELECT * FROM budget_months_old')) for (const l of locs)
        if (all('SELECT 1 FROM budget_entries WHERE location_id=? AND month=? AND recurring_id IS NOT NULL', l.id, m.month).length) run('INSERT OR IGNORE INTO budget_months(location_id, month, filled) VALUES(?,?,1)', l.id, m.month);
      db.exec('DROP TABLE budget_months_old');
    }
  });
  if (all('SELECT 1 FROM locations').length) setting('budget_loc_v1', 1);
}

const r2 = x => Math.round((Number(x) || 0) * 100) / 100;
const KINDS = ['income', 'expense'];
const DEFAULT_CATS = { income: ['Wypłata pensji', 'Przychody dodatkowe'], expense: ['Бухгалтер', 'ZUS', 'Zaliczka na podatek dochodowy', 'VAT', 'Skarbonka', 'Wydatki na firmę', 'Хімія', 'Рольки до друкарки', 'Камери', 'Концесія'] };
const okMonth = m => /^\d{4}-\d{2}$/.test(String(m || ''));
const monthRow = (loc, m) => get('SELECT * FROM budget_months WHERE location_id=? AND month=?', loc, m);
const isClosed = (loc, m) => !!(monthRow(loc, m) || {}).closed_at;
const inclAdmins = loc => String(setting('budget_incl_admins_' + loc) || '0') === '1';
const locRow = id => get('SELECT * FROM locations WHERE id=? AND active=1', Number(id));

/** Локації, бюджет яких бачить користувач: де він адміністратор або заступник; локацію без призначеного адміністратора — усі адміністратори. */
function budgetLocs(user) {
  if (!L.isAdminUser(user)) return [];
  return all('SELECT id, name, admin_id, deputy_id FROM locations WHERE active=1 ORDER BY sort, id')
    .filter(l => l.admin_id === user.id || l.deputy_id === user.id || !l.admin_id).map(l => ({ id: l.id, name: l.name }));
}
const canLoc = (user, loc) => budgetLocs(user).some(l => l.id === Number(loc));

/** Зарплата працівників цієї локації лише за цей місяць (з 1-го до останнього дня): години + палети + премії − штрафи − мінуси. */
function wages(loc, month) {
  const R = require('./reports'); const M = require('./money');
  const [from, to] = L.monthRange(month);
  const rows = R.addMoney(R.aggregate(L.computeRecords([loc], from, to)), M.entries([loc], from, to), [loc]);
  const incl = inclAdmins(loc);
  const people = []; let total = 0, adminsSkipped = 0, advance = 0;
  for (const r of rows) {
    const u = get('SELECT role FROM users WHERE id=?', r.user_id) || {};
    const accrued = r2(r.accrued);
    if (!accrued) continue;
    if (L.isAdminUser(u) && !incl) { adminsSkipped = r2(adminsSkipped + accrued); people.push({ name: r.name, accrued, hours: r2(r.total / 60), skipped: true }); continue; }
    total = r2(total + accrued); advance = r2(advance + (r.advance || 0));
    people.push({ name: r.name, accrued, advance: r2(r.advance), to_pay: r2(r.to_pay), hours: r2(r.total / 60) });
  }
  return { total, advance, adminsSkipped, incl, people, from, to };
}

/** Сталі позиції додаються в місяць локації один раз (коли місяць уперше відкривають). */
const DEFAULT_REC = [['expense', 'Бухгалтер', 1107], ['expense', 'ZUS', 3250], ['expense', 'Zaliczka na podatek dochodowy', 1000]];
/** Локація ще не має сталих позицій (нова база / нова локація) — додати типові один раз. */
function ensureRec(loc) {
  if (setting('budget_rec_' + loc) || all('SELECT 1 FROM budget_recurring WHERE location_id=?', loc).length) { setting('budget_rec_' + loc, 1); return; }
  DEFAULT_REC.forEach(([k, c, a], i) => run('INSERT INTO budget_recurring(kind,category,amount,sort,location_id) VALUES(?,?,?,?,?)', k, c, a, i, loc));
  setting('budget_rec_' + loc, 1);
}
function fill(loc, month, uid) {
  ensureRec(loc);
  const mr = monthRow(loc, month);
  if (mr && (mr.filled || mr.closed_at)) return;
  tx(() => {
    run('INSERT INTO budget_months(location_id, month, filled) VALUES(?,?,1) ON CONFLICT(location_id, month) DO UPDATE SET filled=1', loc, month);
    for (const r of all('SELECT * FROM budget_recurring WHERE location_id=? AND active=1 ORDER BY sort,id', loc))
      run('INSERT INTO budget_entries(location_id,month,kind,category,amount,date,comment,recurring_id,created_by) VALUES(?,?,?,?,?,?,?,?,?)', loc, month, r.kind, r.category, r.amount, month + '-01', '', r.id, uid || null);
  });
}

function view(loc, month, uid, noFill) {
  if (!noFill) fill(loc, month, uid);
  const mr = monthRow(loc, month) || {};
  const snap = mr.closed_at && mr.snapshot ? JSON.parse(mr.snapshot) : null;
  const entries = all('SELECT * FROM budget_entries WHERE location_id=? AND month=? AND deleted=0 ORDER BY kind, date, id', loc, month);
  const w = snap ? snap.wages : wages(loc, month);
  const income = r2(entries.filter(e => e.kind === 'income').reduce((s, e) => s + e.amount, 0));
  const other = r2(entries.filter(e => e.kind === 'expense').reduce((s, e) => s + e.amount, 0));
  const expense = r2(other + w.total);
  const byCat = {};
  if (w.total) byCat.__wages = w.total;
  for (const e of entries.filter(x => x.kind === 'expense')) byCat[e.category] = r2((byCat[e.category] || 0) + e.amount);
  const known = kind => [...new Set([...DEFAULT_CATS[kind], ...all('SELECT DISTINCT category c FROM budget_entries WHERE location_id=? AND kind=? AND deleted=0', loc, kind).map(r => r.c)])];
  return { location_id: loc, location: (locRow(loc) || {}).name, month, closed: !!mr.closed_at, closed_at: mr.closed_at || null, closed_name: mr.closed_by ? L.userName(mr.closed_by) : null,
    month_closed: L.isClosed(loc, month + '-01'), saved_at: mr.saved_at || null, saved_name: mr.saved_by ? L.userName(mr.saved_by) : null, saved: mr.saved_summary ? JSON.parse(mr.saved_summary) : null, entries, wages: w, income, expense, other, rest: r2(income - expense), byCat,
    cats: { income: known('income'), expense: known('expense') }, recurring: all('SELECT * FROM budget_recurring WHERE location_id=? ORDER BY sort,id', loc) };
}
function summary(loc, month) {
  const v = view(loc, month, null, true);
  return { location_id: loc, month, income: v.income, expense: v.expense, rest: v.rest, wages: v.wages.total, closed: v.closed };
}
function close(loc, month, user) {
  if (isClosed(loc, month)) return;
  run(`INSERT INTO budget_months(location_id, month, filled, closed_by, closed_at, snapshot) VALUES(?,?,1,?,datetime('now'),?)
    ON CONFLICT(location_id, month) DO UPDATE SET closed_by=excluded.closed_by, closed_at=excluded.closed_at, snapshot=excluded.snapshot`, loc, month, user.id, JSON.stringify({ wages: wages(loc, month) }));
  L.audit(user, loc, 'budget_close', { month });
}

function register(app, { wrap, bad, forbid }) {
  const need = (req, loc) => { if (!locRow(loc) || !canLoc(req.user, loc)) forbid(); return Number(loc); };
  const open = (req, loc, m) => { if (isClosed(loc, m)) bad(req.t('bg_err_closed', { month: m })); };
  const body = (req, cur = {}) => {
    const b = req.body || {};
    const kind = b.kind ?? cur.kind; if (!KINDS.includes(kind)) bad('kind');
    const category = String(b.category ?? cur.category ?? '').trim().slice(0, 80); if (!category) bad(req.t('bg_err_category'));
    const amount = r2(String(b.amount ?? cur.amount).replace(',', '.')); if (!(amount > 0)) bad(req.t('bg_err_amount'));
    const month = String(b.month ?? cur.month); if (!okMonth(month)) bad('month');
    const date = b.date ?? cur.date ?? null; if (date && !String(date).startsWith(month)) bad(req.t('bg_err_date', { month }));
    return { kind, category, amount, month, date: date || month + '-01', comment: String(b.comment ?? cur.comment ?? '').slice(0, 300) };
  };

  app.get('/api/budget/locs', wrap(req => budgetLocs(req.user)));
  app.get('/api/budget', wrap(req => {
    const loc = need(req, req.query.loc); const m = String(req.query.month || L.monthOf(L.warsawNow().date)); if (!okMonth(m)) bad('month');
    const v = view(loc, m, req.user.id);
    // минулий місяць — для порівняння (зарплата, видатки, надходження, дохід)
    const pm = L.prevMonth(m); const pv = view(loc, pm, null, true);
    v.prev = { month: pm, income: pv.income, expense: pv.expense, other: pv.other, wages: pv.wages.total, rest: pv.rest,
      has: !!(pv.income || pv.expense), people: Object.fromEntries(pv.wages.people.filter(p => !p.skipped).map(p => [p.name, p.accrued])) };
    return v;
  }));
  app.get('/api/budget/history', wrap(req => {
    const loc = need(req, req.query.loc); let m = okMonth(req.query.month) ? String(req.query.month) : L.monthOf(L.warsawNow().date); const out = [];
    for (let i = 0; i < 6; i++) { const s = summary(loc, m); if (i === 0 || s.income || s.expense || get('SELECT 1 FROM budget_entries WHERE location_id=? AND month=? AND deleted=0', loc, m)) out.push(s); m = L.prevMonth(m); }
    return out.reverse();
  }));
  app.post('/api/budget/entries', wrap(req => {
    const loc = need(req, req.body.location_id); const e = body(req); open(req, loc, e.month);
    const id = run('INSERT INTO budget_entries(location_id,month,kind,category,amount,date,comment,created_by) VALUES(?,?,?,?,?,?,?,?)', loc, e.month, e.kind, e.category, e.amount, e.date, e.comment, req.user.id).lastInsertRowid;
    L.audit(req.user, loc, 'budget_add', { month: e.month, kind: e.kind, category: e.category, amount: e.amount, comment: e.comment });
    return { ok: true, id: Number(id) };
  }));
  app.put('/api/budget/entries/:id', wrap(req => {
    const cur = get('SELECT * FROM budget_entries WHERE id=? AND deleted=0', Number(req.params.id)); if (!cur) bad('not found');
    need(req, cur.location_id); open(req, cur.location_id, cur.month); const e = body(req, cur); open(req, cur.location_id, e.month);
    run("UPDATE budget_entries SET month=?, kind=?, category=?, amount=?, date=?, comment=?, updated_by=?, updated_at=datetime('now') WHERE id=?", e.month, e.kind, e.category, e.amount, e.date, e.comment, req.user.id, cur.id);
    L.audit(req.user, cur.location_id, 'budget_edit', { month: e.month, category: e.category, from: cur.amount, to: e.amount });
    return { ok: true };
  }));
  app.delete('/api/budget/entries/:id', wrap(req => {
    const cur = get('SELECT * FROM budget_entries WHERE id=? AND deleted=0', Number(req.params.id)); if (!cur) bad('not found');
    need(req, cur.location_id); open(req, cur.location_id, cur.month);
    run("UPDATE budget_entries SET deleted=1, deleted_by=?, deleted_at=datetime('now') WHERE id=?", req.user.id, cur.id);
    L.audit(req.user, cur.location_id, 'budget_delete', { month: cur.month, category: cur.category, amount: cur.amount });
    return { ok: true };
  }));
  app.put('/api/budget/recurring', wrap(req => {
    const loc = need(req, req.body.location_id);
    const list = (req.body.items || []).map((x, i) => ({ id: Number(x.id) || null, kind: KINDS.includes(x.kind) ? x.kind : 'expense', category: String(x.category || '').trim().slice(0, 80), amount: r2(String(x.amount).replace(',', '.')), active: x.active === false ? 0 : 1, sort: i })).filter(x => x.category && x.amount > 0);
    tx(() => {
      const keep = new Set(list.filter(x => x.id).map(x => x.id));
      for (const r of all('SELECT id FROM budget_recurring WHERE location_id=?', loc)) if (!keep.has(r.id)) run('DELETE FROM budget_recurring WHERE id=?', r.id);
      for (const x of list) {
        if (x.id && get('SELECT 1 FROM budget_recurring WHERE id=? AND location_id=?', x.id, loc)) run('UPDATE budget_recurring SET kind=?, category=?, amount=?, active=?, sort=? WHERE id=?', x.kind, x.category, x.amount, x.active, x.sort, x.id);
        else run('INSERT INTO budget_recurring(kind,category,amount,active,sort,location_id) VALUES(?,?,?,?,?,?)', x.kind, x.category, x.amount, x.active, x.sort, loc);
      }
    });
    if (req.body.incl_admins !== undefined) setting('budget_incl_admins_' + loc, req.body.incl_admins ? '1' : '0');
    L.audit(req.user, loc, 'budget_recurring', { items: list.map(x => `${x.category} ${x.amount}`).join(', ') });
    return { ok: true };
  }));
  // зберегти без закриття: фіксує підсумок на цей момент (місяць лишається відкритим, записи можна змінювати)
  app.post('/api/budget/save', wrap(req => {
    const loc = need(req, req.body.location_id); const m = String(req.body.month); if (!okMonth(m)) bad('month');
    const v = view(loc, m, req.user.id);
    const sum = { income: v.income, expense: v.expense, wages: v.wages.total, rest: v.rest };
    run("INSERT INTO budget_months(location_id, month, filled, saved_by, saved_at, saved_summary) VALUES(?,?,1,?,datetime('now'),?) ON CONFLICT(location_id, month) DO UPDATE SET saved_by=excluded.saved_by, saved_at=excluded.saved_at, saved_summary=excluded.saved_summary", loc, m, req.user.id, JSON.stringify(sum));
    L.audit(req.user, loc, 'budget_save', { month: m, ...sum });
    return { ok: true };
  }));
  app.post('/api/budget/close', wrap(req => { const loc = need(req, req.body.location_id); const m = String(req.body.month); if (!okMonth(m)) bad('month'); close(loc, m, req.user); return { ok: true }; }));
  app.post('/api/budget/reopen', wrap(req => {
    const loc = need(req, req.body.location_id); const m = String(req.body.month); if (!okMonth(m)) bad('month');
    run('UPDATE budget_months SET closed_by=NULL, closed_at=NULL, snapshot=NULL WHERE location_id=? AND month=?', loc, m);
    L.audit(req.user, loc, 'budget_reopen', { month: m });
    return { ok: true };
  }));
  // «Закриття місяця»: закрити місяць цієї локації разом з її бюджетом
  app.post('/api/months/close-with-budget', wrap(req => {
    const loc = need(req, req.body.location_id); const m = String(req.body.month); if (!okMonth(m)) bad('month');
    run("INSERT OR IGNORE INTO months(location_id,month,closed_by,closed_at) VALUES(?,?,?,datetime('now'))", loc, m, req.user.id);
    L.audit(req.user, loc, 'month_close', { month: m });
    close(loc, m, req.user);
    return { ok: true };
  }));
  app.get('/api/budget/summaries', wrap(req => {
    const loc = Number(req.query.loc); if (!canLoc(req.user, loc)) return [];
    return String(req.query.months || '').split(',').filter(okMonth).slice(0, 12).map(m => summary(loc, m));
  }));
}

module.exports = { register, wages, view, summary, close, isClosed, budgetLocs };
