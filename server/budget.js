'use strict';
/* Бюджет фірми за місяць: надходження, видатки, зарплата працівників з програми, дохід адміністраторів (решта). */
const { db, all, get, run, tx, setting } = require('./db');
const L = require('./logic');

db.exec(`
CREATE TABLE IF NOT EXISTS budget_entries (
  id INTEGER PRIMARY KEY, month TEXT NOT NULL, kind TEXT NOT NULL, category TEXT NOT NULL, amount REAL NOT NULL,
  date TEXT, comment TEXT, recurring_id INTEGER, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')),
  updated_by INTEGER, updated_at TEXT, deleted INTEGER NOT NULL DEFAULT 0, deleted_by INTEGER, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS ix_budget ON budget_entries(month);
CREATE TABLE IF NOT EXISTS budget_recurring (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, category TEXT NOT NULL, amount REAL NOT NULL, active INTEGER NOT NULL DEFAULT 1, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS budget_months (
  month TEXT PRIMARY KEY, filled INTEGER NOT NULL DEFAULT 0, closed_by INTEGER, closed_at TEXT, snapshot TEXT);
`);
// сталі щомісячні видатки за замовчуванням (з вашої таблиці бюджету) — потім їх можна змінити на сторінці «Бюджет»
if (!setting('budget_seed_v1')) {
  [['expense', 'Бухгалтер', 1107], ['expense', 'ZUS', 3250], ['expense', 'Zaliczka na podatek dochodowy', 1000]]
    .forEach(([k, c, a], i) => run('INSERT INTO budget_recurring(kind,category,amount,sort) VALUES(?,?,?,?)', k, c, a, i));
  setting('budget_seed_v1', 1);
}

const r2 = x => Math.round((Number(x) || 0) * 100) / 100;
const KINDS = ['income', 'expense'];
const DEFAULT_CATS = { income: ['Wypłata pensji', 'Przychody dodatkowe'], expense: ['Бухгалтер', 'ZUS', 'Zaliczka na podatek dochodowy', 'VAT', 'Skarbonka', 'Wydatki na firmę', 'Хімія', 'Рольки до друкарки', 'Камери', 'Концесія'] };
const okMonth = m => /^\d{4}-\d{2}$/.test(String(m || ''));
const monthRow = m => get('SELECT * FROM budget_months WHERE month=?', m);
const isClosed = m => !!(monthRow(m) || {}).closed_at;
const inclAdmins = () => setting('budget_incl_admins') === '1' || setting('budget_incl_admins') === 1;

/** Зарплата працівників за місяць з програми (усі локації): нараховано = години + палети + премії − штрафи − мінуси. */
function wages(month) {
  const R = require('./reports'); const M = require('./money');
  const [from, to] = L.monthRange(month);
  const locIds = all('SELECT id FROM locations WHERE active=1 ORDER BY sort,id').map(r => r.id);
  const rows = R.addMoney(R.aggregate(L.computeRecords(locIds, from, to)), M.entries(locIds, from, to), locIds);
  const incl = inclAdmins();
  const people = []; let total = 0, adminsSkipped = 0, advance = 0;
  for (const r of rows) {
    const u = get('SELECT role FROM users WHERE id=?', r.user_id) || {};
    const isAdm = L.isAdminUser(u);
    const accrued = r2(r.accrued);
    if (!accrued) continue;
    if (isAdm && !incl) { adminsSkipped = r2(adminsSkipped + accrued); people.push({ name: r.name, accrued, skipped: true }); continue; }
    total = r2(total + accrued); advance = r2(advance + (r.advance || 0));
    people.push({ name: r.name, accrued, advance: r2(r.advance), to_pay: r2(r.to_pay), hours: r2(r.total / 60), locations: [...r.locs].map(id => (get('SELECT name FROM locations WHERE id=?', id) || {}).name).join(', ') });
  }
  return { total, advance, adminsSkipped, incl, people };
}

/** Сталі видатки додаються в місяць один раз (коли місяць уперше відкривають). */
function fill(month, uid) {
  const mr = monthRow(month);
  if (mr && (mr.filled || mr.closed_at)) return;
  tx(() => {
    run('INSERT INTO budget_months(month, filled) VALUES(?,1) ON CONFLICT(month) DO UPDATE SET filled=1', month);
    for (const r of all('SELECT * FROM budget_recurring WHERE active=1 ORDER BY sort,id'))
      run('INSERT INTO budget_entries(month,kind,category,amount,date,comment,recurring_id,created_by) VALUES(?,?,?,?,?,?,?,?)', month, r.kind, r.category, r.amount, month + '-01', '', r.id, uid || null);
  });
}

