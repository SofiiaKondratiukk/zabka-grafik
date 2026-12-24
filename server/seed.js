'use strict';
const { all, get, run, tx, setting } = require('./db');
const L = require('./logic');

// Порожня база: створюються тестові локації й акаунти з вигаданими назвами (справжні дані вносяться в програмі).
const LOCS = [
  { name: 'Локація 1', admin: 'admin1', restock: 1 },
  { name: 'Локація 2', admin: 'admin2', restock: 0 },
  { name: 'Локація 3', admin: 'admin3', restock: 0 },
];
const USERS = [
  { login: 'admin1', name: 'Адміністратор 1', role: 'admin', locs: [1] },
  { login: 'admin2', name: 'Адміністратор 2', role: 'admin', locs: [2] },
  { login: 'admin3', name: 'Адміністратор 3', role: 'admin', locs: [3] },
  { login: 'w1', name: 'Працівник 1', locs: [1, 2] },
  { login: 'w2', name: 'Працівник 2', locs: [1, 3] },
  { login: 'w3', name: 'Працівник 3', locs: [2, 3] },
  { login: 'w4', name: 'Працівник 4', locs: [1] },
  { login: 'w5', name: 'Працівник 5', locs: [1] },
  { login: 'w6', name: 'Працівник 6', locs: [1], rate: 25 },
  { login: 'w7', name: 'Працівник 7', locs: [1] },
  { login: 'w8', name: 'Працівник 8', locs: [2] },
  { login: 'w9', name: 'Працівник 9', locs: [2, 3], rate: 25 },
  { login: 'w10', name: 'Працівник 10', locs: [3] },
];

function ensureSeed() {
  if (get('SELECT count(*) c FROM users').c > 0) return;
  const { hash } = require('./server');
  // пароль — лише зі змінної INITIAL_PASSWORD (не зберігається в коді); інакше випадковий, показується один раз у журналі запуску
  const pw = process.env.INITIAL_PASSWORD || require('crypto').randomBytes(9).toString('base64url');
  tx(() => {
    setting('start_date', L.warsawNow().date);
    setting('base_rate', 31.4); setting('training_rate', 20);
    const ids = {};
    for (const u of USERS) ids[u.login] = Number(run('INSERT INTO users(login,pass,name,role,rate) VALUES(?,?,?,?,?)', u.login, hash(pw), u.name, u.role || 'user', u.rate || 31.4).lastInsertRowid);
    LOCS.forEach((l, i) => run('INSERT INTO locations(id,name,admin_id,has_restock,sort) VALUES(?,?,?,?,?)', i + 1, l.name, ids[l.admin], l.restock, i + 1));
    for (const u of USERS) for (const l of u.locs) run('INSERT INTO user_locations(user_id,location_id) VALUES(?,?)', ids[u.login], l);
  });
  console.log(process.env.INITIAL_PASSWORD ? 'Seeded users (password from INITIAL_PASSWORD).' : `Seeded users. One-time initial password: ${pw}`);
  if (process.env.DEMO === '1') demo();
}

/** Demo data: previous + current week schedule for all locations. */
function demo() {
  const id = login => get('SELECT id FROM users WHERE login=?', login).id;
  const plan = {
    1: { s1: ['w4', 'w5', 'w6', 'w4', 'w1', 'w2', 'w5'], s2: ['w7', 'w1', 'w2', 'w5', 'w6', 'w7', 'w4'], dl: ['w4', null, 'w5', 'w4', 'w1', null, null], rs: ['w6', 'w7', 'w4', 'w6', 'w7', 'w6', null] },
    2: { s1: ['w1', 'w8', 'w3', 'w8', 'w3', 'w9', 'w8'], s2: ['w3', 'w9', 'w8', 'w9', 'w8', 'w3', 'w9'], dl: ['w1', null, 'w3', 'w8', 'w3', null, null] },
    3: { s1: ['w2', 'w10', 'w9', 'w10', 'w2', 'w10', 'w3'], s2: ['w10', 'w3', 'w10', 'w3', 'w10', 'w2', 'w10'], dl: ['w2', null, 'w9', 'w10', 'w2', null, null] },
  };
  const now = L.warsawNow();
  const cur = L.weekStart(now.date);
  for (const week of [L.addDays(cur, -14), L.addDays(cur, -7), cur]) {
    for (const loc of [1, 2, 3]) {
      for (let i = 0; i < 7; i++) {
        const d = L.addDays(week, i);
        for (const slot of Object.keys(plan[loc])) {
          const who = plan[loc][slot][i]; if (!who) continue;
          const def = L.defaults(d, slot);
          run('INSERT INTO shifts(location_id,date,slot,user_id,start,end,plan_user_id,plan_start,plan_end) VALUES(?,?,?,?,?,?,?,?,?)', loc, d, slot, id(who), def.start, def.end, id(who), def.start, def.end);
        }
        if (L.DELIVERY_DOW.includes(i) && plan[loc].dl[i] && d < now.date && !(loc === 2 && week === cur))
          run("INSERT INTO deliveries(location_id,date,user_id,pallets,confirmed_by,confirmed_at) VALUES(?,?,?,?,?,datetime('now'))", loc, d, id(plan[loc].dl[i]), [1, 1.5, 2, 2.5, 3][(i + loc) % 5], id(plan[loc].dl[i]));
      }
      run("INSERT INTO weeks(location_id,week,status,published_at,published_by) VALUES(?,?,'published',datetime('now'),?)", loc, week, id('admin3'));
    }
  }
  setting('start_date', L.addDays(cur, -14));
  console.log('Demo schedule created');
}
module.exports = { ensureSeed, demo };