function view(month, uid, noFill) {
  if (!noFill) fill(month, uid);
  const mr = monthRow(month) || {};
  const snap = mr.closed_at && mr.snapshot ? JSON.parse(mr.snapshot) : null;
  const entries = all('SELECT e.*, u.name created_name FROM budget_entries e LEFT JOIN users u ON u.id=e.created_by WHERE month=? AND deleted=0 ORDER BY kind, date, id', month);
  const w = snap ? snap.wages : wages(month);
  const income = r2(entries.filter(e => e.kind === 'income').reduce((s, e) => s + e.amount, 0));
  const other = r2(entries.filter(e => e.kind === 'expense').reduce((s, e) => s + e.amount, 0));
  const expense = r2(other + w.total);
  const byCat = {};
  if (w.total) byCat.__wages = w.total;
  for (const e of entries.filter(x => x.kind === 'expense')) byCat[e.category] = r2((byCat[e.category] || 0) + e.amount);
  const locs = all('SELECT id, name FROM locations WHERE active=1 ORDER BY sort,id');
  const closedLocs = locs.filter(l => L.isClosed(l.id, month + '-01')).map(l => l.name);
  const cats = { income: [...new Set([...DEFAULT_CATS.income, ...all("SELECT DISTINCT category c FROM budget_entries WHERE kind='income' AND deleted=0").map(r => r.c)])], expense: [...new Set([...DEFAULT_CATS.expense, ...all("SELECT DISTINCT category c FROM budget_entries WHERE kind='expense' AND deleted=0").map(r => r.c)])] };
  return { month, closed: !!mr.closed_at, closed_at: mr.closed_at || null, closed_name: mr.closed_by ? L.userName(mr.closed_by) : null, entries, wages: w, income, expense, other, rest: r2(income - expense), byCat, locs: locs.map(l => l.name), closedLocs, cats, recurring: all('SELECT * FROM budget_recurring ORDER BY sort,id') };
}

function summary(month) { // короткий підсумок для «Закриття місяця»
  const v = view(month, null, true);
  return { month, income: v.income, expense: v.expense, rest: v.rest, wages: v.wages.total, closed: v.closed };
}

function close(month, user) {
  if (isClosed(month)) return;
  const w = wages(month);
  run(`INSERT INTO budget_months(month, filled, closed_by, closed_at, snapshot) VALUES(?,1,?,datetime('now'),?)
    ON CONFLICT(month) DO UPDATE SET closed_by=excluded.closed_by, closed_at=excluded.closed_at, snapshot=excluded.snapshot`, month, user.id, JSON.stringify({ wages: w }));
  L.audit(user, null, 'budget_close', { month });
}

function register(app, { wrap, bad, forbid }) {
  const admin = req => { if (!L.isAdminUser(req.user)) forbid(); };
  const open = (req, m) => { if (isClosed(m)) bad(req.t('bg_err_closed', { month: m })); };
  const body = (req, cur = {}) => {
    const b = req.body || {};
    const kind = b.kind ?? cur.kind; if (!KINDS.includes(kind)) bad('kind');
    const category = String(b.category ?? cur.category ?? '').trim().slice(0, 80); if (!category) bad(req.t('bg_err_category'));
    const amount = r2(String(b.amount ?? cur.amount).replace(',', '.')); if (!(amount > 0)) bad(req.t('bg_err_amount'));
    const month = String(b.month ?? cur.month); if (!okMonth(month)) bad('month');
    let date = b.date ?? cur.date ?? null; if (date && !String(date).startsWith(month)) bad(req.t('bg_err_date', { month }));
    return { kind, category, amount, month, date: date || month + '-01', comment: String(b.comment ?? cur.comment ?? '').slice(0, 300) };
  };

  app.get('/api/budget', wrap(req => { admin(req); const m = String(req.query.month || L.monthOf(L.warsawNow().date)); if (!okMonth(m)) bad('month'); return view(m, req.user.id); }));
  app.get('/api/budget/history', wrap(req => {
    admin(req); let m = L.monthOf(L.warsawNow().date); const out = [];
    for (let i = 0; i < 6; i++) { const has = monthRow(m) || get('SELECT 1 FROM budget_entries WHERE month=? AND deleted=0', m); if (has || i === 0) { const v = summary(m); out.push(v); } m = L.prevMonth(m); }
    return out;
  }));
  app.post('/api/budget/entries', wrap(req => {
    admin(req); const e = body(req); open(req, e.month);
    const id = run('INSERT INTO budget_entries(month,kind,category,amount,date,comment,created_by) VALUES(?,?,?,?,?,?,?)', e.month, e.kind, e.category, e.amount, e.date, e.comment, req.user.id).lastInsertRowid;
    L.audit(req.user, null, 'budget_add', { month: e.month, kind: e.kind, category: e.category, amount: e.amount, comment: e.comment });
    return { ok: true, id: Number(id) };
  }));
  app.put('/api/budget/entries/:id', wrap(req => {
    admin(req); const cur = get('SELECT * FROM budget_entries WHERE id=? AND deleted=0', Number(req.params.id)); if (!cur) bad('not found');
    open(req, cur.month); const e = body(req, cur); open(req, e.month);
    run("UPDATE budget_entries SET month=?, kind=?, category=?, amount=?, date=?, comment=?, updated_by=?, updated_at=datetime('now') WHERE id=?", e.month, e.kind, e.category, e.amount, e.date, e.comment, req.user.id, cur.id);
    L.audit(req.user, null, 'budget_edit', { month: e.month, category: e.category, from: cur.amount, to: e.amount });
    return { ok: true };
  }));
  app.delete('/api/budget/entries/:id', wrap(req => {
    admin(req); const cur = get('SELECT * FROM budget_entries WHERE id=? AND deleted=0', Number(req.params.id)); if (!cur) bad('not found');
    open(req, cur.month);
    run("UPDATE budget_entries SET deleted=1, deleted_by=?, deleted_at=datetime('now') WHERE id=?", req.user.id, cur.id);
    L.audit(req.user, null, 'budget_delete', { month: cur.month, category: cur.category, amount: cur.amount });
    return { ok: true };
  }));
  // сталі щомісячні видатки / надходження
  app.put('/api/budget/recurring', wrap(req => {
    admin(req);
    const list = (req.body.items || []).map((x, i) => ({ id: Number(x.id) || null, kind: KINDS.includes(x.kind) ? x.kind : 'expense', category: String(x.category || '').trim().slice(0, 80), amount: r2(String(x.amount).replace(',', '.')), active: x.active === false ? 0 : 1, sort: i })).filter(x => x.category && x.amount > 0);
    tx(() => {
      const keep = new Set(list.filter(x => x.id).map(x => x.id));
      for (const r of all('SELECT id FROM budget_recurring')) if (!keep.has(r.id)) run('DELETE FROM budget_recurring WHERE id=?', r.id);
      for (const x of list) {
        if (x.id && get('SELECT 1 FROM budget_recurring WHERE id=?', x.id)) run('UPDATE budget_recurring SET kind=?, category=?, amount=?, active=?, sort=? WHERE id=?', x.kind, x.category, x.amount, x.active, x.sort, x.id);
        else run('INSERT INTO budget_recurring(kind,category,amount,active,sort) VALUES(?,?,?,?,?)', x.kind, x.category, x.amount, x.active, x.sort);
      }
    });
    if (req.body.incl_admins !== undefined) setting('budget_incl_admins', req.body.incl_admins ? '1' : '0');
    L.audit(req.user, null, 'budget_recurring', { items: list.map(x => `${x.category} ${x.amount}`).join(', ') });
    return { ok: true };
  }));
  app.post('/api/budget/close', wrap(req => { admin(req); const m = String(req.body.month); if (!okMonth(m)) bad('month'); close(m, req.user); return { ok: true }; }));
  app.post('/api/budget/reopen', wrap(req => {
    admin(req); const m = String(req.body.month); if (!okMonth(m)) bad('month');
    run('UPDATE budget_months SET closed_by=NULL, closed_at=NULL, snapshot=NULL WHERE month=?', m);
    L.audit(req.user, null, 'budget_reopen', { month: m });
    return { ok: true };
  }));
  // закрити місяць повністю: усі локації + бюджет
  app.post('/api/months/close-all', wrap(req => {
    admin(req); const m = String(req.body.month); if (!okMonth(m)) bad('month');
    for (const l of all('SELECT id FROM locations WHERE active=1')) {
      run("INSERT OR IGNORE INTO months(location_id,month,closed_by,closed_at) VALUES(?,?,?,datetime('now'))", l.id, m, req.user.id);
      L.audit(req.user, l.id, 'month_close', { month: m });
    }
    close(m, req.user);
    return { ok: true };
  }));
  app.get('/api/budget/summaries', wrap(req => { admin(req); return (String(req.query.months || '').split(',').filter(okMonth).slice(0, 12)).map(summary); }));
}

module.exports = { register, wages, view, summary, close, isClosed };
