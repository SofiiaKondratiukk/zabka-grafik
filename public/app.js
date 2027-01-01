'use strict';
/* global I18N_tr */
const S = { me: null, loc: null, lang: localStorage.getItem('lang') || 'uk', workers: [] };
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const t = (k, p) => I18N_tr(S.lang, k, p);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hm = m => (m == null || m === '') ? '' : String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const hmShort = m => { if (m == null || m === '') return ''; const neg = m < 0; m = Math.abs(Math.round(m)); return (neg ? '−' : '') + Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
const parseHM = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim()); return m ? +m[1] * 60 + +m[2] : null; };
const zl = v => (Math.round((v || 0) * 100) / 100).toFixed(2).replace('.', ',') + ' zł';
const pal = v => String(v || 0).replace('.', ',');
const pd = d => new Date(d + 'T00:00:00Z');
const fd = x => x.toISOString().slice(0, 10);
const addDays = (d, n) => { const x = pd(d); x.setUTCDate(x.getUTCDate() + n); return fd(x); };
const dow = d => (pd(d).getUTCDay() + 6) % 7;
const weekStart = d => addDays(d, -dow(d));
const today = () => S.me ? S.me.now.date : fd(new Date());
const monthRange = m => { const [y, mo] = m.split('-').map(Number); const last = new Date(Date.UTC(y, mo, 0)).getUTCDate(); return [m + '-01', m + '-' + String(last).padStart(2, '0')]; };
const lts = s => { if (!s) return ''; const d = new Date(String(s).replace(' ', 'T') + 'Z'); return isNaN(d) ? s : d.toLocaleString(S.lang === 'pl' ? 'pl-PL' : 'uk-UA', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
const ddmm = d => d.slice(8, 10) + '.' + d.slice(5, 7);
const DEF = (date, slot) => { const sun = dow(date) === 6; return slot === 's1' ? [sun ? 480 : 360, 870] : slot === 's2' ? [870, 1380] : slot === 'rs' ? [1080, 1380] : [null, null]; };

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  let data = null; try { data = await r.json(); } catch (_) {}
  if (r.status === 401 && url !== '/api/login') { S.me = null; renderLogin(); throw new Error('unauthorized'); }
  if (!r.ok) { const e = new Error((data && data.error) || r.statusText); e.data = data; throw e; }
  return data;
}
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.remove('hidden'); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.add('hidden'), 3500); }
function errBox(e) { const errs = e.data && e.data.errors; return `<div class="warnbox"><span class="excl">!</span>${esc(e.message)}${errs ? '<ul>' + errs.map(x => `<li>${esc(x)}</li>`).join('') + '</ul>' : ''}</div>`; }
function modal(html, wide) { const m = $('#modal'); $('.modal-body', m).innerHTML = html; $('.modal-box', m).classList.toggle('wide', !!wide); m.classList.remove('hidden'); return $('.modal-body', m); }
function closeModal() { $('#modal').classList.add('hidden'); }
$('#modal .modal-x').onclick = closeModal;
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
const curLoc = () => S.me && S.me.locations.find(l => l.id === S.loc);
const isAdmin = () => !!(curLoc() && curLoc().is_admin);
const isOwner = () => !!S.me && ['admin', 'owner'].includes(S.me.user.role); // будь-який адміністратор
function setLang(l) { S.lang = l; localStorage.setItem('lang', l); document.documentElement.lang = l; if (S.me) api('POST', '/api/me/lang', { lang: l }); }

// ---------------- boot ----------------
async function boot() {
  try { S.me = await api('GET', '/api/me'); } catch (e) { return renderLogin(); }
  if (S.me.user.lang && !localStorage.getItem('lang')) S.lang = S.me.user.lang;
  document.documentElement.lang = S.lang;
  if (S.me.must_change) return renderMustChange();
  const saved = Number(sessionStorage.getItem('loc'));
  S.loc = S.me.locations.some(l => l.id === saved) ? saved : null;
  if (!S.loc) return renderPick();
  await loadWorkers();
  route();
}
async function loadWorkers() { S.workers = S.loc ? await api('GET', `/api/locations/${S.loc}/workers`) : []; }
/** Вхід зі стартовим паролем: спершу треба встановити власний пароль. */
function renderMustChange() {
  $('#app').innerHTML = `<div class="login"><div class="card"><h1>${t('mc_title')}</h1><p class="small">${t('mc_text')}</p><form id="mcf">
    <label class="f"><span>${t('mc_new')}</span><input id="mcn" type="password" autocomplete="new-password" minlength="6" required></label>
    <label class="f"><span>${t('mc_new2')}</span><input id="mcn2" type="password" autocomplete="new-password" minlength="6" required></label>
    <div id="mcerr"></div><button class="pri" style="width:100%;margin-top:8px">${t('save')}</button>
    <button type="button" id="mcout" style="width:100%;margin-top:8px">${t('logout')}</button></form></div></div>`;
  $('#mcout').onclick = async () => { try { await api('POST', '/api/logout'); } catch (_) {} renderLogin(); };
  $('#mcf').onsubmit = async e => {
    e.preventDefault(); const a = $('#mcn').value, b = $('#mcn2').value;
    if (a !== b) { $('#mcerr').innerHTML = `<div class="warnbox">${t('mc_mismatch')}</div>`; return; }
    try { await api('POST', '/api/me/password', { password: a }); toast(t('saved')); boot(); }
    catch (err) { $('#mcerr').innerHTML = errBox(err); }
  };
}
function renderLogin() {
  $('#app').innerHTML = `<div class="login"><div class="row" style="justify-content:flex-end">${langSeg()}</div>
    <div class="card"><h1>${t('app_title')}</h1><form id="lf">
    <label class="f"><span>${t('login')}</span><input name="login" autocomplete="username" required autocapitalize="none"></label>
    <label class="f"><span>${t('password')}</span><input name="password" type="password" autocomplete="current-password" required></label>
    <div id="lerr"></div><button class="pri" style="width:100%;margin-top:8px">${t('sign_in')}</button></form></div></div>`;
  bindLang(renderLogin);
  $('#lf').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    try { await api('POST', '/api/login', { login: f.get('login'), password: f.get('password') }); sessionStorage.removeItem('loc'); boot(); }
    catch (err) { $('#lerr').innerHTML = `<div class="warnbox">${t(err.message === 'too_many' ? 'too_many_logins' : 'bad_login')}</div>`; }
  };
}
const langSeg = () => `<span class="seg lang"><button data-l="uk" class="${S.lang === 'uk' ? 'on' : ''}">UA</button><button data-l="pl" class="${S.lang === 'pl' ? 'on' : ''}">PL</button></span>`;
function bindLang(rerender) { $$('.seg.lang button').forEach(b => b.onclick = () => { setLang(b.dataset.l); rerender(); }); }

function renderPick() {
  $('#app').innerHTML = `<main><div class="row" style="justify-content:space-between"><h1>${t('pick_location')}</h1>${langSeg()}</div>
    <div class="loc-pick">${S.me.locations.map(l => `<button data-id="${l.id}"><b>${esc(l.name)}</b><br><span class="mute small">${t('admin')}: ${esc(l.admin_name)}${l.deputy_name ? ' · ' + t('deputy') + ': ' + esc(l.deputy_name) : ''}${l.is_admin ? ' · ★' : ''}</span></button>`).join('')}
    ${S.me.locations.length ? '' : `<div class="card">${t('no_locations')}</div>`}</div>
    <p style="text-align:center"><button id="lo">${t('logout')}</button></p></main>`;
  bindLang(renderPick);
  $$('.loc-pick button').forEach(b => b.onclick = async () => { S.loc = Number(b.dataset.id); sessionStorage.setItem('loc', S.loc); await loadWorkers(); location.hash = '#/home'; route(); });
  $('#lo').onclick = logout;
}
async function logout() { await api('POST', '/api/logout'); S.me = null; sessionStorage.clear(); renderLogin(); }

const PAGES = {
  home: { fn: pageHome }, schedule: { fn: pageSchedule }, report: { fn: pageReport }, expired: { fn: pageExpired }, scheduleall: { fn: pageScheduleAll }, avail: { fn: pageMyAvail }, vacation: { fn: pageVacation }, disposition: { fn: pageDisposition, admin: true }, extratime: { fn: pageExtraTime, admin: true }, budget: { fn: pageBudget, admin: true }, tasks: { fn: pageTasks, admin: true }, hours: { fn: pageHours }, requests: { fn: pageRequests }, notes: { fn: pageNotes },
  warnings: { fn: pageWarnings, admin: true }, shiftcards: { fn: pageShiftCards, admin: true }, reports: { fn: pageReports, admin: true }, workers: { fn: pageWorkers, admin: true },
  locations: { fn: pageLocations, owner: true }, months: { fn: pageMonths, admin: true }, audit: { fn: pageAudit, admin: true },
  settings: { fn: pageSettings }, notifications: { fn: pageNotifications },
  mydocs: { fn: pageMyDocs }, docs: { fn: pageDocs, owner: true },
};
/* Вкладки згруповано: зверху — лише головні розділи, а всередині розділу — підвкладки.
   Старі адреси (#/workers, #/notes, #/audit …) працюють як і раніше — відкривають потрібну підвкладку. */
const NAV_GROUPS = [
  { k: 'home', items: ['home'], label: () => t('nav_home') },
  { k: 'schedule', items: ['schedule', 'disposition', 'vacation', 'avail'], label: () => t('nav_schedule') },
  { k: 'tasks', items: ['tasks', 'notes'], label: () => isAdmin() ? t('nav_tasks_notes') : null },
  { k: 'hours', items: ['reports', 'extratime', 'hours'], label: n => n > 1 ? t('nav_hours_reports') : null },
  { k: 'settings', items: ['settings', 'mydocs', 'workers', 'docs', 'locations', 'audit'], label: () => t('nav_settings') },
];
const pageOk = k => { if (k === 'mydocs' && isOwner()) return false; // адміністратор бачить свої документи у «Документи працівників»
 if (k === 'notes' && isAdmin()) return false; const d = PAGES[k]; return d && !(d.admin && !isAdmin()) && !(d.owner && !isOwner()); };
const navLabel = k => ({ home: t('nav_home'), schedule: t('nav_schedule'), disposition: t('nav_disposition'), shiftcards: t('nav_shiftcards'), vacation: t('nav_vacation'), avail: t('nav_avail'),
  tasks: t('nav_tasks'), notes: t('nav_notes'), hours: t('nav_hours'), extratime: '⏱ ' + t('nav_extratime'), reports: t('nav_reports'),
  settings: t('nav_settings_general'), mydocs: t('nav_mydocs'), docs: t('nav_docs'), workers: t('nav_workers'), locations: t('nav_locations'), audit: t('nav_audit') })[k] || k;
function navGroupOf(page) { return NAV_GROUPS.find(g => g.items.includes(page)); }
function navHtml(page) {
  const grp = k => { const g = NAV_GROUPS.find(x => x.k === k); const vis = g.items.filter(pageOk); if (!vis.length) return null;
    return [vis[0], g.label(vis.length) || navLabel(vis[0]), g]; };
  const items = [grp('home'), grp('schedule'), ['requests', isAdmin() ? t('nav_requests_admin') : t('nav_requests')], grp('tasks'), grp('hours')];
  if (isAdmin()) items.push(['months', '💰 ' + t('nav_months_budget')]);
  items.push(grp('settings'));
  if (S.me.reports && S.me.reports[S.loc]) items.splice(1, 0, ['report', '🏷️ ' + esc(S.me.reports[S.loc])]);
  if (S.me.expired && S.me.expired[S.loc]) items.splice(1, 0, ['expired', '⛔ ' + t('ex_title')]);
  const cur = navGroupOf(page);
  return items.filter(Boolean).map(([k, l, g]) => `<a href="#/${k}" class="${(g ? cur === g : k === page) ? 'on' : ''}">${l}</a>`).join('');
}
function subTabsHtml(page) {
  const g = navGroupOf(page); if (!g) return '';
  const vis = g.items.filter(pageOk); if (vis.length < 2) return '';
  return `<nav class="subtabs">${vis.map(k => `<a href="#/${k}" class="${k === page ? 'on' : ''}">${navLabel(k)}</a>`).join('')}</nav>`;
}
async function route() {
  if (!S.me) return renderLogin();
  if (!S.loc) return renderPick();
  let page = (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'home';
  if (page === 'scheduleall') { schView = 'all'; page = 'schedule'; }
  if (page === 'shiftcards' && isAdmin()) { page = 'home'; sessionStorage.setItem('scrollCards', '1'); } // картки змін — на головній
  if (page === 'notes' && isAdmin()) page = 'tasks'; // нотатки в адміністратора — у спільному списку із завданнями
  if (page === 'budget') page = 'months'; // «Бюджет» тепер разом із «Закриттям місяця»
  if (page === 'warnings') { sessionStorage.setItem('rqFocus', 'warn'); page = 'requests'; } // «До перевірки» тепер у розділі «Запити»
  const def = PAGES[page];
  if (!def || (def.admin && !isAdmin()) || (def.owner && !isOwner())) page = 'home';
  $('#app').innerHTML = `<header class="top"><button class="loc" id="locbtn">📍 ${esc(curLoc().name)}</button><span class="sp"></span>
    ${langSeg()}<button class="ic" id="bell" title="${t('notifications')}">🔔${S.me.unread ? `<span class="badge">${S.me.unread}</span>` : ''}</button><button class="ic" id="logout" title="${t('logout')}">⎋</button></header>
    <nav class="tabs">${navHtml(page)}</nav><main id="main"><div class="loading">…</div></main>`;
  $('#locbtn').onclick = () => { sessionStorage.removeItem('loc'); S.loc = null; renderPick(); };
  $('#bell').onclick = () => { location.hash = '#/notifications'; };
  $('#logout').onclick = logout;
  bindLang(route);
  const on = $('nav.tabs a.on'); if (on) on.scrollIntoView({ inline: 'center', block: 'nearest' });
  const main = $('#main'); const st = subTabsHtml(page);
  let target = main;
  if (st) { main.innerHTML = st + '<div id="subpage"><div class="loading">…</div></div>'; target = $('#subpage'); }
  try { await PAGES[page].fn(target); } catch (e) { if (e.message !== 'unauthorized') target.innerHTML = errBox(e); }
  if (target !== main && target.style.maxWidth) main.style.maxWidth = target.style.maxWidth; // широкі сторінки (напр. звіти) — на всю ширину
}
window.addEventListener('hashchange', route);
/* Нова версія на сервері → застосунок оновлюється сам (важливо для застосунку з головного екрана телефону, який не перезавантажується).
   Не оновлює, поки відкрите вікно, щось вводиться або є незбережені зміни графіка — тоді показує кнопку «Оновити». */
const APP_V = ((document.querySelector('script[src*="app.js?v="]') || {}).src || '').split('v=')[1] || '';
let newVerSeen = false;
function appBusy() { const m = $('#modal'); const ae = document.activeElement; return mobDirty || (m && !m.classList.contains('hidden')) || (ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)); }
function showUpdateBar() {
  if ($('#updbar')) return;
  const d = document.createElement('div'); d.id = 'updbar'; d.className = 'updbar';
  d.innerHTML = `${t('upd_new')} <button class="pri sm">${t('upd_reload')}</button>`;
  d.querySelector('button').onclick = () => location.reload(); document.body.appendChild(d);
}
async function checkVersion() {
  if (!APP_V) return;
  try {
    if (!newVerSeen) { const r = await fetch('/api/version', { cache: 'no-store' }); if (!r.ok) return; const { v } = await r.json(); if (!v || v === APP_V) return; newVerSeen = true; }
    if (appBusy()) showUpdateBar(); else location.reload();
  } catch (e) { /* немає мережі — перевіримо пізніше */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkVersion(); });
window.addEventListener('hashchange', () => { if (newVerSeen && !appBusy()) location.reload(); });
setInterval(checkVersion, 5 * 60 * 1000);
setTimeout(checkVersion, 3000);
const refreshMe = async () => { S.me = await api('GET', '/api/me'); };

// ---------------- helpers for shifts ----------------
function timeLabel(s) {
  if (!s || !['s1', 's2', 'rs'].includes(s.slot)) return '';
  const [ds, de] = DEF(s.date, s.slot);
  if (s.start === ds && s.end === de) return '';
  if (s.slot === 'rs' && s.end === de) return t('at_time', { t: hm(s.start) });
  if (s.start !== ds && s.end === de) return t('from_time', { t: hm(s.start) });
  if (s.start === ds && s.end !== de) return t('to_time', { t: hm(s.end) });
  return hm(s.start) + '–' + hm(s.end);
}
const slotName = s => t('slot_' + s);
const shiftText = s => `${ddmm(s.date)} ${t('dow_' + dow(s.date))} · ${slotName(s.slot)}${s.start != null ? ' ' + hm(s.start) + '–' + hm(s.end) : ''}${s.name ? ' · ' + s.name : ''}`;

// ---------------- HOME ----------------
async function pageHome(el) {
  const h = await api('GET', `/api/home/${S.loc}`);
  const me = S.me.user;
  const cur = h.myShifts.filter(s => s.date === h.now.date && s.slot !== 'dl');
  const next = h.myShifts.filter(s => s.slot !== 'dl' && (s.date > h.now.date || (s.date === h.now.date && s.end > h.now.min)));
  let html = `<h1>${t('hello', { name: esc(me.name) })}</h1>`;
  if (isOwner() && !S.me.tg.enabled) html += `<div class="warnbox"><span class="excl">!</span>${t('tg_not_configured_admin')} <a href="#/settings">${t('nav_settings')} →</a></div>`;
  if (isAdmin()) html += `<div class="grid2" style="margin-bottom:12px">
    <a class="stat" href="#/requests" style="text-decoration:none;color:inherit"><span class="mute">${t('pending_requests')}</span><b class="${h.pending ? 'red' : ''}">${h.pending}</b></a>
    <a class="stat" href="#/warnings" style="text-decoration:none;color:inherit"><span class="mute">${t('nav_warnings')}</span><b class="${h.warnings ? 'red' : ''}">${h.warnings ? '! ' : ''}${h.warnings}</b></a>
    <a class="stat" href="#/notes" style="text-decoration:none;color:inherit"><span class="mute">${t('open_notes')}</span><b>${h.openNotes}</b></a></div>`;
  if (isAdmin()) html += '<div id="homecards" class="home-cards card"><div class="loading">…</div></div>'; // картки змін — одразу під лічильниками
  html += '<div id="mytasks"></div>'; // завдання від адміністратора
  if (h.notes.length) html += `<div class="card"><h2 style="margin-top:0">📝 ${t('notes_for_you')}</h2>${h.notes.slice(0, 5).map(n => `<div class="note" style="margin:6px 0"><b>${esc(n.author)}</b> <span class="mute small">${lts(n.created_at)}</span><br>${esc(n.text)}</div>`).join('')}</div>`;
  if (h.toConfirm.length) html += `<div class="card" style="border-color:var(--acc)"><h2 style="margin-top:0">📦 ${t('confirm_delivery')}</h2>
    <div class="okbox" style="margin-top:0">📸 <b>${t('pal_photo_first')}</b></div>${h.toConfirm.map(d => `<div class="palrow" data-d="${d}" style="margin:8px 0;padding-bottom:8px;border-bottom:1px solid var(--line)"><div class="row"><b>${ddmm(d)} ${t('dow_' + dow(d))}</b>
    <input type="number" step="0.5" min="0" value="1" class="pal" data-d="${d}" style="width:90px"> <span class="mute">${t('pallets_short')}</span></div>
    <div class="pal-pick" style="margin-top:6px"></div><div class="row" style="margin-top:6px"><button class="pri sm" data-confirm="${d}">${t('confirm')}</button></div><div class="palerr"></div></div>`).join('')}
    <p class="mute small">${t('pal_photo_private')} ${t('pallet_formula')}</p></div>`;
  html += `<div class="card"><h2 style="margin-top:0">${t('my_next_shifts')}</h2>${next.length ? '<div class="list">' + next.slice(0, 6).map(s => `<div class="item"><div class="grow"><b>${ddmm(s.date)} ${t('dow_' + dow(s.date))}</b> · ${slotName(s.slot)} · ${hm(s.start)}–${hm(s.end)} <span class="mute">${esc(s.location)}</span></div></div>`).join('') + '</div>' : `<p class="mute">${t('no_shifts')}</p>`}
    ${h.myShifts.filter(s => s.slot === 'dl' && s.date >= h.now.date).map(s => `<div class="small">📦 ${t('delivery_on', { d: ddmm(s.date) + ' ' + t('dow_' + dow(s.date)) })} (${esc(s.location)}) — 📸 ${t('pal_photo_short')}</div>`).join('')}</div>`;
  html += `<div class="card"><h2 style="margin-top:0">${t('today_at_location')}</h2>${h.today.length ? h.today.map(s => `<div>${slotName(s.slot)}: <b>${esc(s.name)}</b> ${s.start != null ? hm(s.start) + '–' + hm(s.end) : ''}</div>`).join('') : `<p class="mute">—</p>`}</div>`;
  html += `<div class="card"><div class="row"><button class="pri" data-go="extra">${t('rq_btn_extra')}</button><button data-go="swap">${t('rq_btn_swap')}</button><button data-go="handover">${t('rq_btn_handover')}</button><button data-go="note">${t('leave_note')}</button></div>
    ${h.myPending ? `<p class="small mute">${t('my_pending', { n: h.myPending })}</p>` : ''}<p class="small mute">${t('auto_credit_info')}</p></div>`;
  el.innerHTML = html;
  myTasksBlock($('#mytasks', el));
  if (isAdmin()) cardDate = null; // на головній — завжди сьогоднішні картки (або день, з якого прийшли)
  if (isAdmin()) pageShiftCards($('#homecards', el)).then(() => { if (sessionStorage.getItem('scrollCards')) { sessionStorage.removeItem('scrollCards'); $('#homecards', el).scrollIntoView({ block: 'start' }); } }).catch(e => { $('#homecards', el).innerHTML = errBox(e); });
  const palPickers = {};
  $$('.palrow', el).forEach(r => { palPickers[r.dataset.d] = photoPicker($('.pal-pick', r), { camera: true }); });
  $$('[data-confirm]', el).forEach(b => b.onclick = async () => {
    const d = b.dataset.confirm; const p = Number($(`.pal[data-d="${d}"]`, el).value); const row = b.closest('.palrow');
    if (!palPickers[d].count()) { $('.palerr', row).innerHTML = `<div class="warnbox">📸 ${t('err_pallet_photo_required')}</div>`; return; }
    if (!confirm(t('confirm_pallets_q', { p: pal(p), d: ddmm(d) }))) return;
    b.disabled = true;
    try { const photos = await palPickers[d].get(); await api('POST', '/api/deliveries', { location_id: S.loc, date: d, pallets: p, photos }); toast(t('saved')); route(); }
    catch (e) { b.disabled = false; $('.palerr', row).innerHTML = errBox(e); }
  });
  $$('[data-go]', el).forEach(b => b.onclick = () => { if (b.dataset.go === 'note') location.hash = '#/notes'; else { sessionStorage.setItem('rqType', b.dataset.go); location.hash = '#/requests'; } });
}

// ---------------- SCHEDULE ----------------
let schWeek = null;
async function pageSchedule(el) {
  el.style.maxWidth = '';
  const mode = schMode();
  if (isPhone()) return pageScheduleMobile(el, mode); // телефон: компактні таблиці
  if (isAdmin() && schEditor() === 'full') return pageScheduleDesk(el, mode); // розширений редактор (за кнопкою)
  return pageScheduleMobile(el, mode); // компактні таблиці, як на телефоні — основний вигляд і на ноутбуці
  schWeek = schWeek || weekStart(today());
  const v = await api('GET', `/api/schedule/${S.loc}?week=${schWeek}`);
  const admin = isAdmin();
  const loc = v.location;
  const slots = ['s1', 's2', 'dl'].concat(loc.has_restock ? ['rs'] : []);
  const end = addDays(schWeek, 6);
  const wmap = {}; (v.warnings || []).forEach(w => { if (w.kind === 'empty') wmap[w.date + ':' + w.slot] = w; if (w.kind === 'delivery') wmap[w.date + ':dl'] = w; });
  let html = `<div class="row" style="justify-content:space-between"><h1>${t('nav_schedule')}: ${ddmm(schWeek)} – ${ddmm(end)}.${end.slice(0, 4)}</h1>
    <div class="row"><button id="wprev">‹</button><button id="wnow">${t('this_week')}</button><button id="wnext">›</button></div></div>
    <div class="row" style="margin-bottom:10px">${v.status === 'published' ? `<span class="pill pub">${t('published')}</span>` : v.status === 'hidden' ? `<span class="pill draft">${t('not_published_yet')}</span>` : `<span class="pill draft">${t('draft')}</span>`}
    ${admin ? `<span class="small mute">${t('sched_rules_info')}</span>` : ''}</div>${schedToggle('single')}`;
  if (v.status === 'hidden') { el.innerHTML = html + `<div class="card mute">${t('schedule_hidden')}</div>`; bindWeekNav(el); return; }
  const editable = admin;
  html += `<div id="sch-err"></div><div class="tbl-wrap"><table class="t sch"><thead><tr><th>${t('day')}</th>${slots.map(s => `<th>${slotName(s)}<div class="small mute" style="font-weight:400">${s === 'dl' ? t('dl_any_day') : s === 'rs' ? '18:00–23:00' : s === 's1' ? '06:00/08:00–14:30' : '14:30–23:00'}</div></th>`).join('')}</tr></thead><tbody>`;
  for (const d of v.days) {
    html += `<tr class="${d.dow === 6 ? 'sun' : ''} ${d.date === today() ? 'today' : ''}"><td class="day" data-l="">${t('dow_full_' + d.dow)} <span class="d">${ddmm(d.date)}</span>${d.closed ? ' 🔒' : ''}${admin ? ` <a href="#/shiftcards" class="small" title="${t('nav_shiftcards')}" onclick="sessionStorage.setItem('cardDate','${d.date}')">📋</a>` : ''}</td>`;
    for (const sl of slots) {
      const c = d.cells[sl];
      const w = wmap[d.date + ':' + sl];
      const lab = slotName(sl);
      if (editable) {
        const [ds, de] = DEF(d.date, sl);
        const st = c ? c.start : ds, en = c ? c.end : de;
        const custom = c && sl !== 'dl' && (c.start !== ds || c.end !== de);
        html += `<td data-l="${lab}" class="${sl === 'dl' && d.delivery_day ? 'dl-day' : ''}"><div class="cell ${c && c.user_id ? '' : 'empty'}" data-date="${d.date}" data-slot="${sl}">
          <div class="row" style="gap:4px;flex-wrap:nowrap">${w ? `<span class="excl" title="${esc(w.text)}">!</span>` : ''}<select class="who" ${d.closed ? 'disabled' : ''}><option value="">—</option>${v.avail ? workerOptionsByAvail(v.avail, d.date, st, en, c && c.user_id) : S.workers.map(u => `<option value="${u.id}" ${c && c.user_id === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}${c && c.user_id && !S.workers.some(u => u.id === c.user_id) ? `<option value="${c.user_id}" selected>${esc(c.name)}</option>` : ''}</select>
          ${sl !== 'dl' ? `<button class="sm tbtn" type="button" title="${t('custom_time')}">⏱ ${t('sch_time_btn')}</button>` : ''}</div>
          ${sl !== 'dl' ? `<div class="times" style="${custom ? '' : 'display:none'}"><input type="time" class="st" value="${hm(st)}" ${d.closed ? 'disabled' : ''}>–<input type="time" class="en" value="${hm(en)}" ${d.closed ? 'disabled' : ''}></div>` : ''}
          ${c && c.cancelled ? `<span class="small red rst-l">✕ ${t('cancelled')} <button type="button" class="sm" data-restore="1">↩ ${t('restore_shift')}</button></span>` : ''}${c && c.user_id ? adjBadge(v.adj, d.date, c.user_id) : ''}
          ${c && c.plan_user_id && (c.plan_user_id !== c.user_id || c.plan_start !== c.start || c.plan_end !== c.end) ? `<span class="chg">${t('plan')}: ${esc(c.plan_name)} ${hm(c.plan_start)}–${hm(c.plan_end)}</span>` : ''}
          ${sl === 'dl' && d.delivery ? `<span class="small">📦 ${pal(d.delivery.pallets)} ${t('pallets_short')} (${esc(d.delivery.name)})</span>${d.delivery.photos && d.delivery.photos.length ? `<div class="tk-phs">${dPhotoThumbs(d.delivery.photos)}</div>` : (d.delivery.pallets != null ? `<span class="small red">📸 ${t('pal_no_photo')}</span>` : '')}` : ''}
          ${sl !== 'dl' && d.cells[sl + 'x'] ? splitLine(d.cells[sl + 'x'], !d.closed) : ''}
          ${c && c.id && c.user_id && !d.closed && sl !== 'dl' ? `<div class="acts">${v.status === 'published' ? `<button class="sm" data-fix="${c.id}">✎ ${t('fact')}</button>` : ''}${!d.cells[sl + 'x'] && !c.cancelled ? `<button class="sm" data-split="${c.id}">✂ ${t('split')}</button>` : ''}</div>` : ''}
          ${v.status === 'published' && sl === 'dl' && !d.closed && (c || d.delivery) && d.date <= today() ? `<div class="acts"><button class="sm" data-pal="${d.date}">📦 ${t('pallets_short')}</button></div>` : ''}
          ${w ? `<span class="small red">${esc(w.text)}</span>` : ''}<span class="small red dup-msg"></span>
        </div></td>`;
      } else {
        const mine = c && c.user_id === S.me.user.id;
        html += `<td data-l="${lab}" class="${sl === 'dl' && d.delivery_day ? 'dl-day' : ''}"><div class="cell ${c && c.user_id ? '' : 'empty'}">${c && c.user_id ? `<span class="nm ${c.cancelled ? 'cancel' : ''}"><span class="${mine ? 'me' : ''}">${esc(c.name)}</span></span>${timeLabel(c) ? `<span class="tm">${esc(timeLabel(c))}</span>` : ''}` : '<span class="mute">—</span>'}${sl !== 'dl' && d.cells[sl + 'x'] ? splitLine(d.cells[sl + 'x'], false, S.me.user.id) : ''}${trLines(d, sl, false)}
          ${sl === 'dl' && d.delivery && d.delivery.pallets != null && mine ? `<span class="small">📦 ${pal(d.delivery.pallets)}</span>${d.delivery.photos && d.delivery.photos.length ? `<div class="tk-phs">${dPhotoThumbs(d.delivery.photos)}</div>` : ''}` : ''}</div></td>`;
      }
    }
    html += '</tr>';
  }
  html += `</tbody></table></div>`;
  if (editable) html += `<div class="row" style="margin-top:12px"><button id="copyprev">${t('copy_prev_week')}</button><span class="grow"></span>
     <button id="save" class="${v.status === 'published' ? 'pri' : ''}">${v.status === 'published' ? t('save_published') : t('save_draft')}</button>${v.status !== 'published' ? `<button id="publish" class="pri">${t('publish')}</button>` : ''}
     <button id="addadj">⏱ ${t('add_extra_admin')}</button></div><p class="small mute">${t('sched_admin_help')}</p>`;
  el.innerHTML = html;
  bindWeekNav(el); bindPhotoView(el);
  if (!editable) return;
  // custom time toggles + auto handover
  $$('.cell', el).forEach(c => {
    const tb = $('.tbtn', c); if (tb) tb.onclick = () => { const x = $('.times', c); x.style.display = x.style.display === 'none' ? '' : 'none'; };
    const st = $('.st', c), en = $('.en', c);
    const other = slot => $(`.cell[data-date="${c.dataset.date}"][data-slot="${slot}"]`, el);
    if (c.dataset.slot === 's1' && en) en.onchange = () => { const o = other('s2'); if (o) { $('.st', o).value = en.value; $('.times', o).style.display = ''; } };
    if (c.dataset.slot === 's2' && st) st.onchange = () => { const o = other('s1'); if (o) { $('.en', o).value = st.value; $('.times', o).style.display = ''; } };
  });
  const dupCheck = () => markDayDuplicates($$('.cell[data-slot]', el).map(c => ({ el: c, date: c.dataset.date, slot: c.dataset.slot, loc: curLoc().name, user_id: Number($('.who', c).value) || null })), v.elsewhere || {});
  $$('.cell[data-slot]', el).forEach(c => c.addEventListener('change', dupCheck));
  dupCheck();
  $$('[data-restore]', el).forEach(b => b.onclick = () => { const c = b.closest('.cell'); c.dataset.restore = '1'; b.closest('.rst-l').innerHTML = `↩ ${t('restore_pending')}`; });
  $$('.cell[data-slot]', el).forEach(c => { const sel = $('.who', c); if (sel) sel.addEventListener('change', () => autoFitCell(c, v.avail)); });
  const collect = () => $$('.cell', el).map(c => ({ restore: c.dataset.restore === '1', date: c.dataset.date, slot: c.dataset.slot, user_id: $('.who', c).value || null, start: $('.st', c) ? $('.st', c).value : null, end: $('.en', c) ? $('.en', c).value : null }));
  const save = async publish => {
    if ($$('.dup-bad', el).length && !confirm(t('dup_confirm'))) return;
    const warns = v.avail ? availWarnings(v.avail, collect()) : [];
    if (warns.length && !confirm(t('av_warn_confirm') + '\n\n' + warns.join('\n'))) return;
    try { await api('PUT', `/api/schedule/${S.loc}`, { week: schWeek, cells: collect(), publish }); toast(publish ? t('published_ok') : t('saved')); pageSchedule(el); }
    catch (e) { $('#sch-err').innerHTML = errBox(e); $('#sch-err').scrollIntoView({ behavior: 'smooth' }); }
  };
  $('#save').onclick = () => save(false);
  if ($('#publish')) $('#publish').onclick = () => { if (confirm(t('publish_q'))) save(true); };
  $('#copyprev').onclick = async () => {
    const pv = await api('GET', `/api/schedule/${S.loc}?week=${addDays(schWeek, -7)}`);
    pv.days.forEach((d, i) => {
      const date = addDays(schWeek, i);
      for (const sl of slots) {
        const c = $(`.cell[data-date="${date}"][data-slot="${sl}"]`, el); if (!c || $('.who', c).disabled) continue;
        const src = d.cells[sl];
        $('.who', c).value = src && src.plan_user_id ? String(src.plan_user_id) : '';
        if (sl !== 'dl') { const [ds, de] = DEF(date, sl); const s0 = src && src.plan_start != null ? src.plan_start : ds, e0 = src && src.plan_end != null ? src.plan_end : de; $('.st', c).value = hm(s0); $('.en', c).value = hm(e0); $('.times', c).style.display = (s0 !== ds || e0 !== de) ? '' : 'none'; }
      }
    });
    dupCheck(); toast(t('copied_check'));
  };
  $$('[data-fix]', el).forEach(b => b.onclick = () => fixShiftModal(v, Number(b.dataset.fix), () => pageSchedule(el)));
  $$('[data-split]', el).forEach(b => b.onclick = () => splitModal(v, Number(b.dataset.split), () => pageSchedule(el)));
  $$('[data-unsplit]', el).forEach(b => b.onclick = () => unsplit(Number(b.dataset.unsplit), () => pageSchedule(el)));
  $$('[data-pal]', el).forEach(b => b.onclick = () => palletModal(b.dataset.pal, v, () => pageSchedule(el)));
  $('#addadj').onclick = () => adjModal(() => pageSchedule(el));
}
function bindWeekNav(el) {
  $('#wprev', el).onclick = () => { schWeek = addDays(schWeek, -7); pageSchedule(el); };
  $('#wnext', el).onclick = () => { schWeek = addDays(schWeek, 7); pageSchedule(el); };
  $('#wnow', el).onclick = () => { schWeek = weekStart(today()); pageSchedule(el); };
}
function fixShiftModal(v, id, done, workers = S.workers) {
  let c; v.days.forEach(d => Object.values(d.cells).forEach(x => { if (x.id === id) c = x; }));
  const b = modal(`<h2>${t('fact_correction')}</h2><p class="mute small">${t('fact_help')}</p><p><b>${shiftText({ ...c, name: c.name })}</b></p>
    <label class="f"><span>${t('worker')}</span><select id="fu">${workers.map(u => `<option value="${u.id}" ${u.id === c.user_id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
    <div class="row"><label class="f grow"><span>${t('start')}</span><input type="time" id="fs" value="${hm(c.start)}"></label><label class="f grow"><span>${t('end')}</span><input type="time" id="fe" value="${hm(c.end)}"></label></div>
    <label class="f"><input type="checkbox" id="fn" checked> ${t('move_neighbour')}</label>
    <label class="f"><input type="checkbox" id="fc" ${c.cancelled ? 'checked' : ''}> ${t('noshow_cancel')}</label>
    <label class="f"><span>${t('comment_required')}</span><textarea id="fcm"></textarea></label><div id="ferr"></div>
    <div class="row end"><button onclick="closeModal()">${t('cancel')}</button><button class="pri" id="fok">${t('save')}</button></div>`);
  $('#fok', b).onclick = async () => {
    try { await api('POST', `/api/shifts/${id}/correct`, { user_id: $('#fu', b).value, start: $('#fs', b).value, end: $('#fe', b).value, cancelled: $('#fc', b).checked, moveNeighbour: $('#fn', b).checked, comment: $('#fcm', b).value }); closeModal(); toast(t('saved')); done(); }
    catch (e) { $('#ferr', b).innerHTML = errBox(e); }
  };
}
function palletModal(date, v, done, workers = S.workers, locId = S.loc) {
  const d = v.days.find(x => x.date === date);
  const cur = d.delivery || {}; const who = (d.cells.dl && d.cells.dl.user_id) || cur.user_id;
  const b = modal(`<h2>📦 ${t('delivery')} ${ddmm(date)}</h2>
    <label class="f"><span>${t('worker')}</span><select id="pu">${workers.map(u => `<option value="${u.id}" ${u.id === who ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
    <label class="f"><span>${t('pallets_count')}</span><input type="number" step="0.5" min="0" id="pp" value="${cur.pallets ?? 1}"></label><p class="small mute">${t('pallet_formula')}</p>
    ${cur.photos && cur.photos.length ? `<div class="small mute">${t('pal_photos')}:</div><div class="tk-phs">${dPhotoThumbs(cur.photos)}</div>` : ''}<div id="ppick" style="margin:6px 0"></div><div id="perr"></div>
    <div class="row end"><button onclick="closeModal()">${t('cancel')}</button><button class="pri" id="pok">${t('save')}</button></div>`);
  const ppick = photoPicker($('#ppick', b), { camera: true }); bindPhotoView(b);
  $('#pok', b).onclick = async () => { try { const photos = await ppick.get(); await api('POST', '/api/deliveries', { location_id: locId, date, user_id: $('#pu', b).value, pallets: Number($('#pp', b).value), photos }); closeModal(); toast(t('saved')); done(); } catch (e) { $('#perr', b).innerHTML = errBox(e); } };
}
function adjModal(done, preset = {}) {
  const b = modal(`<h2>${t('add_extra_admin')}</h2>
    <label class="f"><span>${t('kind')}</span><select id="ak"><option value="extra">${t('kind_extra')}</option><option value="training" ${preset.kind === 'training' ? 'selected' : ''}>${t('kind_training')}</option></select></label>
    <label class="f"><span>${t('worker')}</span><select id="au">${S.workers.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></label>
    <label class="f"><span>${t('date')}</span><input type="date" id="ad" value="${today()}"></label>
    <label class="f"><span>${t('minutes')}</span><input type="number" id="am" step="5" value="20"><small class="mute">${t('adj_minus_hint')}</small></label>
    <label class="f"><span>${t('comment_required')}</span><textarea id="ac"></textarea></label><div id="aerr"></div>
    <div class="row end"><button onclick="closeModal()">${t('cancel')}</button><button class="pri" id="aok">${t('save')}</button></div>`);
  $('#aok', b).onclick = async () => { try { await api('POST', '/api/adjustments', { location_id: S.loc, kind: $('#ak', b).value, user_id: $('#au', b).value, date: $('#ad', b).value, minutes: Number($('#am', b).value), comment: $('#ac', b).value }); closeModal(); toast(t('saved')); done && done(); } catch (e) { $('#aerr', b).innerHTML = errBox(e); } };
}

// ---------------- MY HOURS ----------------
let hoursMonth = null;
async function pageHours(el) {
  hoursMonth = hoursMonth || today().slice(0, 7);
  const h = await api('GET', `/api/my/hours?month=${hoursMonth}`);
  const T = h.totals;
  el.innerHTML = `<div class="row" style="justify-content:space-between"><h1>${t('nav_hours')}</h1><input type="month" id="hm" value="${hoursMonth}"></div>
    <div class="grid2" style="margin-bottom:12px">
      <div class="stat"><span class="mute">${t('c_sched')}</span><b>${hmShort(T.sched)}</b></div>
      <div class="stat"><span class="mute">${t('c_extra')}</span><b>${hmShort(T.extra)}</b></div>
      ${T.training ? `<div class="stat"><span class="mute">${t('c_training')}</span><b>${hmShort(T.training)}</b></div>` : ''}
      <div class="stat"><span class="mute">${t('c_pallets')}</span><b>${pal(T.pallets)}</b></div>
      <div class="stat" style="border-color:var(--acc)"><span class="mute">${t('c_earned')}</span><b>${zl(T.sum)}</b><span class="small mute">${t('your_rate')}: ${zl(h.rate)}/${t('h')}</span></div></div>
    <div class="tbl-wrap"><table class="t"><thead><tr><th>${t('c_date')}</th><th>${t('c_location')}</th><th>${t('c_shift_time')}</th><th>${t('c_hours')}</th><th>${t('c_extra')}</th><th>${t('c_pallets')}</th><th>${t('c_sum')}</th></tr></thead><tbody>
    ${h.rows.map(r => `<tr class="${r.dow === 6 ? 'sun' : ''}"><td>${ddmm(r.date)} ${t('dow_' + r.dow)}</td><td>${esc(r.location)}</td><td>${r.shifts.join(', ')}${r.planned.length ? `<span class="mute">${r.shifts.length ? ', ' : ''}${r.planned.join(', ')} (${t('planned')})</span>` : ''}</td>
      <td class="n">${r.sched ? hmShort(r.sched) : ''}</td><td class="n" title="${esc(r.adj.map(a => a.comment).join('; '))}">${r.extra ? '+' + hmShort(r.extra) : ''}${r.training ? ` <span class="mute">${t('kind_training')} ${hmShort(r.training)}</span>` : ''}</td><td class="n">${r.pallets ? pal(r.pallets) : ''}</td><td class="n">${r.sum ? zl(r.sum) : ''}</td></tr>`).join('')}
    ${h.rows.length ? '' : `<tr><td colspan="7" class="mute">${t('no_data')}</td></tr>`}
    <tr class="total"><td colspan="3">${t('total')}</td><td class="n">${hmShort(T.sched)}</td><td class="n">${hmShort(T.extra)}</td><td class="n">${pal(T.pallets)}</td><td class="n">${zl(T.sum)}</td></tr></tbody></table></div>
    <div id="mymoney"></div><p class="small mute">${t('auto_credit_info')}</p>`;
  $('#hm', el).onchange = e => { hoursMonth = e.target.value; pageHours(el); };
  myMoneyBlock($('#mymoney', el), hoursMonth, T.sum, h);
}

// ---------------- REQUESTS ----------------
const statusPill = s => `<span class="pill ${s}">${t('status_' + s)}</span>`;
let rqView = (() => { try { return localStorage.getItem('rqView'); } catch (e) { return null; } })() || 'all';
async function pageRequests(el) {
  const admin = isAdmin();
  let html = `<h1>${admin ? t('nav_requests_admin') : t('nav_requests')}</h1>`;
  if (admin) {
    if (rqView !== 'all' && !S.me.locations.some(l => String(l.id) === String(rqView))) rqView = 'all';
    html += `<div class="seg schtoggle" id="rqloc"><button type="button" data-lv="all" class="${rqView === 'all' ? 'on' : ''}">🗂 ${t('sched_all_locs_short')}</button>${S.me.locations.map(l => `<button type="button" data-lv="${l.id}" class="${String(l.id) === String(rqView) ? 'on' : ''}">📍 ${esc(l.name.replace(/\s*\d+[a-zA-Z]?$/, ''))}</button>`).join('')}</div>
      <div class="row"><h2 class="grow" id="wtitle">${t('nav_warnings')}</h2></div><p class="small mute" style="margin-top:-6px">${t('warnings_help')}</p><div id="wbox"><div class="loading">…</div></div>`;
  }
  html += `<div class="card"><h2 style="margin-top:0">${t('new_request')}</h2><div class="typebtns">${['extra', 'swap', 'handover', 'early', 'pallets', 'training'].map(x => `<button data-type="${x}"><b>${t('rq_' + x)}</b><br><span class="small mute">${t('rqh_' + x)}</span></button>`).join('')}</div><div id="rqform"></div></div>`;
  if (admin) { const inbox = `<div class="row"><h2 class="grow">${t('incoming_requests')}</h2><span class="seg" id="rqf"><button data-s="pending" class="on">${t('status_pending')}</button><button data-s="">${t('all')}</button></span></div><div id="inbox"></div>`; const i = html.indexOf('<div class="card"><h2 style="margin-top:0">'); html = html.slice(0, i) + inbox + html.slice(i); }
  html += `<h2>${t('my_requests')}</h2><div id="mine"></div>`;
  el.innerHTML = html;
  $$('.typebtns button', el).forEach(b => b.onclick = () => { $$('.typebtns button', el).forEach(x => x.classList.toggle('on', x === b)); requestForm($('#rqform', el), b.dataset.type, () => pageRequests(el)); });
  const pre = sessionStorage.getItem('rqType'); if (pre) { sessionStorage.removeItem('rqType'); const b = $(`.typebtns button[data-type="${pre}"]`, el); if (b) b.click(); }
  const mine = await api('GET', `/api/requests?loc=${S.loc}&mine=1`);
  $('#mine', el).innerHTML = mine.length ? `<div class="card list">${mine.map(r => `<div class="item"><div class="grow"><b>${t('rq_' + r.type)}</b> ${statusPill(r.status)} <span class="mute small">${esc(r.location)} · ${lts(r.created_at)}</span><br>${esc(r.desc)}${r.comment ? `<br><span class="mute">${esc(r.comment)}</span>` : ''}
    ${r.decided_name && r.status !== 'cancelled' ? `<br><span class="small">${t('decided_by')}: ${esc(r.decided_name)} ${lts(r.decided_at)}${r.decision_comment ? ' — ' + esc(r.decision_comment) : ''}</span>` : ''}</div>
    ${r.status === 'pending' ? `<button class="sm" data-cancel="${r.id}">${t('withdraw')}</button>` : ''}</div>`).join('')}</div>` : `<p class="mute">${t('no_data')}</p>`;
  $$('[data-cancel]', el).forEach(b => b.onclick = async () => { await api('POST', `/api/requests/${b.dataset.cancel}/cancel`); pageRequests(el); });
  if (admin) {
    const load = async status => {
      const list = await api('GET', `/api/requests?loc=${rqView}${status ? '&status=' + status : ''}`);
      const box = $('#inbox', el);
      box.innerHTML = list.length ? `<div class="card list">${list.map(r => {
        const old = r.status === 'pending' && (Date.now() - new Date(r.created_at.replace(' ', 'T') + 'Z').getTime()) > 864e5;
        return `<div class="item" data-id="${r.id}"><div class="grow">${old ? '<span class="excl">!</span>' : ''}<b>${esc(r.user_name)}</b> — ${t('rq_' + r.type)} ${statusPill(r.status)} <span class="mute small">#${r.id} · ${rqView === 'all' ? esc(r.location) + ' · ' : ''}${lts(r.created_at)}</span><br>${esc(r.desc)}${r.comment ? `<br>💬 ${esc(r.comment)}` : ''}
        ${r.status === 'pending' ? `<div class="row" style="margin-top:6px"><input class="dc grow" placeholder="${t('decision_comment_opt')}"><button class="pri sm" data-ok="${r.id}">✓ ${t('approve')}</button><button class="danger sm" data-no="${r.id}">✕ ${t('reject')}</button></div><div class="derr"></div>` : `<br><span class="small mute">${esc(r.decided_name)} ${lts(r.decided_at)} ${esc(r.decision_comment || '')}</span>`}</div></div>`;
      }).join('')}</div>` : `<p class="mute">${t('no_requests')}</p>`;
      $$('[data-ok],[data-no]', box).forEach(b => b.onclick = async () => {
        const item = b.closest('.item'); const id = b.dataset.ok || b.dataset.no;
        try { await api('POST', `/api/requests/${id}/decide`, { approve: !!b.dataset.ok, comment: $('.dc', item).value }); toast(t('saved')); load(status); }
        catch (e) { $('.derr', item).innerHTML = errBox(e); }
      });
    };
    $$('#rqf button', el).forEach(b => b.onclick = () => { $$('#rqf button', el).forEach(x => x.classList.toggle('on', x === b)); load(b.dataset.s); });
    load('pending');
    // «До перевірки» (попередження) — у цьому ж розділі
    const loadWarn = async () => {
      const list = await api('GET', `/api/warnings?loc=${rqView}`);
      $('#wtitle', el).innerHTML = `${t('nav_warnings')} ${list.length ? `<span class="badge-n">${list.length}</span>` : ''}`;
      $('#wbox', el).innerHTML = `<div class="card list">${list.map(w => `<div class="item"><span class="excl">!</span><div class="grow red"><b>${ddmm(w.date)} ${t('dow_' + dow(w.date))}</b> ${rqView === 'all' ? '· ' + esc(w.location) : ''} — ${esc(w.text)}</div><button class="sm" data-ack="${esc(w.key)}">✓ ${t('checked_ok')}</button></div>`).join('') || `<div class="okbox">✓ ${t('no_warnings')}</div>`}</div>`;
      $$('[data-ack]', $('#wbox', el)).forEach(b => b.onclick = async () => { await api('POST', '/api/warnings/ack', { key: b.dataset.ack }); loadWarn(); });
    };
    loadWarn();
    $$('#rqloc button', el).forEach(b => b.onclick = () => { rqView = b.dataset.lv; try { localStorage.setItem('rqView', rqView); } catch (e) { /* ignore */ } pageRequests(el); });
    if (sessionStorage.getItem('rqFocus') === 'warn') { sessionStorage.removeItem('rqFocus'); $('#wtitle', el).scrollIntoView(); }
  }
}
async function requestForm(box, type, done) {
  const me = S.me.user.id;
  let html = `<div style="margin-top:12px">`;
  let shifts = [];
  if (['swap', 'handover', 'early'].includes(type)) {
    shifts = (await api('GET', `/api/shifts?loc=${S.loc}`)).filter(s => s.slot !== 'dl');
    const mineS = shifts.filter(s => s.user_id === me), others = shifts.filter(s => s.user_id !== me && s.date >= addDays(today(), -3));
    if (type === 'swap') html += `<label class="f"><span>${t('shift_to_take')}</span><select id="rs">${others.map(s => `<option value="${s.id}">${esc(shiftText(s))}</option>`).join('')}</select></label>
      <label class="f"><span>${t('swap_my_shift_opt')}</span><select id="rss"><option value="">— ${t('no_swap')} —</option>${mineS.filter(s => s.date >= today()).map(s => `<option value="${s.id}">${esc(shiftText(s))}</option>`).join('')}</select></label>`;
    else html += `<label class="f"><span>${t('my_shift')}</span><select id="rs">${mineS.filter(s => s.date <= today()).reverse().concat(mineS.filter(s => s.date > today())).map(s => `<option value="${s.id}" ${s.date === today() ? 'selected' : ''}>${esc(shiftText(s))}</option>`).join('')}</select></label>`;
    if (type === 'handover') html += `<label class="f"><span>${t('worked_until')}</span><input type="time" id="rt" value="15:00"></label><p class="small mute">${t('handover_help')}</p>`;
    if (type === 'early') html += `<label class="f"><input type="checkbox" id="rn"> ${t('noshow')}</label><label class="f" id="rtl"><span>${t('left_at')}</span><input type="time" id="rt" value="12:00"></label>`;
  } else if (type === 'pallets') {
    html += `<label class="f"><span>${t('date')}</span><input type="date" id="rd" value="${today()}"></label><label class="f"><span>${t('pallets_correct')}</span><input type="number" step="0.5" min="0" id="rp" value="1"></label>`;
  } else {
    html += `<label class="f"><span>${t('date')}</span><input type="date" id="rd" value="${today()}"></label><label class="f"><span>${t('minutes')}</span><input type="number" min="1" step="5" id="rm" value="${type === 'training' ? 60 : 20}"></label>`;
  }
  html += `<label class="f"><span>${['extra', 'training'].includes(type) ? t('what_done_required') : t('comment_opt')}</span><textarea id="rc" placeholder="${type === 'extra' ? t('extra_placeholder') : ''}"></textarea></label><div id="rerr"></div>
    <button class="pri" id="rsend">${t('send_request')}</button></div>`;
  box.innerHTML = html;
  if ($('#rn', box)) $('#rn', box).onchange = e => { $('#rtl', box).style.display = e.target.checked ? 'none' : ''; };
  if ($('#rs', box) && !$('#rs', box).options.length) $('#rerr', box).innerHTML = `<div class="warnbox">${t('no_shifts_to_pick')}</div>`;
  $('#rsend', box).onclick = async () => {
    const v = id => $(id, box) ? $(id, box).value : undefined;
    const body = { location_id: S.loc, type, shift_id: v('#rs'), swap_shift_id: v('#rss') || null, time: v('#rt'), noshow: $('#rn', box) ? $('#rn', box).checked : false, date: v('#rd'), minutes: v('#rm'), pallets: v('#rp'), comment: v('#rc') };
    try { await api('POST', '/api/requests', body); toast(t('request_sent')); done(); } catch (e) { $('#rerr', box).innerHTML = errBox(e); }
  };
}

// ---------------- NOTES ----------------
async function pageNotes(el) {
  const notes = await api('GET', `/api/notes?loc=${S.loc}`);
  const admin = isAdmin();
  el.innerHTML = `<h1>${t('nav_notes')}</h1><div class="card"><label class="f"><span>${t('note_for_next')}</span><textarea id="nt" maxlength="500" placeholder="${t('note_placeholder')}"></textarea></label><button class="pri" id="ns">${t('send')}</button></div>
    <div class="card list">${notes.map(n => `<div class="item"><div class="grow ${n.resolved_at ? 'mute' : ''}"><b>${esc(n.author)}</b> <span class="small mute">${lts(n.created_at)}</span><br>${esc(n.text)}${n.resolved_at ? `<br><span class="small">✓ ${t('resolved')}: ${esc(n.resolver)} ${lts(n.resolved_at)}</span>` : ''}</div>
    ${admin && !n.resolved_at ? `<button class="sm" data-res="${n.id}">✓ ${t('mark_resolved')}</button>` : ''}</div>`).join('') || `<p class="mute">${t('no_data')}</p>`}</div>`;
  $('#ns', el).onclick = async () => { const text = $('#nt', el).value.trim(); if (!text) return; try { await api('POST', '/api/notes', { location_id: S.loc, text }); toast(t('saved')); pageNotes(el); } catch (e) { toast(e.message); } };
  $$('[data-res]', el).forEach(b => b.onclick = async () => { await api('POST', `/api/notes/${b.dataset.res}/resolve`); pageNotes(el); });
}

// ---------------- WARNINGS ----------------
async function pageWarnings(el) {
  const all = isOwner() && el.dataset.all === '1';
  const list = await api('GET', `/api/warnings?loc=${all ? 'all' : S.loc}`);
  el.innerHTML = `<div class="row"><h1 class="grow">${t('nav_warnings')}</h1>${isOwner() ? `<label><input type="checkbox" id="wall" ${all ? 'checked' : ''}> ${t('all_locations')}</label>` : ''}</div>
    <p class="small mute">${t('warnings_help')}</p>
    <div class="card list">${list.map(w => `<div class="item"><span class="excl">!</span><div class="grow red"><b>${ddmm(w.date)} ${t('dow_' + dow(w.date))}</b> ${all ? '· ' + esc(w.location) : ''} — ${esc(w.text)}</div><button class="sm" data-ack="${esc(w.key)}">✓ ${t('checked_ok')}</button></div>`).join('') || `<div class="okbox">✓ ${t('no_warnings')}</div>`}</div>`;
  if ($('#wall', el)) $('#wall', el).onchange = e => { el.dataset.all = e.target.checked ? '1' : ''; pageWarnings(el); };
  $$('[data-ack]', el).forEach(b => b.onclick = async () => { await api('POST', '/api/warnings/ack', { key: b.dataset.ack }); pageWarnings(el); });
}

// ---------------- REPORTS ----------------
const R = { type: 'payroll', mode: 'month', month: null, week: null, from: null, to: null, user: '', all: false };
const fmtCell = (c, v, row) => {
  if (v == null || v === '') return '';
  if (row && row._money && typeof v === 'number') return v.toFixed(2).replace('.', ',');
  switch (c.t) { case 'hm': case 'hmd': return typeof v === 'number' ? hmShort(v) : esc(v); case 'money': return typeof v === 'number' ? v.toFixed(2).replace('.', ',') : esc(v); case 'dec': return typeof v === 'number' ? v.toFixed(2).replace('.', ',') : esc(v); case 'pallets': return pal(v); default: return esc(v); }
};
function reportTable(s, opts = {}) {
  const num = c => ['hm', 'hmd', 'money', 'dec', 'int', 'pallets'].includes(c.t);
  let head;
  if (s.grouped) {
    let g = '<tr>'; let i = 0; const cols = s.columns;
    while (i < cols.length) { let j = i; while (cols[i].group && j + 1 < cols.length && cols[j + 1].group === cols[i].group) j++; g += `<th colspan="${j - i + 1}" style="text-align:center">${esc(cols[i].group || cols[i].l)}</th>`; i = j + 1; }
    head = g + '</tr><tr>' + cols.map(c => `<th>${esc(c.group ? c.sub : '')}</th>`).join('') + '</tr>';
  } else head = '<tr>' + s.columns.map(c => `<th>${esc(c.l)}</th>`).join('') + (opts.extraCol ? '<th></th>' : '') + '</tr>';
  const rows = s.rows.map((r, ri) => `<tr class="${r._cls || ''} ${opts.click && r._uid ? 'click' : ''}" data-ri="${ri}" ${r._uid ? `data-uid="${r._uid}"` : ''}>${s.columns.map(c => {
    if (c.ui === 'status' && opts.status) return `<td style="white-space:nowrap" class="noclick"><label><input type="checkbox" data-st="checked" data-u="${r.user_id}" ${r.checked_at ? 'checked' : ''}> ${t('st_checked')}</label> <label><input type="checkbox" data-st="paid" data-u="${r.user_id}" ${r.paid_at ? 'checked' : ''}> ${t('st_paid')}</label><div class="small mute">${esc(r.status || '')}</div></td>`;
    return `<td class="${num(c) ? 'n' : ''}">${c.bold ? '<b>' : ''}${fmtCell(c, r[c.k])}${c.bold ? '</b>' : ''}</td>`;
  }).join('')}${opts.extraCol ? `<td class="noclick">${opts.extraCol(r)}</td>` : ''}</tr>`).join('');
  const tot = s.totalRow ? `<tr class="total">${s.columns.map(c => `<td class="${num(c) ? 'n' : ''}">${fmtCell(c, s.totalRow[c.k])}</td>`).join('')}${opts.extraCol ? '<td></td>' : ''}</tr>` : '';
  const after = (s.afterRows || []).map(r => `<tr class="bold">${s.columns.map(c => `<td class="${num(c) ? 'n' : ''}">${fmtCell(c, r[c.k], r)}</td>`).join('')}</tr>`).join('');
  return `<div class="tbl-wrap"><table class="t"><thead>${head}</thead><tbody>${rows || `<tr><td colspan="${s.columns.length}" class="mute">${t('no_data')}</td></tr>`}${tot}${after}</tbody></table></div>`;
}
const REPORTS = ['payroll', 'daily', 'weekly', 'availcheck', 'deliveries', 'extra', 'money', 'requests', 'warnings', 'summary', 'compare'];
async function pageReports(el) {
  R.month = R.month || today().slice(0, 7); R.week = R.week || weekStart(today());
  if (!R.from) { [R.from, R.to] = monthRange(R.month); }
  el.innerHTML = `<h1>${t('nav_reports')}</h1><div class="card"><div class="row">
    <select id="rt">${REPORTS.filter(r => r !== 'summary' || isOwner()).map(r => `<option value="${r}" ${R.type === r ? 'selected' : ''}>${t('r_' + r)}</option>`).join('')}</select>
    <span class="seg" id="rmode"><button data-m="week" class="${R.mode === 'week' ? 'on' : ''}">${t('week')}</button><button data-m="month" class="${R.mode === 'month' ? 'on' : ''}">${t('month')}</button><button data-m="custom" class="${R.mode === 'custom' ? 'on' : ''}">${t('custom_dates')}</button></span>
    <span id="rper"></span>
    <select id="ru"><option value="">${t('all_workers')}</option>${S.workers.map(u => `<option value="${u.id}" ${String(R.user) === String(u.id) ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
    ${isOwner() ? `<label><input type="checkbox" id="rall" ${R.all ? 'checked' : ''}> ${t('all_locations')}</label>` : ''}
    </div><div class="row" style="margin-top:10px"><button id="xpdf">⬇ PDF</button><button id="xxlsx">⬇ XLSX</button><button id="xods">⬇ ODS</button><span class="small mute">${t('export_help')}</span></div></div><div id="rout" class="rep"><div class="loading">…</div></div>`;
  const per = $('#rper', el);
  const drawPer = () => {
    if (R.mode === 'month') per.innerHTML = `<input type="month" id="pm" value="${R.month}">`;
    else if (R.mode === 'week') per.innerHTML = `<button id="pw1" class="sm">‹</button> <input type="date" id="pw" value="${R.week}"> <button id="pw2" class="sm">›</button>`;
    else per.innerHTML = `<input type="date" id="pf" value="${R.from}"> – <input type="date" id="pt" value="${R.to}">`;
    if ($('#pm', per)) $('#pm', per).onchange = e => { R.month = e.target.value; [R.from, R.to] = monthRange(R.month); load(); };
    if ($('#pw', per)) { const setW = w => { R.week = weekStart(w); R.from = R.week; R.to = addDays(R.week, 6); drawPer(); load(); }; $('#pw', per).onchange = e => setW(e.target.value); $('#pw1', per).onclick = () => setW(addDays(R.week, -7)); $('#pw2', per).onclick = () => setW(addDays(R.week, 7)); }
    if ($('#pf', per)) { $('#pf', per).onchange = e => { R.from = e.target.value; load(); }; $('#pt', per).onchange = e => { R.to = e.target.value; load(); }; }
  };
  $$('#rmode button', el).forEach(b => b.onclick = () => {
    R.mode = b.dataset.m; $$('#rmode button', el).forEach(x => x.classList.toggle('on', x === b));
    if (R.mode === 'month') [R.from, R.to] = monthRange(R.month); if (R.mode === 'week') { R.from = R.week; R.to = addDays(R.week, 6); }
    drawPer(); load();
  });
  $('#rt', el).onchange = e => { R.type = e.target.value; if (R.type === 'weekly' && R.mode !== 'week') { R.mode = 'week'; R.from = R.week; R.to = addDays(R.week, 6); pageReports(el); return; } load(); };
  $('#ru', el).onchange = e => { R.user = e.target.value; load(); };
  if ($('#rall', el)) $('#rall', el).onchange = e => { R.all = e.target.checked; load(); };
  const qs = () => `loc=${R.all ? 'all' : S.loc}&from=${R.from}&to=${R.to}${R.user ? '&user=' + R.user : ''}`;
  $('#xpdf', el).onclick = () => { location.href = `/api/export/${R.type}?${qs()}&format=pdf`; };
  $('#xxlsx', el).onclick = () => { location.href = `/api/export/${R.type}?${qs()}&format=xlsx`; };
  $('#xods', el).onclick = () => { location.href = `/api/export/${R.type}?${qs()}&format=ods`; };
  const load = async () => {
    const out = $('#rout', el); out.innerHTML = '<div class="loading">…</div>';
    try {
      const rep = await api('GET', `/api/reports/${R.type}?${qs()}`);
      out.innerHTML = `<p class="mute small">${esc(rep.locations)} · ${rep.from} — ${rep.to}</p>` + rep.sections.map((s, si) => `${s.title ? `<h2>${esc(s.title)}</h2>` : ''}<div data-si="${si}">${reportTable(s, {
        click: rep.clickable, status: R.type === 'payroll' && s.location_id,
        extraCol: s.ackable ? r => `<button class="sm" data-ack="${esc(r.key)}">✓ ${t('checked_ok')}</button>` : s.deletable ? r => `<button class="sm danger" data-del="${r.id}" data-dk="${s.deletable}">✕</button>` : null,
      })}</div>`).join('');
      $$('tr.click', out).forEach(tr => tr.onclick = e => { if (e.target.closest('.noclick')) return; detailModal(Number(tr.dataset.uid)); });
      $$('[data-st]', out).forEach(cb => cb.onchange = async () => {
        const si = cb.closest('[data-si]').dataset.si; const s = rep.sections[si];
        await api('POST', '/api/payroll-status', { location_id: s.location_id, user_id: Number(cb.dataset.u), month: s.month, field: cb.dataset.st, value: cb.checked }); toast(t('saved'));
      });
      $$('[data-ack]', out).forEach(b => b.onclick = async () => { await api('POST', '/api/warnings/ack', { key: b.dataset.ack }); load(); });
      $$('[data-del]', out).forEach(b => b.onclick = async () => { if (!confirm(t('delete_q'))) return; try { await api('DELETE', b.dataset.dk === 'money' ? `/api/money/${b.dataset.del}` : `/api/adjustments/${b.dataset.del}`); load(); } catch (e) { toast(e.message); } });
      if (R.type === 'payroll') out.insertAdjacentHTML('beforeend', `<p class="small mute">${t('payroll_help')}</p>`);
    } catch (e) { out.innerHTML = errBox(e); }
  };
  drawPer(); load();
  async function detailModal(uid) {
    const rep = await api('GET', `/api/reports/detail?${qs().replace(/&user=\d+/, '')}&user=${uid}`);
    const b = modal(`<h2>${esc(rep.title)}</h2>${rep.sections.map(s => `<p class="mute small">${esc(s.title)}</p>${reportTable(s)}`).join('')}
      <div class="row" style="margin-top:10px"><a class="small" href="/api/export/detail?${qs().replace(/&user=\d+/, '')}&user=${uid}&format=pdf">⬇ PDF</a> <a class="small" href="/api/export/detail?${qs().replace(/&user=\d+/, '')}&user=${uid}&format=xlsx">⬇ XLSX</a></div>`, true);
  }
}

// ---------------- WORKERS ----------------
async function pageWorkers(el) {
  const users = await api('GET', '/api/users');
  const locs = S.me.locations;
  const rates = S.me.can_rates;
  const adminLocs = locs.filter(l => l.is_admin);
  el.innerHTML = `<div class="row"><h1 class="grow">${t('nav_workers')}</h1><button class="pri" id="uadd">+ ${t('add_worker')}</button></div>
    <div class="tbl-wrap"><table class="t"><thead><tr><th>${t('name')}</th><th>${t('login')}</th><th>${t('c_locations')}</th>${rates ? `<th>${t('c_rate')}</th><th>${t('c_trate')}</th>` : ''}<th>Telegram</th><th></th></tr></thead><tbody>
    ${users.map(u => `<tr><td><b>${esc(u.name)}</b>${['admin', 'owner'].includes(u.role) ? ` <span class="pill pub">${t('admin')}</span>` : ''}</td><td>${esc(u.login)}</td><td>${u.locations.map(id => esc((locs.find(l => l.id === id) || {}).name || '#' + id)).join(', ')}</td>
      ${rates ? `<td class="n">${u.rate != null ? zl(u.rate) : ''}</td><td class="n">${u.training_rate != null ? zl(u.training_rate) : ''}</td>` : ''}<td>${u.tg_linked ? '✓' : '—'}</td><td><button class="sm" data-edit="${u.id}">✎</button></td></tr>`).join('')}
    </tbody></table></div><p class="small mute">${t('workers_help')}</p><div id="udeleted"></div><div id="rrbox"></div>`;
  if (isOwner()) rateRulesCard($('#rrbox', el)).catch(() => {});
  // видалені працівники — можна повернути
  api('GET', '/api/users/deleted').then(list => {
    if (!list.length) return;
    $('#udeleted', el).innerHTML = `<details class="card"><summary><b>🗑 ${t('ud_list', { n: list.length })}</b> <span class="small mute">— ${t('ud_list_help')}</span></summary>
      <div class="list" style="margin-top:8px">${list.map(u => `<div class="item"><div class="grow"><b>${esc(u.name)}</b> <span class="small mute">${esc(u.login)} · ${u.deleted_name ? t('ud_deleted_at', { name: esc(u.deleted_name), at: lts(u.deleted_at) }) : t('ud_was_inactive')}</span></div><button class="sm pri" data-rest="${u.id}">↩ ${t('ud_restore')}</button><button class="sm danger" data-purge="${u.id}" title="${t('ud_purge_help')}">🗑 ${t('ud_purge')}</button></div>`).join('')}</div></details>`;
    $$('[data-purge]', el).forEach(btn => btn.onclick = async () => {
      const u = list.find(x => x.id === Number(btn.dataset.purge));
      if (!confirm(t('ud_purge_q', { name: u.name }))) return;
      try { await api('POST', `/api/users/${u.id}/purge`); toast(t('ud_purged', { name: u.name })); pageWorkers(el); } catch (e) { toast(e.message); }
    });
    $$('[data-rest]', el).forEach(btn => btn.onclick = () => {
      const u = list.find(x => x.id === Number(btn.dataset.rest));
      const m = modal(`<h2>↩ ${t('ud_restore')}: ${esc(u.name)}</h2><p class="small mute">${t('ud_restore_help')}</p>
        <label class="f"><span>${t('login')}</span><input id="rl" autocapitalize="none" autocomplete="off" value="${esc(u.login)}">${u.login_free ? '' : `<span class="small red">${t('ud_login_busy')}</span>`}</label>
        <label class="f"><span>${t('password')}</span><input id="rp" type="text" autocomplete="new-password" placeholder="${t('ud_new_password')}"></label>
        <div class="f"><span class="mute small">${t('c_locations')}</span><br>${S.me.locations.map(l => `<label style="margin-right:12px"><input type="checkbox" class="rlc" value="${l.id}" ${u.locations.includes(l.id) ? 'checked' : ''}> ${esc(l.name)}</label>`).join('')}</div>
        <div id="rerr2"></div><div class="row end"><button onclick="closeModal()">${t('cancel')}</button><button class="pri" id="rok">↩ ${t('ud_restore')}</button></div>`);
      $('#rok', m).onclick = async () => {
        try { await api('POST', `/api/users/${u.id}/restore`, { login: $('#rl', m).value, password: $('#rp', m).value, locations: $$('.rlc', m).filter(x => x.checked).map(x => Number(x.value)) }); closeModal(); toast(t('ud_restored', { name: u.name })); await loadWorkers(); pageWorkers(el); }
        catch (e) { $('#rerr2', m).innerHTML = errBox(e); }
      };
    });
  }).catch(() => {});
  const edit = u => {
    const isNew = !u; u = u || { active: 1, locations: [S.loc], rate: 32.3, training_rate: 20 };
    const b = modal(`<h2>${isNew ? t('add_worker') : esc(u.name)}</h2>
      <label class="f"><span>${t('name')}</span><input id="un" value="${esc(u.name || '')}"></label>
      <label class="f"><span>${t('login')}</span><input id="ul" autocapitalize="none" autocomplete="off" value="${esc(u.login || '')}">${isNew ? '' : `<span class="small mute">${t('login_change_help')}</span>`}</label>
      <label class="f"><span>${isNew ? t('password') : t('new_password_opt')}</span><input id="up" type="text" autocomplete="new-password"></label>
      <div class="f"><span class="mute small">${t('c_locations')}</span><br>${adminLocs.map(l => `<label style="margin-right:12px"><input type="checkbox" class="ulc" value="${l.id}" ${u.locations.includes(l.id) ? 'checked' : ''}> ${esc(l.name)}</label>`).join('')}</div>
      ${rates ? `<div class="row"><label class="f grow"><span>${t('c_rate')} (zł/${t('h')})</span><input id="ur" type="number" step="0.1" value="${u.rate ?? ''}"></label><label class="f grow"><span>${t('c_trate')} (zł/${t('h')})</span><input id="utr" type="number" step="0.1" value="${u.training_rate ?? ''}"></label></div>${!isNew ? `<label class="f"><span>${t('rate_from')}</span><input id="urf" type="date"><span class="small mute">${t('rate_from_help')}</span></label>` : ''}` : ''}
      ${isOwner() && u.id !== S.me.user.id ? `<label class="f"><input type="checkbox" id="urole" ${['admin', 'owner'].includes(u.role) ? 'checked' : ''}> ${t('is_admin_role')} <span class="small mute">(${t('is_admin_help')})</span></label>` : ''}
      <div id="uerr"></div><div class="row end">${!isNew && u.id !== S.me.user.id ? `<button class="danger" id="udel" style="margin-right:auto">🗑 ${t('ud_delete')}</button>` : ''}<button onclick="closeModal()">${t('cancel')}</button><button class="pri" id="uok">${t('save')}</button></div>`);
    if ($('#udel', b)) $('#udel', b).onclick = async () => {
      if (!confirm(t('ud_confirm', { name: u.name }))) return;
      try {
        const r = await api('DELETE', `/api/users/${u.id}`); closeModal(); await loadWorkers(); pageWorkers(el);
        if (r.future && r.future.length) alert(t('ud_future', { name: u.name, n: r.future.length }) + '\n\n' + r.future.slice(0, 15).map(s => `• ${ddmm(s.date)} ${t('dow_' + dow(s.date))} · ${s.loc} · ${slotName(s.slot)}`).join('\n'));
        else toast(t('ud_done', { name: u.name }));
      } catch (e) { $('#uerr', b).innerHTML = errBox(e); }
    };
    $('#uok', b).onclick = async () => {
      const body = { name: $('#un', b).value, password: $('#up', b).value || undefined, locations: $$('.ulc', b).filter(x => x.checked).map(x => Number(x.value)) };
      if (rates) { body.rate = Number($('#ur', b).value); body.training_rate = Number($('#utr', b).value); if ($('#urf', b) && $('#urf', b).value) body.rate_from = $('#urf', b).value; }
      if ($('#urole', b)) body.role = $('#urole', b).checked ? 'admin' : 'user';
      if ($('#ua', b)) body.active = $('#ua', b).checked;
      body.login = $('#ul', b).value;
      try { if (isNew) { await api('POST', '/api/users', body); } else await api('PUT', `/api/users/${u.id}`, body); closeModal(); toast(t('saved')); await loadWorkers(); pageWorkers(el); }
      catch (e) { $('#uerr', b).innerHTML = errBox(e); }
    };
  };
  $('#uadd', el).onclick = () => edit(null);
  $$('[data-edit]', el).forEach(b => b.onclick = () => edit(users.find(u => u.id === Number(b.dataset.edit))));
}

// ---------------- LOCATIONS (owner) ----------------
async function pageLocations(el) {
  const [locs, users] = await Promise.all([api('GET', '/api/locations'), api('GET', '/api/users')]);
  const opts = (sel) => `<option value="">—</option>` + users.filter(u => u.active).map(u => `<option value="${u.id}" ${u.id === sel ? 'selected' : ''}>${esc(u.name)}</option>`).join('');
  el.innerHTML = `<div class="row"><h1 class="grow">${t('nav_locations')}</h1><button class="pri" id="ladd">+ ${t('add_location')}</button></div>
    <div class="card list">${locs.map(l => `<div class="item"><div class="grow"><b>${esc(l.name)}</b> ${l.active ? '' : `<span class="pill">${t('inactive')}</span>`}<br><span class="small">${t('admin')}: ${esc(l.admin_name || '—')}${l.deputy_name ? ` · ${t('deputy')}: ${esc(l.deputy_name)}` : ''} · ${t('restock_col')}: ${l.has_restock ? '✓' : '—'}</span></div><button class="sm" data-e="${l.id}">✎</button></div>`).join('')}</div>
    <p class="small mute">${t('locations_help')}</p>`;
  const edit = l => {
    const isNew = !l; l = l || { name: '', active: 1, has_restock: 0 };
    const b = modal(`<h2>${isNew ? t('add_location') : esc(l.name)}</h2>
      <label class="f"><span>${t('name')}</span><input id="ln" value="${esc(l.name)}"></label>
      <label class="f"><span>${t('admin')}</span><select id="la">${opts(l.admin_id)}</select></label>
      <label class="f"><span>${t('deputy')} <span class="small">(${t('deputy_help')})</span></span><select id="ld">${opts(l.deputy_id)}</select></label>
      <label class="f"><input type="checkbox" id="lr" ${l.has_restock ? 'checked' : ''}> ${t('restock_col')}</label>
      ${!isNew ? `<label class="f"><input type="checkbox" id="lac" ${l.active ? 'checked' : ''}> ${t('active')}</label>` : ''}
      <div id="lerr"></div><div class="row end"><button onclick="closeModal()">${t('cancel')}</button><button class="pri" id="lok">${t('save')}</button></div>`);
    $('#lok', b).onclick = async () => {
      const body = { name: $('#ln', b).value, admin_id: $('#la', b).value || null, deputy_id: $('#ld', b).value || null, has_restock: $('#lr', b).checked, active: $('#lac', b) ? $('#lac', b).checked : true };
      try { if (isNew) await api('POST', '/api/locations', body); else await api('PUT', `/api/locations/${l.id}`, body); closeModal(); await refreshMe(); pageLocations(el); } catch (e) { $('#lerr', b).innerHTML = errBox(e); }
    };
  };
  $('#ladd', el).onclick = () => edit(null);
  $$('[data-e]', el).forEach(b => b.onclick = () => edit(locs.find(l => l.id === Number(b.dataset.e))));
}

// ---------------- MONTHS ----------------
/** Бюджет і закриття місяця — одна вкладка: зверху бюджет локації, знизу закриття місяців цієї ж локації. */
async function pageMonths(el) {
  el.innerHTML = '<div id="bgpart"></div><div id="mpart" style="margin-top:18px"></div>';
  await pageBudget($('#bgpart', el)); // разом із бюджетом малює й закриття для вибраної локації
  if (!$('#mpart', el).innerHTML) await monthsList($('#mpart', el), S.loc);
}
async function monthsList(el, loc) {
  const closed = await api('GET', `/api/months?loc=${loc}`);
  const months = []; let m = today().slice(0, 7);
  for (let i = 0; i < 6; i++) { months.push(m); const [y, mo] = m.split('-').map(Number); m = fd(new Date(Date.UTC(y, mo - 2, 1))).slice(0, 7); }
  el.innerHTML = `<h2>🔒 ${t('nav_months')}${S.me.locations.length > 1 ? ' — ' + esc((S.me.locations.find(l => l.id === loc) || {}).name || '') : ''}</h2><p class="small mute">${t('months_help')}</p><div class="card list">${months.map(mm => { const c = closed.find(x => x.month === mm); return `<div class="item m-item"><div class="grow"><b>${mm}</b> ${c ? `🔒 <span class="small">${t('closed_by')}: ${esc(c.closed_name)} ${lts(c.closed_at)}</span>` : `<span class="small mute">${t('open')}</span>`}</div>
    ${c ? (isOwner() ? `<button class="sm" data-re="${mm}">${t('reopen')}</button>` : '') : `<button class="sm pri" data-cl="${mm}">${t('close_month')}</button>`}</div>`; }).join('')}</div>`;
  try {
    const sums = await api('GET', `/api/budget/summaries?loc=${loc}&months=${months.join(',')}`);
    for (const s of sums) {
      const item = $(`[data-cl="${s.month}"], [data-re="${s.month}"]`, el); const row = item ? item.closest('.item') : $$('.item', el)[months.indexOf(s.month)];
      if (!row) continue;
      $('.grow', row).insertAdjacentHTML('beforeend', `<div class="small" style="margin-top:4px">💰 ${t('nav_budget')}: ${t('bg_income')} <b>${zl(s.income)}</b> · ${t('bg_expense')} <b>${zl(s.expense)}</b> (${t('bg_wages')} ${zl(s.wages)}) · ${t('bg_rest_short')} <b class="${s.rest < 0 ? 'red' : 'green'}">${zl(s.rest)}</b> ${s.closed ? '🔒' : ''} <a href="#/months" onclick="bgMonth='${s.month}';route();return false">${t('bg_open')}</a></div>`);
      if (!s.closed) row.insertAdjacentHTML('beforeend', `<button class="sm" data-svb="${s.month}" title="${t('bg_save_help')}">💾 ${t('bg_save')}</button><button class="sm" data-clall="${s.month}" title="${t('bg_close_all_help')}">🔒 ${t('bg_close_all')}</button>`);
    }
    $$('[data-clall]', el).forEach(b => b.onclick = async () => { if (!confirm(t('bg_close_all_q', { m: b.dataset.clall }))) return; await api('POST', '/api/months/close-with-budget', { location_id: loc, month: b.dataset.clall }); toast(t('saved')); route(); });
    $$('[data-svb]', el).forEach(b => b.onclick = async () => { try { await api('POST', '/api/budget/save', { location_id: loc, month: b.dataset.svb }); toast(t('bg_saved_ok')); } catch (e) { toast(e.message); } });
  } catch (e) { /* бюджет недоступний — сторінка працює як раніше */ }
  $$('[data-cl]', el).forEach(b => b.onclick = async () => { if (!confirm(t('close_month_q', { m: b.dataset.cl }))) return; await api('POST', '/api/months/close', { location_id: loc, month: b.dataset.cl }); route(); });
  $$('[data-re]', el).forEach(b => b.onclick = async () => { await api('POST', '/api/months/reopen', { location_id: loc, month: b.dataset.re }); route(); });
}

// ---------------- AUDIT ----------------
async function pageAudit(el) {
  const rows = await api('GET', `/api/audit?loc=${S.loc}`);
  const fmtD = d => { try { const o = JSON.parse(d); return Object.entries(o).map(([k, v]) => `<b>${esc(k)}</b>: ${esc(typeof v === 'object' ? JSON.stringify(v) : v)}`).join(' · '); } catch (_) { return esc(d); } };
  el.innerHTML = `<h1>${t('nav_audit')}</h1><div class="tbl-wrap"><table class="t"><thead><tr><th>${t('when')}</th><th>${t('who')}</th><th>${t('action')}</th><th>${t('c_details')}</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td style="white-space:nowrap">${lts(r.at)}</td><td>${esc(r.user_name || '')}</td><td>${esc(t('a_' + r.action))}</td><td class="small" style="overflow-wrap:anywhere">${fmtD(r.details)}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---------------- SETTINGS ----------------
// ---------------- ДОКУМЕНТИ ПРАЦІВНИКА (для аудиту) ----------------
const DOC_KINDS = ['lotto', 'sanepid', 'spozywcza'];
const docState = vu => { if (!vu) return ''; const d = today(); if (vu < d) return 'expired'; if (vu <= addDays(d, 30)) return 'soon'; return 'ok'; };
const docDate = vu => vu ? `<span class="doc-vu doc-${docState(vu)}">${t('doc_valid_until')} ${ddmm(vu)}.${vu.slice(0, 4)}${docState(vu) === 'expired' ? ' · ' + t('doc_expired') : docState(vu) === 'soon' ? ' · ' + t('doc_soon') : ''}</span>` : '';
/** Документи однієї людини: перегляд, додавання файлів, дата «дійсний до», логін Spożywcza Pro. */
async function docsPanel(box, uid) {
  const r = await api('GET', `/api/docs/${uid}`);
  const reload = () => docsPanel(box, uid);
  box.innerHTML = r.kinds.map(k => `<div class="card doc-card" data-kind="${k.kind}">
      <div class="row"><h2 class="grow" style="margin:0">${t('doc_' + k.kind)}</h2>${docDate(k.info.valid_until)}</div>
      <p class="small mute" style="margin:4px 0 8px">${t('doc_' + k.kind + '_help')}</p>
      ${k.kind === 'spozywcza' ? `<label class="f"><span>${t('doc_login')}</span><input class="dlogin" maxlength="120" autocomplete="off" value="${esc(k.info.login || '')}" placeholder="${t('doc_login_ph')}"></label>` : ''}
      <div class="doc-files">${k.files.map(f => `<div class="doc-file">${/^image\//.test(f.mime) ? `<img src="/api/docs/file/${f.id}" data-docimg="${f.id}" alt="">` : `<a class="doc-pdf" href="/api/docs/file/${f.id}" target="_blank" rel="noopener">📄</a>`}
          <a class="small doc-name" href="/api/docs/file/${f.id}" target="_blank" rel="noopener">${esc(f.name || '')}</a><span class="small mute">${lts(f.created_at)}</span>
          <button type="button" class="sm" data-docdel="${f.id}" title="${t('delete')}">✕</button></div>`).join('') || `<p class="small mute">${t('doc_none')}</p>`}</div>
      <div class="row" style="margin-top:8px;flex-wrap:wrap;gap:8px">
        <label class="tk-ph-add">＋ ${t('doc_add')}<input type="file" class="dfile" accept="image/*,application/pdf" multiple style="display:none"></label>
        ${k.kind !== 'spozywcza' ? `<label class="small">${t('doc_valid_until')} <input type="date" class="dvu" value="${k.info.valid_until || ''}"></label>` : ''}
        <span class="grow"></span><button type="button" class="pri sm dsave">${t('save')}</button></div><div class="derr"></div></div>`).join('')
    + `<p class="small mute">🔒 ${t('doc_privacy')}</p>`;
  $$('img[data-docimg]', box).forEach(img => img.onclick = () => window.open(img.src, '_blank'));
  $$('[data-docdel]', box).forEach(b => b.onclick = async () => { if (!confirm(t('delete_q'))) return; try { await api('DELETE', `/api/docs/file/${b.dataset.docdel}`); toast(t('saved')); reload(); } catch (e) { toast(e.message); } });
  $$('.doc-card', box).forEach(card => {
    const kind = card.dataset.kind; const k = r.kinds.find(x => x.kind === kind);
    $('.dfile', card).onchange = async e => {
      const files = [...e.target.files]; e.target.value = '';
      try {
        for (const f of files) {
          let mime = f.type || '', data;
          if (/^image\//.test(mime) && !/heic|heif/.test(mime)) { const c = await compressPhoto(f, 2000, 0.85); mime = c.mime; data = c.data; }
          else data = await new Promise((ok, bad) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.onerror = () => bad(new Error(t('err_doc_type'))); fr.readAsDataURL(f); });
          await api('POST', `/api/docs/${uid}/file`, { kind, name: f.name, mime, data });
        }
        toast(t('saved')); reload();
      } catch (er) { $('.derr', card).innerHTML = errBox(er); }
    };
    $('.dsave', card).onclick = async () => {
      try { await api('PUT', `/api/docs/${uid}/info`, { kind, valid_until: $('.dvu', card) ? $('.dvu', card).value : k.info.valid_until, login: $('.dlogin', card) ? $('.dlogin', card).value : k.info.login, note: k.info.note }); toast(t('saved')); reload(); }
      catch (er) { $('.derr', card).innerHTML = errBox(er); }
    };
  });
}
async function pageMyDocs(el) {
  el.innerHTML = `<h1>${t('nav_mydocs')}</h1><p class="small mute">${t('doc_intro')}</p><div id="docsbox"><div class="loading">…</div></div>`;
  await docsPanel($('#docsbox', el), S.me.user.id);
}
async function pageDocs(el) {
  const list = await api('GET', '/api/docs-summary');
  const cell = (x, kind) => { const st = docState(x.valid_until); const has = kind === 'spozywcza' ? x.login || x.files : x.files;
    return `<td class="doc-c ${st === 'expired' ? 'doc-c-bad' : !has ? 'doc-c-none' : st === 'soon' ? 'doc-c-soon' : 'doc-c-ok'}">${has ? '✓' : '—'}${kind === 'spozywcza' && x.login ? ` <span class="small">${t('doc_login_short')}</span>` : ''}${x.files && kind !== 'spozywcza' ? ` <span class="small mute">(${x.files})</span>` : ''}${x.valid_until ? `<div class="small">${t('doc_until_short')} ${ddmm(x.valid_until)}.${x.valid_until.slice(2, 4)}</div>` : ''}</td>`; };
  el.innerHTML = `<h1>${t('nav_docs')}</h1><p class="small mute">${t('doc_admin_intro')}</p>
    <div class="card" style="overflow-x:auto"><table class="doc-tbl"><thead><tr><th>${t('worker')}</th>${DOC_KINDS.map(k => `<th>${t('doc_' + k + '_short')}</th>`).join('')}</tr></thead>
    <tbody>${list.map(u => `<tr data-u="${u.id}"><td><a href="#" class="docu">${esc(u.name)}</a></td>${DOC_KINDS.map(k => cell(u.kinds[k], k)).join('')}</tr>`).join('')}</tbody></table></div>`;
  $$('tr[data-u]', el).forEach(tr => tr.onclick = async e => {
    e.preventDefault(); const u = list.find(x => x.id === Number(tr.dataset.u));
    const m = modal(`<h2>${t('nav_docs')}: ${esc(u.name)}</h2><div id="docsm"><div class="loading">…</div></div>`, true);
    await docsPanel($('#docsm', m), u.id);
    $('#modal .modal-x').onclick = () => { closeModal(); $('#modal .modal-x').onclick = closeModal; pageDocs(el); };
  });
}
async function pageSettings(el) {
  const u = S.me.user;
  const cats = ['schedule', 'shift', 'decision', 'money', 'avail', 'task', 'note', 'request', 'reminder'];
  el.innerHTML = `<h1>${t('nav_settings')}</h1>
    <div class="card"><h2 style="margin-top:0">${t('language')}</h2>${langSeg()}</div>
    ${isOwner() ? '<div class="card" id="tgadmin"><div class="loading">…</div></div>' : ''}
    <div class="card"><h2 style="margin-top:0">Telegram</h2>${u.tg_linked ? `<p>✓ ${t('tg_linked')}</p><button id="tgun">${t('tg_unlink')}</button>` : `<p class="mute">${t('tg_help')}</p><button class="pri" id="tgl">${t('tg_link')}</button><div id="tgout"></div>`}
      <h2>${t('notif_settings')}</h2>${cats.map(c => `<label class="f"><input type="checkbox" class="nc" value="${c}" ${u.notify[c] === false ? '' : 'checked'}> ${t('ncat_' + c)}</label>`).join('')}
      ${isOwner() ? `<h2>${t('notif_locations')}</h2><p class="small mute">${t('notif_locations_help')}</p>${S.me.locations.map(l => { const home = l.admin_id === u.id || l.deputy_id === u.id; return `<label class="f"><input type="checkbox" class="nl" value="${l.id}" ${home ? 'checked disabled' : ((u.notify.locs || []).includes(l.id) ? 'checked' : '')}> ${esc(l.name)}${home ? ` <span class="small mute">(${t('notif_home_loc')})</span>` : ''}</label>`; }).join('')}` : ''}</div>
    <div class="card"><h2 style="margin-top:0">${t('change_password')}</h2><label class="f"><span>${t('old_password')}</span><input type="password" id="po"></label><label class="f"><span>${t('new_password')}</span><input type="password" id="pn"></label><div id="perr"></div><button id="psave">${t('save')}</button></div>
    <div class="card"><button id="lo2">${t('logout')}</button></div>`;
  bindLang(route);
  if ($('#tgl', el)) $('#tgl', el).onclick = async () => {
    const win = window.open('', '_blank');
    const r = await api('POST', '/api/me/tg-code');
    if (win) win.location = r.link; else location.href = r.link;
    $('#tgout', el).innerHTML = `<p><a class="pri" href="${r.link}" target="_blank" rel="noopener">${t('tg_open_bot')}</a></p><p class="small mute">${t('tg_after')}</p>`;
    let n = 0; const iv = setInterval(async () => { n++; const me = await api('GET', '/api/me'); if (me.user.tg_linked || n > 60) { clearInterval(iv); if (me.user.tg_linked) { S.me = me; toast(t('tg_linked')); if (location.hash.includes('settings')) pageSettings(el); } } }, 3000);
  };
  if ($('#tgadmin', el)) tgAdminCard($('#tgadmin', el));
  if ($('#tgun', el)) $('#tgun', el).onclick = async () => { await api('POST', '/api/me/tg-unlink'); await refreshMe(); pageSettings(el); };
  const saveNotify = async () => { const o = {}; $$('.nc', el).forEach(x => { if (!x.checked) o[x.value] = false; }); if ($$('.nl', el).length) o.locs = $$('.nl', el).filter(x => x.checked && !x.disabled).map(x => Number(x.value)); await api('POST', '/api/me/notify', o); await refreshMe(); toast(t('saved')); };
  $$('.nc, .nl', el).forEach(cb => cb.onchange = saveNotify);
  $('#psave', el).onclick = async () => { try { await api('POST', '/api/me/password', { old: $('#po', el).value, password: $('#pn', el).value }); toast(t('saved')); $('#po', el).value = $('#pn', el).value = ''; } catch (e) { $('#perr', el).innerHTML = errBox(e); } };
  $('#lo2', el).onclick = logout;
}

// ---------------- NOTIFICATIONS ----------------
async function pageNotifications(el) {
  const list = await api('GET', '/api/notifications');
  el.innerHTML = `<h1>${t('notifications')}</h1><div class="card list">${list.map(n => `<div class="item"><div class="grow ${n.read ? 'mute' : ''}">${n.read ? '' : '● '}<span style="white-space:pre-line">${esc(n.text)}</span><br><span class="small mute">${lts(n.created_at)}</span></div></div>`).join('') || `<p class="mute">${t('no_data')}</p>`}</div>`;
  if (list.some(n => !n.read)) { await api('POST', '/api/notifications/read'); S.me.unread = 0; const bd = $('#bell .badge'); if (bd) bd.remove(); }
}

// ---------------- ПРЕМІЇ, ШТРАФИ, МІНУСИ, АВАНСИ ----------------
const MK = ['bonus', 'fine', 'shortage', 'advance'];
const signed = e => e.kind === 'advance' ? zl(e.amount) : (e.kind === 'bonus' ? '+' : '−') + zl(e.amount);
const moneyCls = e => (e.kind === 'fine' || e.kind === 'shortage') ? 'red' : '';
async function myMoneyBlock(box, month, earned, h) {
  const m = await api('GET', `/api/my/money?month=${month}`);
  const s = m.sums; const accrued = earned + s.bonus - s.fine - s.shortage; const left = accrued - s.advance;
  // розподіл по локаціях: скільки має виплатити кожен адміністратор
  const by = {};
  const L_ = n => (by[n] = by[n] || { earned: 0, plus: 0, minus: 0, advance: 0 });
  if (h) for (const r of h.rows) L_(r.location).earned += r.sum || 0;
  for (const e of m.entries) { const x = L_(e.location); if (e.kind === 'bonus') x.plus += e.amount; else if (e.kind === 'advance') x.advance += e.amount; else x.minus += e.amount; }
  const locNames = Object.keys(by).filter(n => n && n !== 'undefined');
  const adminOf = n => ((h && h.locAdmins || []).find(l => l.location === n) || {}).admin || '';
  const perLoc = locNames.length > 1 ? `<h2>${t('ml_title')}</h2><p class="small mute" style="margin-top:-4px">${t('ml_help')}</p><div class="ml-grid">
      ${locNames.map(n => { const x = by[n]; const pm = x.plus - x.minus; const lp = x.earned + pm - x.advance; return `<div class="card ml-card"><div class="ml-head"><b>${esc(n)}</b>${adminOf(n) ? `<span class="small mute">${t('ml_pays', { name: esc(adminOf(n)) })}</span>` : ''}</div>
        <div class="ml-row"><span>${t('c_earned')}</span><span>${zl(x.earned)}</span></div>
        ${pm ? `<div class="ml-row"><span>${t('ml_plus_minus')}</span><span>${pm > 0 ? '+' : '−'}${zl(Math.abs(pm))}</span></div>` : ''}
        ${x.advance ? `<div class="ml-row"><span>${t('advances_received')}</span><span>−${zl(x.advance)}</span></div>` : ''}
        <div class="ml-row ml-total"><span>${t('left_to_pay')}</span><b class="${lp < 0 ? 'red' : ''}">${zl(lp)}</b></div></div>`; }).join('')}</div>` : '';
  box.innerHTML = perLoc + `<h2>${t('r_money')}</h2>${m.entries.length ? `<div class="card list">${m.entries.map(e => `<div class="item"><div class="grow"><b class="${moneyCls(e)}">${t('mk_' + e.kind)} ${signed(e)}</b> <span class="mute small">${ddmm(e.date)} · ${esc(e.location)}${e.method ? ' · ' + t('method_' + e.method) : ''}${e.shift ? ' · ' + slotName(e.shift) : ''}</span><br>${esc(e.comment)}<br><span class="small mute">${t('c_entered_by')}: ${esc(e.created_name)}, ${lts(e.created_at)}</span></div></div>`).join('')}</div>` : `<p class="mute">${t('no_data')}</p>`}
    <div class="card"><div class="tbl-wrap" style="border:0"><table class="t"><tbody>
      <tr><td>${t('c_earned')}</td><td class="n">${zl(earned)}</td></tr>
      <tr><td>+ ${t('c_bonus')}</td><td class="n">${zl(s.bonus)}</td></tr><tr><td>− ${t('c_fine')}</td><td class="n">${zl(s.fine)}</td></tr><tr><td>− ${t('c_shortage')}</td><td class="n">${zl(s.shortage)}</td></tr>
      <tr class="total"><td>= ${t('c_accrued')}</td><td class="n">${zl(accrued)}</td></tr>
      <tr><td>− ${t('advances_received')}</td><td class="n">${zl(s.advance)}</td></tr>
      <tr class="total"><td>= ${t('left_to_pay')}</td><td class="n ${left < 0 ? 'red' : ''}">${zl(left)}</td></tr></tbody></table></div></div>`;
}
function moneyModal(preset, done) {
  preset = preset || {};
  const kind0 = preset.kind || 'bonus';
  const b = modal(`<h2>${t('add_money')}</h2>
    <label class="f"><span>${t('kind')}</span><select id="mk">${MK.map(k => `<option value="${k}" ${k === kind0 ? 'selected' : ''}>${t('mk_' + k)} (${k === 'bonus' ? '+' : '−'})</option>`).join('')}</select></label>
    <div id="mone"><label class="f"><span>${t('worker')}</span><select id="mu">${S.workers.map(u => `<option value="${u.id}" ${u.id === preset.user_id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
      <label class="f"><span>${t('amount_zl')}</span><input type="number" id="ma" min="0.01" step="0.01"></label></div>
    <div id="msplit"><label class="f"><span>${t('shortage_total')}</span><input type="number" id="mt" min="0.01" step="0.01"></label>
      <div class="f"><span class="mute small">${t('split_between')}</span>${S.workers.map(u => `<div class="row" style="margin:4px 0"><label class="grow"><input type="checkbox" class="msu" value="${u.id}" ${u.id === preset.user_id ? 'checked' : ''}> ${esc(u.name)}</label><input type="number" class="msa" data-u="${u.id}" min="0" step="0.01" style="width:110px" placeholder="zł"></div>`).join('')}</div></div>
    <label class="f" id="mdl"><span>${t('date')}</span><input type="date" id="md" value="${preset.date || today()}"></label>
    <label class="f" id="mml"><span>${t('c_method')}</span><select id="mm"><option value="cash">${t('method_cash')}</option><option value="transfer">${t('method_transfer')}</option></select></label>
    ${preset.shift_id ? `<p class="small">${t('c_slot')}: <b>${esc(preset.shift_text || '')}</b></p>` : `<p class="small mute" id="mnoshift">${t('shortage_from_card')}</p>`}
    <label class="f"><span>${t('comment_required')}</span><textarea id="mc" placeholder="${t('money_placeholder')}"></textarea></label><div id="merr"></div>
    <div class="row end"><button onclick="closeModal()">${t('cancel')}</button><button class="pri" id="mok">${t('save')}</button></div>`);
  const sync = () => {
    const k = $('#mk', b).value;
    $('#mone', b).style.display = k === 'shortage' ? 'none' : '';
    $('#msplit', b).style.display = k === 'shortage' ? '' : 'none';
    $('#mml', b).style.display = k === 'advance' ? '' : 'none';
    $('#mdl', b).style.display = preset.shift_id ? 'none' : '';
    if ($('#mnoshift', b)) $('#mnoshift', b).style.display = k === 'shortage' ? '' : 'none';
    $('#mok', b).disabled = k === 'shortage' && !preset.shift_id;
  };
  const resplit = () => { const sel = $$('.msu', b).filter(x => x.checked); const tot = Number($('#mt', b).value) || 0; const each = sel.length ? Math.floor(tot / sel.length * 100) / 100 : 0;
    $$('.msa', b).forEach(i => { i.value = ''; }); sel.forEach((x, i) => { const inp = $(`.msa[data-u="${x.value}"]`, b); inp.value = (i === sel.length - 1 ? Math.round((tot - each * (sel.length - 1)) * 100) / 100 : each).toFixed(2); }); };
  $('#mk', b).onchange = sync; $('#mt', b).oninput = resplit; $$('.msu', b).forEach(x => x.onchange = resplit); sync();
  $('#mok', b).onclick = async () => {
    const k = $('#mk', b).value;
    const body = { location_id: S.loc, kind: k, comment: $('#mc', b).value, date: $('#md', b).value, shift_id: preset.shift_id || null, method: $('#mm', b).value };
    if (k === 'shortage') body.split = $$('.msu', b).filter(x => x.checked).map(x => ({ user_id: Number(x.value), amount: Number($(`.msa[data-u="${x.value}"]`, b).value) }));
    else { body.user_id = Number($('#mu', b).value); body.amount = Number($('#ma', b).value); }
    try { await api('POST', '/api/money', body); closeModal(); toast(t('saved')); done && done(); } catch (e) { $('#merr', b).innerHTML = errBox(e); }
  };
}
let cardDate = null;
async function pageShiftCards(el) {
  const pre = sessionStorage.getItem('cardDate'); if (pre) { cardDate = pre; sessionStorage.removeItem('cardDate'); }
  cardDate = cardDate || today();
  const d = await api('GET', `/api/shift-cards/${S.loc}?date=${cardDate}`);
  const mrow = e => `<div class="small"><b class="${moneyCls(e)}">${t('mk_' + e.kind)} ${signed(e)}</b> ${e.kind === 'advance' && e.method ? '(' + t('method_' + e.method) + ') ' : ''}— ${esc(e.comment)} <span class="mute">(${esc(e.created_name)}, ${lts(e.created_at)})</span> ${d.closed && !isOwner() ? '' : `<button class="sm danger" data-mdel="${e.id}">✕</button>`}</div>`;
  el.innerHTML = `<div class="row" style="justify-content:space-between"><h1>${t('nav_shiftcards')}: ${ddmm(cardDate)} ${t('dow_' + dow(cardDate))}${d.closed ? ' 🔒' : ''}</h1>
    <div class="row"><button id="cprev">‹</button><input type="date" id="cdate" value="${cardDate}"><button id="cnext">›</button><button id="cadd" class="pri">+ ${t('add_money')}</button></div></div>
    ${d.delivery ? `<p>📦 ${t('delivery')}: <b>${esc(d.delivery.name)}</b> — ${d.delivery.pallets != null ? pal(d.delivery.pallets) + ' ' + t('pallets_short') : '<span class="red">! ' + t('not_confirmed') + '</span>'}</p>` : ''}
    <div class="grid2">${d.cards.map(c => `<div class="card" style="${c.cancelled ? 'opacity:.6' : ''}"><div class="row"><b class="grow">${slotName(c.slot)}</b>${c.ended ? `<span class="pill approved">${t('shift_done')}</span>` : c.cancelled ? `<span class="pill rejected">${t('cancelled')}</span>` : `<span class="pill">${t('planned')}</span>`}</div>
      <div style="font-size:17px;margin:6px 0"><b>${esc(c.name)}</b> ${hm(c.start)}–${hm(c.end)}</div>
      ${c.changed ? `<div class="small chg" style="color:var(--blue)">${t('plan')}: ${esc(c.plan)}</div>` : ''}
      ${c.extra.map(a => `<div class="small">⏱ ${t('kind_' + a.kind)} +${a.minutes} ${t('min')} — ${esc(a.comment || '')} <span class="mute">(${esc(a.approved)})</span></div>`).join('')}
      ${c.pallets != null ? `<div class="small">📦 ${pal(c.pallets)} ${t('pallets_short')}</div>` : ''}
      ${c.money.map(mrow).join('')}
      ${c.notes.map(n => `<div class="small note">📝 ${esc(n.time)} ${esc(n.author)}: ${esc(n.text)}${n.resolved ? ' ✓' : ''}</div>`).join('')}
      ${d.closed && !isOwner() ? '' : `<div class="row" style="margin-top:8px"><button class="sm danger" data-short="${c.id}">− ${t('add_shortage')}</button><button class="sm" data-bonus="${c.id}">+ ${t('add_bonus')}</button></div>`}</div>`).join('') || `<p class="mute">${t('no_shifts')}</p>`}</div>`;
  const go = dd => { cardDate = dd; pageShiftCards(el); };
  $('#cprev', el).onclick = () => go(addDays(cardDate, -1)); $('#cnext', el).onclick = () => go(addDays(cardDate, 1)); $('#cdate', el).onchange = e => go(e.target.value);
  const reload = () => pageShiftCards(el);
  $('#cadd', el).onclick = () => moneyModal({ date: cardDate }, reload);
  const card = id => d.cards.find(c => c.id === Number(id));
  $$('[data-short]', el).forEach(btn => btn.onclick = () => { const c = card(btn.dataset.short); moneyModal({ kind: 'shortage', shift_id: c.id, user_id: c.user_id, shift_text: `${ddmm(cardDate)} ${slotName(c.slot)} ${hm(c.start)}–${hm(c.end)} · ${c.name}` }, reload); });
  $$('[data-bonus]', el).forEach(btn => btn.onclick = () => { const c = card(btn.dataset.bonus); moneyModal({ kind: 'bonus', user_id: c.user_id, date: cardDate }, reload); });
  $$('[data-mdel]', el).forEach(btn => btn.onclick = async () => { if (!confirm(t('delete_q'))) return; try { await api('DELETE', `/api/money/${btn.dataset.mdel}`); reload(); } catch (e) { toast(e.message); } });
}

// ---------------- ДИСПОЗИЦІЯ (доступність) ----------------
const AV_KINDS = ['all', 's1', 's2', 'rs', 'from', 'to', 'range', 'no'];
const avDesc = e => {
  if (!e) return t('av_none');
  if (e.kind === 'vac') return t('av_vac');
  if (e.kind === 'from') return t('av_btn_from').replace('…', hm(e.start));
  if (e.kind === 'to') return t('av_btn_to').replace('…', hm(e.end));
  if (e.kind === 'range') return t('av_btn_range').replace('…', hm(e.start)).replace('…', hm(e.end));
  return t('av_' + e.kind);
};
const avClass = e => !e ? 'av-none' : e.kind === 'all' ? 'av-full' : (e.kind === 'no' || e.kind === 'vac') ? 'av-no' : 'av-part';
/** Час зміни, підлаштований під доступність працівника (напр. «Можу від 17:30» → 17:30–23:00). */
function fitAvail(e, date, s, en) {
  const iv = avInterval(e, date); if (!iv) return [s, en];
  const ns = Math.max(s, iv[0]), ne = Math.min(en, iv[1]);
  return ns < ne ? [ns, ne] : [s, en];
}
/** Після вибору працівника в клітинці (комп'ютер): якщо час ще стандартний — підставити час із диспозиції. */
function autoFitCell(c, avail) {
  const sl = c.dataset.slot; if (!avail || sl === 'dl' || !$('.st', c)) return;
  const sel = $('.who', c); const uid = sel.value;
  const defOpt = [...sel.options].find(o => o.defaultSelected);
  const prev = sel.dataset.prev != null ? sel.dataset.prev : (defOpt ? defOpt.value : ''); sel.dataset.prev = uid;
  const [ds, de] = DEF(c.dataset.date, sl);
  const st = $('.st', c), en = $('.en', c);
  // заміна людини: якщо час був підставлений з доступності попередньої (напр. «від 17:30») — повернути стандартний
  if (prev && prev !== uid) {
    const pe = (avail[prev] || {})[c.dataset.date];
    if (pe && pe.kind !== 'all') { const [ps, pn] = fitAvail(pe, c.dataset.date, ds, de);
      if ((ps !== ds || pn !== de) && parseHM(st.value) === ps && parseHM(en.value) === pn) {
        if (ps !== ds) { st.value = hm(ds); st.dispatchEvent(new Event('change', { bubbles: true })); }
        if (pn !== de) { en.value = hm(de); en.dispatchEvent(new Event('change', { bubbles: true })); } } }
  }
  if (!uid) return;
  const e = (avail[uid] || {})[c.dataset.date]; if (!e || e.kind === 'all') return;
  if (parseHM(st.value) !== ds || parseHM(en.value) !== de) return; // час уже змінювали вручну
  const [ns, ne] = fitAvail(e, c.dataset.date, ds, de);
  if (ns === ds && ne === de) return;
  $('.times', c).style.display = '';
  if (ns !== ds) { st.value = hm(ns); st.dispatchEvent(new Event('change', { bubbles: true })); }
  if (ne !== de) { en.value = hm(ne); en.dispatchEvent(new Event('change', { bubbles: true })); }
  toast(t('av_autofit', { name: $('.who', c).selectedOptions[0].textContent.replace(/^\S+\s/, '').split(' — ')[0], time: `${hm(ns)}–${hm(ne)}` }));
}
function avInterval(e, date) {
  if (!e || e.kind === 'no' || e.kind === 'vac') return null;
  if (e.kind === 'all') return [0, 1440];
  if (['s1', 's2', 'rs'].includes(e.kind)) return DEF(date, e.kind);
  if (e.kind === 'from') return [e.start, 1440];
  if (e.kind === 'to') return [0, e.end];
  return [e.start, e.end];
}
/** full | partial | no | none — чи може працівник на інтервал [s, en] */
function avCoverage(e, date, s, en) {
  if (!e) return 'none';
  const iv = avInterval(e, date);
  if (!iv) return 'no';
  if (s == null || en == null) return e.kind === 'all' ? 'full' : 'partial'; // доставки: час не фіксований
  if (iv[0] <= s && iv[1] >= en) return 'full';
  if (iv[0] < en && iv[1] > s) return 'partial';
  return 'no';
}
function workerOptionsByAvail(avail, date, s, en, selected) {
  const groups = { full: [], partial: [], none: [], no: [] };
  for (const u of S.workers) { const e = (avail[u.id] || {})[date]; groups[avCoverage(e, date, s, en)].push({ u, e }); }
  const opt = ({ u, e }, g) => `<option value="${u.id}" ${u.id === selected ? 'selected' : ''}>${g === 'full' ? '✅ ' : g === 'partial' ? '🟡 ' : g === 'no' ? '⛔ ' : '▫️ '}${esc(u.name)}${g === 'partial' || g === 'no' ? ' — ' + esc(avDesc(e)) : ''}</option>`;
  return ['full', 'partial', 'none', 'no'].filter(g => groups[g].length).map(g => `<optgroup label="${t('av_g_' + g)}">${groups[g].map(x => opt(x, g)).join('')}</optgroup>`).join('');
}
function availWarnings(avail, cells) {
  const out = [];
  for (const c of cells) {
    if (!c.user_id) continue;
    const [ds, de] = DEF(c.date, c.slot);
    const s = c.slot === 'dl' ? null : (parseHM(c.start) ?? ds), en = c.slot === 'dl' ? null : (parseHM(c.end) ?? de);
    const e = (avail[c.user_id] || {})[c.date];
    const cov = avCoverage(e, c.date, s, en);
    if (cov === 'no' || cov === 'partial') {
      const name = (S.workers.find(u => u.id === Number(c.user_id)) || {}).name || '?';
      out.push(`• ${ddmm(c.date)} ${slotName(c.slot)}${s != null ? ' ' + hm(s) + '–' + hm(en) : ''}: ${name} — ${avDesc(e)}`);
    }
  }
  return out;
}
/** Форма вибору варіанту доступності (8 кнопок + час + коментар). */
function availEditor(box, entry) {
  let kind = entry ? entry.kind : null;
  box.innerHTML = `<div class="avbtns">${AV_KINDS.map(k => `<button type="button" data-k="${k}" class="${k === kind ? 'on' : ''} avk-${k}">${t('av_btn_' + k)}</button>`).join('')}</div>
    <div class="row avtimes" style="margin-top:6px"><label class="avs">${t('av_from')} <input type="time" class="avstart" value="${entry && entry.start != null ? hm(entry.start) : '12:00'}"></label>
    <label class="ave">${t('av_to')} <input type="time" class="avend" value="${entry && entry.end != null ? hm(entry.end) : '18:00'}"></label></div>
    <input class="avc" maxlength="200" placeholder="${t('av_comment')}" value="${esc(entry && entry.comment || '')}" style="width:100%;margin-top:6px">`;
  const sync = () => {
    $$('.avbtns button', box).forEach(b => b.classList.toggle('on', b.dataset.k === kind));
    $('.avs', box).style.display = kind === 'from' || kind === 'range' ? '' : 'none';
    $('.ave', box).style.display = kind === 'to' || kind === 'range' ? '' : 'none';
  };
  $$('.avbtns button', box).forEach(b => b.onclick = () => { kind = b.dataset.k; sync(); });
  sync();
  return () => kind ? { kind, start: $('.avstart', box).value, end: $('.avend', box).value, comment: $('.avc', box).value } : null;
}
const dlText = d => `${t('dow_full_' + d.dow)} ${ddmm(d.date)} ${d.time}`;

let myAvWeek = null;
async function pageMyAvail(el) {
  const r = await api('GET', `/api/my/avail${myAvWeek ? '?week=' + myAvWeek : ''}`);
  myAvWeek = r.week;
  const end = addDays(r.week, 6);
  let html = `<div class="row" style="justify-content:space-between"><h1>${t('nav_avail')}: ${ddmm(r.week)} – ${ddmm(end)}</h1>
    <div class="row"><button id="aw1">‹</button><button id="aw2">›</button></div></div>`;
  if (!r.has_locations) { el.innerHTML = html + `<div class="card mute">${t('err_avail_no_locations')}</div>`; bind(); return; }
  html += `<div class="${r.editable ? 'okbox' : 'warnbox'}">${r.editable ? t('av_deadline_info', { d: dlText(r.deadline) }) : t('av_deadline_passed', { d: dlText(r.deadline) })}</div>
    <p class="small mute">${t('av_your_locations')}: ${r.locations.map(esc).join(', ')}</p>`;
  html += r.days.map(d => `<div class="card ${d.dow === 6 ? 'sunbox' : ''}" data-date="${d.date}"><div class="row"><b class="grow">${t('dow_full_' + d.dow)} ${ddmm(d.date)}</b>
      <span class="pill ${avClass(d.entry)}">${esc(avDesc(d.entry))}</span></div>
      ${d.entry && d.entry.comment ? `<div class="small mute">💬 ${esc(d.entry.comment)}</div>` : ''}
      ${r.editable ? `<div class="aved" style="margin-top:8px"></div><div class="row end" style="margin-top:6px"><button class="pri sm avsave">${t('save')}</button></div>`
        : `<div class="row end" style="margin-top:6px"><button class="sm avreq">${t('av_change_request')}</button></div>`}</div>`).join('');
  el.innerHTML = html;
  bind();
  for (const d of r.days) {
    const card = $(`.card[data-date="${d.date}"]`, el);
    if (r.editable) {
      const get = availEditor($('.aved', card), d.entry);
      $('.avsave', card).onclick = async () => { const v = get(); if (!v) return toast(t('err_avail_kind')); try { await api('PUT', '/api/my/avail', { date: d.date, ...v }); toast(t('saved')); pageMyAvail(el); } catch (e) { toast(e.message); } };
    } else $('.avreq', card).onclick = () => {
      const b = modal(`<h2>${t('av_change_request')}: ${t('dow_full_' + d.dow)} ${ddmm(d.date)}</h2><p class="small mute">${t('av_now')}: ${esc(avDesc(d.entry))}</p><div id="ared"></div><div id="aerr"></div>
        <div class="row end" style="margin-top:10px"><button onclick="closeModal()">${t('cancel')}</button><button class="pri" id="aok">${t('send_request')}</button></div>`);
      const get = availEditor($('#ared', b), d.entry);
      $('#aok', b).onclick = async () => { const v = get(); if (!v) return; try { await api('POST', '/api/requests', { location_id: S.loc, type: 'avail', date: d.date, ...v }); closeModal(); toast(t('request_sent')); } catch (e) { $('#aerr', b).innerHTML = errBox(e); } };
    };
  }
  function bind() {
    $('#aw1', el).onclick = () => { myAvWeek = addDays(myAvWeek, -7); pageMyAvail(el); };
    $('#aw2', el).onclick = () => { myAvWeek = addDays(myAvWeek, 7); pageMyAvail(el); };
  }
}

let dispWeek = null; const dispFilter = { day: '', slot: '' };
async function pageDisposition(el) {
  const [r, cfg] = await Promise.all([api('GET', `/api/avail/${S.loc}${dispWeek ? '?week=' + dispWeek : ''}`), api('GET', '/api/avail/settings')]);
  dispWeek = r.week;
  const end = addDays(r.week, 6);
  const filtered = () => {
    if (!dispFilter.day || !dispFilter.slot) return '';
    const date = dispFilter.day; const [s, en] = DEF(date, dispFilter.slot);
    const g = { full: [], partial: [], none: [], no: [] };
    for (const w of r.workers) { const e = r.days.find(d => d.date === date).cells[w.id]; g[avCoverage(e, date, s, en)].push(w.name + (e && e.kind !== 'all' ? ` (${avDesc(e)})` : '')); }
    return `<div class="card"><b>${t('dow_full_' + dow(date))} ${ddmm(date)}, ${slotName(dispFilter.slot)}:</b>
      ${['full', 'partial', 'none', 'no'].map(k => `<div class="small"><span class="pill av-${k === 'full' ? 'full' : k === 'partial' ? 'part' : k}">${t('av_g_' + k)}</span> ${g[k].map(esc).join(', ') || '—'}</div>`).join('')}</div>`;
  };
  el.innerHTML = `<div class="row" style="justify-content:space-between"><h1>${t('nav_disposition')}: ${ddmm(r.week)} – ${ddmm(end)}</h1>
      <div class="row"><button id="dw1">‹</button><button id="dw0">${t('next_week')}</button><button id="dw2">›</button></div></div>
    <div class="card"><div class="row"><span>${t('av_deadline')}:</span><select id="ddow">${[0, 1, 2, 3, 4, 5, 6].map(i => `<option value="${i}" ${cfg.dow === i ? 'selected' : ''}>${t('dow_full_' + i)}</option>`).join('')}</select>
      <input type="time" id="dtime" value="${cfg.time}"><button id="dsave" class="sm">${t('save')}</button>
      <span class="small mute">${t('av_deadline_for_week', { d: dlText(r.deadline) })} · ${r.open ? t('av_open') : t('av_closed')}</span></div></div>
    <div class="row" style="margin-bottom:8px"><span>${t('av_filter')}:</span><select id="fday"><option value="">— ${t('day')} —</option>${r.days.map(d => `<option value="${d.date}" ${dispFilter.day === d.date ? 'selected' : ''}>${t('dow_full_' + d.dow)} ${ddmm(d.date)}</option>`).join('')}</select>
      <select id="fslot"><option value="">— ${t('c_slot')} —</option>${['s1', 's2', 'rs'].map(sl => `<option value="${sl}" ${dispFilter.slot === sl ? 'selected' : ''}>${slotName(sl)}</option>`).join('')}</select>
      <span class="small"><span class="pill av-full">${t('av_all')}</span> <span class="pill av-part">${t('av_partial')}</span> <span class="pill av-no">${t('av_no')}</span> <span class="pill av-none">${t('av_none')}</span></span></div>
    <div id="fout">${filtered()}</div>
    <div class="tbl-wrap"><table class="t avtable"><thead><tr><th>${t('day')}</th>${r.workers.map(w => `<th>${esc(w.name)}<div class="row" style="gap:4px;margin-top:4px"><button class="sm" data-copy="${w.id}" title="${t('av_copy_prev')}">⧉</button><button class="sm" data-fill="${w.id}" title="${t('av_fill_week')}">▤</button></div></th>`).join('')}</tr></thead><tbody>
    ${r.days.map(d => `<tr class="${d.dow === 6 ? 'sun' : ''}"><td style="white-space:nowrap"><b>${t('dow_' + d.dow)}</b> ${ddmm(d.date)}</td>${r.workers.map(w => { const e = d.cells[w.id]; return `<td class="${avClass(e)} avcell" data-u="${w.id}" data-d="${d.date}" title="${e ? esc((e.comment || '') + ' — ' + e.updated_name) : ''}">${esc(avDesc(e))}${e && e.comment ? ' 💬' : ''}</td>`; }).join('')}</tr>`).join('')}
    </tbody></table></div><p class="small mute">${t('av_admin_help')}</p>`;
  const go = w => { dispWeek = w; pageDisposition(el); };
  $('#dw1', el).onclick = () => go(addDays(dispWeek, -7)); $('#dw2', el).onclick = () => go(addDays(dispWeek, 7)); $('#dw0', el).onclick = () => go(null);
  $('#dsave', el).onclick = async () => { try { await api('PUT', '/api/avail/settings', { dow: Number($('#ddow', el).value), time: $('#dtime', el).value }); toast(t('saved')); pageDisposition(el); } catch (e) { toast(e.message); } };
  $('#fday', el).onchange = e => { dispFilter.day = e.target.value; $('#fout', el).innerHTML = filtered(); };
  $('#fslot', el).onchange = e => { dispFilter.slot = e.target.value; $('#fout', el).innerHTML = filtered(); };
  const wname = id => (r.workers.find(w => w.id === Number(id)) || {}).name;
  $$('.avcell', el).forEach(td => td.onclick = () => {
    const date = td.dataset.d, uid = td.dataset.u; const e = r.days.find(d => d.date === date).cells[uid];
    const b = modal(`<h2>${esc(wname(uid))}: ${t('dow_full_' + dow(date))} ${ddmm(date)}</h2>${e ? `<p class="small mute">${t('av_changed_by')}: ${esc(e.updated_name)}, ${lts(e.updated_at)}</p>` : ''}<div id="ed"></div><div id="eerr"></div>
      <div class="row end" style="margin-top:10px">${e ? `<button class="danger" id="eclr">${t('av_clear')}</button>` : ''}<button onclick="closeModal()">${t('cancel')}</button><button class="pri" id="eok">${t('save')}</button></div>`);
    const get = availEditor($('#ed', b), e);
    $('#eok', b).onclick = async () => { const v = get(); if (!v) return; try { await api('PUT', `/api/avail/user/${uid}`, { date, ...v }); closeModal(); toast(t('saved')); pageDisposition(el); } catch (er) { $('#eerr', b).innerHTML = errBox(er); } };
    if ($('#eclr', b)) $('#eclr', b).onclick = async () => { await api('PUT', `/api/avail/user/${uid}`, { date, clear: true }); closeModal(); pageDisposition(el); };
  });
  $$('[data-copy]', el).forEach(btn => btn.onclick = async () => { if (!confirm(t('av_copy_q', { name: wname(btn.dataset.copy) }))) return; try { await api('POST', `/api/avail/user/${btn.dataset.copy}/copy`, { week: dispWeek }); toast(t('saved')); pageDisposition(el); } catch (e) { toast(e.message); } });
  $$('[data-fill]', el).forEach(btn => btn.onclick = () => {
    const b = modal(`<h2>${t('av_fill_week')}: ${esc(wname(btn.dataset.fill))}</h2><p class="small mute">${ddmm(dispWeek)} – ${ddmm(end)}</p><div id="fed"></div><div id="ferr"></div>
      <div class="row end" style="margin-top:10px"><button onclick="closeModal()">${t('cancel')}</button><button class="pri" id="fok">${t('save')}</button></div>`);
    const get = availEditor($('#fed', b), null);
    $('#fok', b).onclick = async () => { const v = get(); if (!v) return; try { await api('POST', `/api/avail/user/${btn.dataset.fill}/fill`, { week: dispWeek, ...v }); closeModal(); toast(t('saved')); pageDisposition(el); } catch (e) { $('#ferr', b).innerHTML = errBox(e); } };
  });
}

// ---------------- ФОТО ДО ЗАВДАНЬ ----------------
/** Стиснути фото на телефоні перед надсиланням (до 1280 px, JPEG). */
function compressPhoto(file, max = 1280, q = 0.78) {
  return new Promise((ok, bad) => {
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok({ mime: 'image/jpeg', data: c.toDataURL('image/jpeg', q).split(',')[1] }); };
    img.onerror = () => { URL.revokeObjectURL(url); bad(new Error(t('err_photo_read'))); };
    img.src = url;
  });
}
const photoThumbs = (photos, kind, delOk) => (photos || []).filter(p => !kind || p.kind === kind).map(p => `<span class="tk-ph-wrap"><img class="tk-ph" src="/api/tasks/photo/${p.id}" data-ph="${p.id}" alt="">${delOk ? `<button type="button" class="tk-ph-del" data-phdel="${p.id}">✕</button>` : ''}</span>`).join('');
/** Голосові до завдання: програвачі (і ✕ для адміністратора, поки завдання не виконане). */
const voiceList = (photos, delOk) => (photos || []).filter(p => p.kind === 'voice').map(p => `<div class="tk-voice"><span>🎤</span><audio controls preload="metadata" src="/api/tasks/photo/${p.id}"></audio>${delOk ? `<button type="button" class="sm tk-ph-del2" data-phdel="${p.id}">✕</button>` : ''}</div>`).join('');
/** Запис голосового з мікрофона (або вибір аудіофайлу); повертає функцію, що віддає записи для відправки. */
function voiceRecorder(box, maxCount = 3) {
  const items = []; let rec = null, chunks = [], timer = null, t0 = 0, stream = null;
  const MAX_SEC = 180;
  const pickMime = () => { if (!window.MediaRecorder) return ''; for (const m of ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']) { try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (_) {} } return ''; };
  const draw = () => {
    const sec = rec ? Math.floor((Date.now() - t0) / 1000) : 0;
    box.innerHTML = `<div class="row" style="gap:8px;flex-wrap:wrap">${rec
        ? `<button type="button" class="danger sm" id="vstop">⏹ ${t('tk_voice_stop')}</button><span class="small red">⏺ ${t('tk_voice_recording')} ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}</span>`
        : (items.length < maxCount ? `<button type="button" class="sm" id="vrec">🎤 ${t('tk_voice_rec')}</button><label class="small mute" style="cursor:pointer;text-decoration:underline">${t('tk_voice_file')}<input type="file" accept="audio/*" style="display:none" id="vfile"></label>` : '')}</div>
      ${items.map((it, i) => `<div class="tk-voice"><span>🎤</span><audio controls src="${it.url}"></audio><button type="button" class="sm" data-vi="${i}">✕</button></div>`).join('')}`;
    if ($('#vrec', box)) $('#vrec', box).onclick = start;
    if ($('#vstop', box)) $('#vstop', box).onclick = stop;
    if ($('#vfile', box)) $('#vfile', box).onchange = e => { const f = e.target.files[0]; if (!f) return; if (f.size > 4 * 1024 * 1024) { toast(t('err_voice_big')); return; } items.push({ blob: f, mime: f.type || 'audio/mpeg', url: URL.createObjectURL(f) }); draw(); };
    $$('[data-vi]', box).forEach(b => b.onclick = () => { items.splice(Number(b.dataset.vi), 1); draw(); });
  };
  const start = async () => {
    const mime = pickMime();
    if (!mime || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast(t('err_voice_unsupported')); return; }
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { toast(t('err_voice_mic')); return; }
    chunks = []; rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 48000 });
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach(tr => tr.stop()); clearInterval(timer);
      const type = (rec.mimeType || mime).split(';')[0]; const blob = new Blob(chunks, { type });
      if (blob.size) items.push({ blob, mime: type, url: URL.createObjectURL(blob) });
      rec = null; draw();
    };
    rec.start(1000); t0 = Date.now(); draw();
    timer = setInterval(() => { if (!rec) return; if ((Date.now() - t0) / 1000 >= MAX_SEC) stop(); else { const s = $('.red', box); if (s) { const sec = Math.floor((Date.now() - t0) / 1000); s.textContent = `⏺ ${t('tk_voice_recording')} ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; } } }, 500);
  };
  const stop = () => { if (rec && rec.state !== 'inactive') rec.stop(); };
  draw();
  const toB64 = blob => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => bad(new Error(t('err_voice_unsupported'))); r.readAsDataURL(blob); });
  return { recording: () => !!rec, stop, count: () => items.length, get: () => Promise.all(items.map(async it => ({ mime: it.mime, data: await toB64(it.blob) }))) };
}
const dPhotoThumbs = photos => (photos || []).map(p => `<span class="tk-ph-wrap"><img class="tk-ph" src="/api/deliveries/photo/${p.id}" data-ph="${p.id}" alt=""></span>`).join('');
/** Вибір фото з попереднім переглядом; повертає функцію, що віддає стиснуті фото. */
function photoPicker(box, { camera } = {}) {
  const files = [];
  box.innerHTML = `<label class="tk-ph-add">📷 ${t('tk_add_photo')}<input type="file" accept="image/*" ${camera ? 'capture="environment"' : ''} multiple style="display:none"></label><span class="tk-ph-prev"></span>`;
  const draw = () => { $('.tk-ph-prev', box).innerHTML = files.map((f, i) => `<span class="tk-ph-wrap"><img class="tk-ph" src="${URL.createObjectURL(f)}" alt=""><button type="button" class="tk-ph-del" data-i="${i}">✕</button></span>`).join('');
    $$('.tk-ph-del', box).forEach(b => b.onclick = () => { files.splice(Number(b.dataset.i), 1); draw(); }); };
  $('input', box).onchange = e => { for (const f of e.target.files) if (files.length < 5) files.push(f); e.target.value = ''; draw(); };
  return { count: () => files.length, get: () => Promise.all(files.map(f => compressPhoto(f))) };
}
/** Клік по мініатюрі — фото на весь екран. */
function bindPhotoView(root) {
  $$('img[data-ph]', root).forEach(img => img.onclick = e => { e.stopPropagation(); const src = img.getAttribute('src'); modal(`<img src="${src}" style="width:100%;border-radius:10px" alt=""><p style="text-align:center"><a href="${src}" target="_blank" rel="noopener" class="small">${t('report_open_new')} ↗</a></p>`, true); });
}

// ---------------- ЗАВДАННЯ ВІД АДМІНІСТРАТОРА ----------------
const tkStatus = x => x.status === 'done' ? `<span class="pill approved">✓ ${t('tk_done')}</span>` : x.status === 'failed' ? `<span class="pill rejected">✕ ${t('tk_failed')}</span>` : `<span class="pill pending">${t('tk_pending')}</span>`;
/** Блок на головному екрані працівника. */
async function myTasksBlock(box) {
  const list = await api('GET', `/api/tasks/my?loc=${S.loc}`);
  if (!list.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="card" style="border-color:var(--blue)"><h2 style="margin-top:0">📋 ${t('tasks_from_admin')}</h2>${list.map(x => `<div class="taskitem" data-id="${x.id}" style="border-left:3px solid var(--blue);padding-left:10px;margin:10px 0">
      <div class="row"><b class="grow">${esc(x.text)}</b>${tkStatus(x)}</div>
      <div class="small mute">${esc(x.target_label)}${x.due ? ' · ' + t('tk_until', { t: x.due }) : ''} · ${esc(x.created_name)}</div>
      ${x.photos.some(p => p.kind === 'admin') ? `<div class="tk-phs">${photoThumbs(x.photos, 'admin')}</div>` : ''}
      ${voiceList(x.photos)}
      ${x.photo_required && x.status === 'pending' ? `<div class="small" style="color:var(--blue);margin-top:4px">📷 ${t('tk_photo_required_badge')}</div>` : ''}
      ${x.status === 'pending' ? `<div class="tk-pick" style="margin-top:6px"></div><input class="tkc" maxlength="300" placeholder="${t('tk_comment_ph')}" style="width:100%;margin-top:6px">
        <div class="row" style="margin-top:6px"><button class="pri sm tkok">✓ ${t('tk_mark_done')}</button><button class="danger sm tkno">✕ ${t('tk_mark_failed')}</button></div><div class="tkerr"></div>`
        : `<div class="small">${esc(x.done_name)}, ${lts(x.done_at)}${x.result_comment ? ' — ' + esc(x.result_comment) : ''}</div>${x.photos.some(p => p.kind === 'proof') ? `<div class="tk-phs">${photoThumbs(x.photos, 'proof')}</div>` : ''}`}</div>`).join('')}</div>`;
  bindPhotoView(box);
  $$('.taskitem', box).forEach(it => {
    const x = list.find(y => y.id === Number(it.dataset.id));
    const picker = $('.tk-pick', it) ? photoPicker($('.tk-pick', it), { camera: true }) : null;
    const send = async done => {
      if (done && x.photo_required && picker && !picker.count()) { $('.tkerr', it).innerHTML = `<div class="warnbox">📷 ${t('err_task_photo_required')}</div>`; return; }
      const btns = $$('button', it); btns.forEach(b => b.disabled = true);
      try { const photos = picker ? await picker.get() : []; await api('POST', `/api/tasks/${it.dataset.id}/result`, { done, comment: $('.tkc', it).value, photos }); toast(t('saved')); myTasksBlock(box); }
      catch (e) { btns.forEach(b => b.disabled = false); $('.tkerr', it).innerHTML = errBox(e); }
    };
    if ($('.tkok', it)) { $('.tkok', it).onclick = () => send(true); $('.tkno', it).onclick = () => send(false); }
  });
}
function taskModal(task, done) {
  const x = task || { location_id: S.loc, date: today(), target: 'slot', slot: 's1', text: '', due: '' };
  const b = modal(`<h2>${task ? t('tk_edit') : t('tk_new')}</h2>
    <label class="f"><span>${t('c_location')}</span><select id="tl">${S.me.locations.map(l => `<option value="${l.id}" ${l.id === x.location_id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
    <label class="f"><span>${t('date')}</span><input type="date" id="td" value="${x.date}"></label>
    <div class="f"><span class="mute small">${t('tk_for')}</span><div class="seg" id="tt" style="margin-top:4px">${['slot', 'user', 'all'].map(k => `<button type="button" data-k="${k}" class="${x.target === k ? 'on' : ''}">${t('tk_target_' + k)}</button>`).join('')}</div></div>
    <label class="f" id="tsl"><span>${t('c_slot')}</span><select id="ts">${['s1', 's2', 'rs', 'dl'].map(sl => `<option value="${sl}" ${x.slot === sl ? 'selected' : ''}>${slotName(sl)}</option>`).join('')}</select></label>
    <label class="f" id="tul"><span>${t('worker')}</span><select id="tu"></select></label>
    <label class="f"><span>${t('tk_text')}</span><textarea id="tx" maxlength="500" placeholder="${t('tk_text_ph')}">${esc(x.text)}</textarea></label>
    <label class="f"><span>${t('tk_due_opt')}</span><input type="time" id="tdue" value="${x.due || ''}"></label>
    <label class="f"><input type="checkbox" id="tpr" ${x.photo_required ? 'checked' : ''}> 📷 ${t('tk_require_photo')}</label>
    <div class="f"><span class="mute small">${t('tk_admin_photos')}</span><div class="tk-phs">${photoThumbs(x.photos, 'admin', true)}</div><div id="tpick"></div></div>
    <div class="f"><span class="mute small">${t('tk_voice')}</span>${voiceList(x.photos, true)}<div id="tvoice"></div></div>
    <p class="small mute">${t('tk_help')}</p><div id="terr"></div>
    <div class="row end"><button onclick="closeModal()">${t('cancel')}</button><button class="pri" id="tok">${t('save')}</button></div>`);
  let target = x.target;
  const loadWorkers = async () => { const ws = await api('GET', `/api/locations/${$('#tl', b).value}/workers`); $('#tu', b).innerHTML = ws.map(w => `<option value="${w.id}" ${w.id === x.user_id ? 'selected' : ''}>${esc(w.name)}</option>`).join(''); };
  const sync = () => { $$('#tt button', b).forEach(bb => bb.classList.toggle('on', bb.dataset.k === target)); $('#tsl', b).style.display = target === 'slot' ? '' : 'none'; $('#tul', b).style.display = target === 'user' ? '' : 'none'; };
  $$('#tt button', b).forEach(bb => bb.onclick = () => { target = bb.dataset.k; sync(); });
  $('#tl', b).onchange = loadWorkers; loadWorkers(); sync();
  $('#tok', b).onclick = async () => {
    const body = { location_id: Number($('#tl', b).value), date: $('#td', b).value, target, slot: $('#ts', b).value, user_id: Number($('#tu', b).value), text: $('#tx', b).value, due: $('#tdue', b).value || null, photo_required: $('#tpr', b).checked };
    $('#tok', b).disabled = true;
    if (voice.recording()) { voice.stop(); await new Promise(r => setTimeout(r, 400)); }
    try { body.photos = await picker.get(); body.voices = await voice.get(); } catch (e) { $('#tok', b).disabled = false; $('#terr', b).innerHTML = errBox(e); return; }
    try { if (task) await api('PUT', `/api/tasks/${task.id}`, body); else await api('POST', '/api/tasks', body); closeModal(); toast(t('saved')); done && done(); }
    catch (e) { $('#tok', b).disabled = false; $('#terr', b).innerHTML = errBox(e); }
  };
  const picker = photoPicker($('#tpick', b));
  const voice = voiceRecorder($('#tvoice', b));
  bindPhotoView(b);
  $$('[data-phdel]', b).forEach(btn => btn.onclick = async () => { if (!confirm(t('delete_q'))) return; await api('DELETE', `/api/tasks/photo/${btn.dataset.phdel}`); (btn.closest('.tk-ph-wrap') || btn.closest('.tk-voice')).remove(); });
}
const TF = { loc: null, from: null, to: null, user: '', status: '' };
async function pageTasks(el) {
  if (TF.loc === null) TF.loc = String(S.loc);
  if (!TF.from) { TF.from = addDays(today(), -7); TF.to = addDays(today(), 14); }
  if (!TF.type) TF.type = 'all';
  const qs = `loc=${TF.loc}&from=${TF.from}&to=${TF.to}${TF.user ? '&user=' + TF.user : ''}${TF.status && TF.status !== 'overdue' ? '&status=' + TF.status : ''}${TF.status === 'overdue' ? '&overdue=1' : ''}`;
  const locIds = TF.loc === 'all' ? S.me.locations.map(l => l.id) : [Number(TF.loc)];
  const [tasks, users, noteLists] = await Promise.all([
    TF.type === 'note' ? [] : api('GET', `/api/tasks?${qs}`), api('GET', '/api/users'),
    TF.type === 'task' || TF.status === 'failed' || TF.status === 'overdue' ? [] : Promise.all(locIds.map(id => api('GET', `/api/notes?loc=${id}`).then(l => l.map(n => ({ ...n, location: (S.me.locations.find(x => x.id === id) || {}).name || '' }))).catch(() => [])))]);
  // нотатки — за тими самими фільтрами (період за датою створення, автор, вирішено/ні)
  const notes = [].concat(...noteLists).filter(n => {
    const d = String(n.created_at).slice(0, 10);
    if (d < TF.from || d > TF.to) return false;
    if (TF.user && String(n.author_id) !== String(TF.user)) return false;
    if (TF.status === 'pending' && n.resolved_at) return false;
    if (TF.status === 'done' && !n.resolved_at) return false;
    return true;
  });
  const items = tasks.map(x => ({ kind: 'task', key: x.date + ' ' + (x.due || '99:99'), x })).concat(notes.map(n => ({ kind: 'note', key: String(n.created_at).slice(0, 16), x: n })))
    .sort((a, b) => b.key.localeCompare(a.key));
  const pend = items.filter(i => i.kind === 'task' ? i.x.status === 'pending' : !i.x.resolved_at).length;
  const taskHtml = x => `<div class="item tn-item"><div class="grow">
        <div class="row"><span class="pill tn-task">${t('tn_task')}</span>${x.overdue ? '<span class="excl" title="' + t('tk_overdue') + '">!</span>' : ''}<b class="grow ${x.overdue ? 'red' : ''}">${esc(x.text)}</b>${tkStatus(x)}</div>
        <div class="small">${ddmm(x.date)} ${t('dow_' + dow(x.date))} · ${esc(x.location)} · ${esc(x.target_label)}${x.recipients.length && x.target !== 'user' ? ' → ' + x.recipients.map(r => esc(r.name)).join(', ') : ''}${x.due ? ' · ' + t('tk_until', { t: x.due }) : ''}</div>
        ${x.photo_required ? `<div class="small" style="color:var(--blue)">📷 ${t('tk_photo_required_badge')}</div>` : ''}
        ${x.photos.some(p => p.kind === 'admin') ? `<div class="tk-phs">${photoThumbs(x.photos, 'admin')}</div>` : ''}
        ${voiceList(x.photos)}
        ${x.status !== 'pending' ? `<div class="small">${x.status === 'done' ? '✓' : '✕'} ${esc(x.done_name)}, ${lts(x.done_at)}${x.result_comment ? ' — 💬 ' + esc(x.result_comment) : ''}</div>` : ''}
        ${x.photos.some(p => p.kind === 'proof') ? `<div class="small mute">${t('tk_proof_photos')}:</div><div class="tk-phs">${photoThumbs(x.photos, 'proof')}</div>` : ''}
        ${x.overdue ? `<div class="small red">! ${t('tk_overdue')}</div>` : ''}
        <div class="small mute">${t('tk_created')}: ${esc(x.created_name)}, ${lts(x.created_at)}${x.updated_by ? ` · ${t('tk_edited')}: ${esc(x.updated_name)}, ${lts(x.updated_at)}` : ''}</div></div>
      ${x.status === 'pending' ? `<div class="row" style="flex-direction:column;gap:4px"><button class="sm" data-edit="${x.id}">✎</button><button class="sm danger" data-del="${x.id}">✕</button></div>` : ''}</div>`;
  const noteHtml = n => `<div class="item tn-item"><div class="grow ${n.resolved_at ? 'mute' : ''}">
        <div class="row"><span class="pill tn-note">${t('tn_note')}</span><b class="grow">${esc(n.text)}</b>${n.resolved_at ? `<span class="pill approved">✓ ${t('resolved')}</span>` : `<span class="pill pending">${t('tn_open')}</span>`}</div>
        <div class="small">${esc(n.author)} · ${lts(n.created_at)}${TF.loc === 'all' ? ' · ' + esc(n.location) : ''}</div>
        ${n.resolved_at ? `<div class="small">✓ ${esc(n.resolver)}, ${lts(n.resolved_at)}</div>` : ''}</div>
      ${!n.resolved_at ? `<button class="sm" data-res="${n.id}">✓ ${t('mark_resolved')}</button>` : ''}</div>`;
  el.innerHTML = `<div class="row"><h1 class="grow">${t('nav_tasks_notes')}</h1><button id="nnew">+ ${t('tn_new_note')}</button><button class="pri" id="tnew">+ ${t('tk_new')}</button></div>
    <div class="card"><div class="row">
      <span class="seg" id="ftype">${['all', 'task', 'note'].map(k => `<button data-k="${k}" class="${TF.type === k ? 'on' : ''}">${t('tn_f_' + k)}</button>`).join('')}</span>
      <select id="fl"><option value="all">${t('all_locations')}</option>${S.me.locations.map(l => `<option value="${l.id}" ${String(l.id) === TF.loc ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
      <input type="date" id="ff" value="${TF.from}"> – <input type="date" id="ft" value="${TF.to}">
      <select id="fu"><option value="">${t('all_workers')}</option>${users.filter(u => u.active).map(u => `<option value="${u.id}" ${String(u.id) === TF.user ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
      <select id="fs"><option value="">${t('tk_all_status')}</option>${['pending', 'done', 'failed', 'overdue'].map(s => `<option value="${s}" ${TF.status === s ? 'selected' : ''}>${t('tk_' + s)}</option>`).join('')}</select>
    </div><p class="small mute" style="margin:8px 0 0">${t('tn_help', { n: pend })}</p></div>
    <div class="card list">${items.map(i => i.kind === 'task' ? taskHtml(i.x) : noteHtml(i.x)).join('') || `<p class="mute">${t('no_data')}</p>`}</div>`;
  const reload = () => pageTasks(el);
  bindPhotoView(el);
  $('#tnew', el).onclick = () => taskModal(null, reload);
  $('#nnew', el).onclick = () => {
    const m = modal(`<h2>${t('tn_new_note')}</h2>
      <label class="f"><span>${t('c_location')}</span><select id="nl">${S.me.locations.map(l => `<option value="${l.id}" ${l.id === (TF.loc === 'all' ? S.loc : Number(TF.loc)) ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
      <label class="f"><span>${t('note_for_next')}</span><textarea id="nt" maxlength="500" placeholder="${t('note_placeholder')}"></textarea></label><div id="nerr"></div>
      <div class="row end"><button onclick="closeModal()">${t('cancel')}</button><button class="pri" id="nok">${t('send')}</button></div>`);
    $('#nok', m).onclick = async () => { const text = $('#nt', m).value.trim(); if (!text) return; try { await api('POST', '/api/notes', { location_id: Number($('#nl', m).value), text }); closeModal(); toast(t('saved')); reload(); } catch (e) { $('#nerr', m).innerHTML = errBox(e); } };
  };
  $$('#ftype button', el).forEach(b => b.onclick = () => { TF.type = b.dataset.k; reload(); });
  $('#fl', el).onchange = e => { TF.loc = e.target.value; reload(); };
  $('#ff', el).onchange = e => { TF.from = e.target.value; reload(); };
  $('#ft', el).onchange = e => { TF.to = e.target.value; reload(); };
  $('#fu', el).onchange = e => { TF.user = e.target.value; reload(); };
  $('#fs', el).onchange = e => { TF.status = e.target.value; reload(); };
  $$('[data-edit]', el).forEach(btn => btn.onclick = () => { const x = tasks.find(y => y.id === Number(btn.dataset.edit)); taskModal({ ...x }, reload); });
  $$('[data-del]', el).forEach(btn => btn.onclick = async () => { if (!confirm(t('delete_q'))) return; try { await api('DELETE', `/api/tasks/${btn.dataset.del}`); reload(); } catch (e) { toast(e.message); } });
  $$('[data-res]', el).forEach(b => b.onclick = async () => { try { await api('POST', `/api/notes/${b.dataset.res}/resolve`); reload(); } catch (e) { toast(e.message); } });
}

// ---------------- TELEGRAM-БОТ (адміністратор) ----------------
async function tgAdminCard(box) {
  const st = await api('GET', '/api/tg/status');
  const ok = st.ok;
  box.innerHTML = `<h2 style="margin-top:0">🤖 ${t('tg_bot_title')}</h2>
    ${ok ? `<div class="okbox">✅ ${t('tg_bot_ok', { bot: '@' + esc(st.username) })} · ${t('tg_mode_' + st.mode)}${st.mode === 'webhook' ? (st.webhook && st.webhook.active ? ' ✅' : ' <span class="red">' + t('tg_webhook_inactive') + '</span>') : ''}</div>`
      : `<div class="warnbox"><span class="excl">!</span>${t('tg_not_configured_admin')}${st.error && st.error !== 'not_configured' ? ' — ' + t('tg_err_' + st.error) : ''}</div>`}
    ${st.webhook && st.webhook.last_error ? `<p class="small red">${t('tg_last_error')}: ${esc(st.webhook.last_error)}</p>` : ''}
    ${st.source === 'env' ? `<p class="small mute">${t('tg_token_env')}</p>` : `<label class="f"><span>${ok ? t('tg_token_replace') : t('tg_token_label')}</span><input type="password" id="tgtok" autocomplete="off" placeholder="123456789:AA…"></label>
      <div class="row"><button class="pri" id="tgsave">${t('save')}</button>${st.source === 'app' ? `<button class="danger sm" id="tgdel">${t('tg_token_remove')}</button>` : ''}</div><p class="small mute">${t('tg_token_help')}</p>`}
    <div class="row" style="margin-top:10px"><button id="tgtest" ${ok ? '' : 'disabled'}>📨 ${t('tg_send_test')}</button><button class="sm" id="tgcheck">↻ ${t('tg_check')}</button></div><div id="tgres"></div>`;
  const res = $('#tgres', box);
  const after = async () => { await refreshMe(); tgAdminCard(box); };
  if ($('#tgsave', box)) $('#tgsave', box).onclick = async () => { try { await api('POST', '/api/tg/token', { token: $('#tgtok', box).value }); toast(t('saved')); after(); } catch (e) { res.innerHTML = errBox(e); } };
  if ($('#tgdel', box)) $('#tgdel', box).onclick = async () => { if (!confirm(t('delete_q'))) return; await api('POST', '/api/tg/token', { remove: true }); after(); };
  $('#tgcheck', box).onclick = async () => { await api('POST', '/api/tg/check'); after(); };
  $('#tgtest', box).onclick = async () => { try { const r = await api('POST', '/api/tg/test'); res.innerHTML = `<div class="okbox">✅ ${t('tg_test_sent', { time: lts(r.delivered_at.replace('T', ' ').slice(0, 19)) })}</div>`; } catch (e) { res.innerHTML = errBox(e); } };
}

// ---------------- УРЛОП ----------------
const vacStatus = v => `<span class="pill ${v.status}">${t('vac_st_' + v.status)}</span>`;
const vacRange = v => v.start === v.end ? ddmm(v.start) + '.' + v.start.slice(0, 4) : `${ddmm(v.start)} – ${ddmm(v.end)}.${v.end.slice(0, 4)}`;
const VS = { from: '', to: '', months: 0, picking: null };
async function pageVacation(el) {
  const r = await api('GET', `/api/vacations?loc=${S.loc}`);
  const admin = isOwner();
  const me = S.me.user.id;
  // хто у відпустці в кожен день (очікує / підтверджено)
  const onDay = d => r.list.filter(v => v.start <= d && v.end >= d);
  const dayState = d => {
    const on = onDay(d); const others = on.filter(v => v.user_id !== me);
    if (d < r.today) return { cls: 'vd-past', on };
    if (on.some(v => v.user_id === me)) return { cls: 'vd-mine', on };
    if (others.length >= r.max) return { cls: others.some(v => v.status === 'approved') ? 'vd-busy' : 'vd-pend', on };
    return { cls: 'vd-free', on };
  };
  const month0 = r.today.slice(0, 7);
  const monthAdd = (m, n) => { const [y, mo] = m.split('-').map(Number); return fd(new Date(Date.UTC(y, mo - 1 + n, 1))).slice(0, 7); };
  const calMonth = m => {
    const [first, last] = monthRange(m); const pad = dow(first);
    let cells = '';
    for (let i = 0; i < pad; i++) cells += '<div></div>';
    for (let d = first; d <= last; d = addDays(d, 1)) {
      const st = dayState(d);
      const sel = VS.from && d >= VS.from && d <= (VS.to || VS.from);
      const tip = st.on.map(v => `${v.name}: ${vacRange(v)} (${t('vac_st_' + v.status)})`).join('\n');
      cells += `<button type="button" class="vday ${st.cls} ${sel ? 'vd-sel' : ''}" data-d="${d}" title="${esc(tip)}" ${st.cls === 'vd-past' ? 'disabled' : ''}><b>${+d.slice(8)}</b>${st.on.length ? `<span>${esc(st.on.map(v => v.name.split(' ')[0]).join(', '))}</span>` : ''}</button>`;
    }
    const nm = new Date(first + 'T00:00:00Z').toLocaleDateString(S.lang === 'pl' ? 'pl-PL' : 'uk-UA', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return `<div class="vmonth"><div class="vmname">${esc(nm.charAt(0).toUpperCase() + nm.slice(1))}</div><div class="vgrid">${[0, 1, 2, 3, 4, 5, 6].map(i => `<div class="vdow">${t('dow_' + i)}</div>`).join('')}${cells}</div></div>`;
  };
  const upcoming = r.list.filter(v => v.end >= r.today).sort((a, b) => a.start.localeCompare(b.start));
  el.innerHTML = `<h1>${t('nav_vacation')}</h1>
    ${admin && r.pending.length ? `<div class="card" style="border-color:var(--red)"><h2 style="margin-top:0">${t('vac_pending_title')} (${r.pending.length})</h2><div class="list">${r.pending.map(v => `<div class="item" data-id="${v.id}"><div class="grow">
        <b>${esc(v.name)}</b> — ${vacRange(v)} <span class="mute">(${t('vac_days', { n: v.days })}, ${esc(v.locations)})</span>${v.comment ? `<br>💬 ${esc(v.comment)}` : ''}<br><span class="small mute">${t('c_created')}: ${lts(v.created_at)}</span>
        <div class="row" style="margin-top:6px"><input class="dc grow" placeholder="${t('decision_comment_opt')}"><button class="pri sm" data-ok="${v.id}">✓ ${t('approve')}</button><button class="danger sm" data-no="${v.id}">✕ ${t('reject')}</button></div><div class="derr"></div></div></div>`).join('')}</div></div>` : ''}
    <div class="card"><h2 style="margin-top:0">${admin ? t('vac_new_admin') : t('vac_new')}</h2>
      <p class="small mute">${t('vac_help', { max: r.max })}</p>
      ${admin ? `<label class="f"><span>${t('worker')}</span><select id="vu">${r.workers.map(w => `<option value="${w.id}" ${w.id === me ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>` : ''}
      <div class="row"><label class="f grow"><span>${t('vac_from')}</span><input type="date" id="vf" min="${admin ? '' : r.today}" value="${VS.from}"></label><label class="f grow"><span>${t('vac_to')}</span><input type="date" id="vt" min="${admin ? '' : r.today}" value="${VS.to}"></label></div>
      <div id="vcheck"></div>
      <label class="f"><span>${t('comment_opt')}</span><input id="vc" maxlength="300" style="width:100%"></label>
      ${admin ? `<label class="f"><input type="checkbox" id="vapp" checked> ${t('vac_add_approved')}</label><label class="f"><input type="checkbox" id="vforce"> ${t('vac_force')}</label>` : ''}
      <div id="verr"></div><button class="pri" id="vsend">${admin ? t('save') : t('send_request')}</button></div>
    <div class="card"><div class="row"><h2 class="grow" style="margin:0">${t('vac_calendar')} · ${t('all_locations')}</h2><button class="sm" id="vprev">‹</button><button class="sm" id="vnext">›</button></div>
      <div class="row small" style="margin:8px 0"><span class="vleg vd-free">${t('vac_leg_free')}</span><span class="vleg vd-busy">${t('vac_leg_busy')}</span><span class="vleg vd-pend">${t('vac_leg_pend')}</span><span class="vleg vd-mine">${t('vac_leg_mine')}</span></div>
      <div class="vcal">${[0, 1, 2].map(i => calMonth(monthAdd(month0, VS.months + i))).join('')}</div>
      <p class="small mute">${t('vac_cal_help')}</p></div>
    <div class="card"><h2 style="margin-top:0">${t('vac_list_title')}</h2>${upcoming.length ? `<div class="list">${upcoming.map(v => `<div class="item"><div class="grow"><b>${esc(v.name)}</b> <span class="small mute">${esc(v.location || '')}</span> — ${vacRange(v)} <span class="mute">(${t('vac_days', { n: v.days })})</span> ${vacStatus(v)}${v.comment ? `<br><span class="small">💬 ${esc(v.comment)}</span>` : ''}</div>
        ${(admin || (v.mine && v.status === 'pending')) ? `<button class="sm danger" data-cancel="${v.id}">${v.mine && !admin ? t('withdraw') : t('vac_cancel')}</button>` : ''}</div>`).join('')}</div>` : `<p class="mute">${t('vac_none_planned')}</p>`}</div>
    <div class="card"><h2 style="margin-top:0">${t('vac_my_title')}</h2>${r.mine.length ? `<div class="list">${r.mine.map(v => `<div class="item"><div class="grow">${vacRange(v)} <span class="mute">(${t('vac_days', { n: v.days })})</span> ${vacStatus(v)}${v.decided_name && v.status !== 'pending' ? `<br><span class="small mute">${esc(v.decided_name)} ${lts(v.decided_at)}${v.decision_comment ? ' — ' + esc(v.decision_comment) : ''}</span>` : ''}</div>
        ${v.status === 'pending' ? `<button class="sm" data-cancel="${v.id}">${t('withdraw')}</button>` : ''}</div>`).join('')}</div>` : `<p class="mute">${t('no_data')}</p>`}</div>
    ${admin ? `<div class="card"><div class="row"><span>${t('vac_max_label')}</span><input type="number" id="vmax" min="1" max="10" value="${r.max}" style="width:80px"><button class="sm" id="vmaxs">${t('save')}</button></div></div>` : ''}`;
  const reload = () => pageVacation(el);
  // живa перевірка вибраних дат
  const check = async () => {
    VS.from = $('#vf', el).value; VS.to = $('#vt', el).value;
    const box = $('#vcheck', el); const btn = $('#vsend', el);
    $$('.vday', el).forEach(b => b.classList.toggle('vd-sel', !!VS.from && b.dataset.d >= VS.from && b.dataset.d <= (VS.to || VS.from)));
    if (!VS.from || !VS.to) { box.innerHTML = ''; btn.disabled = false; return; }
    const c = await api('GET', `/api/vacations/check?start=${VS.from}&end=${VS.to}${admin && $('#vu', el) ? '&user=' + $('#vu', el).value : ''}`);
    if (c.error) { box.innerHTML = `<div class="warnbox">${esc(c.error)}</div>`; btn.disabled = true; return; }
    box.innerHTML = c.ok ? `<div class="okbox">✅ ${t('vac_free_ok', { n: c.days })}</div>` : `<div class="warnbox"><span class="excl">!</span>${esc(c.text)}</div>`;
    btn.disabled = !c.ok && !(admin && $('#vforce', el).checked);
  };
  $('#vf', el).onchange = () => { VS.picking = null; if ($('#vt', el).value < $('#vf', el).value) $('#vt', el).value = $('#vf', el).value; check(); };
  $('#vt', el).onchange = check;
  if ($('#vu', el)) $('#vu', el).onchange = check;
  if ($('#vforce', el)) $('#vforce', el).onchange = check;
  // вибір дат кліком у календарі: перший клік — початок, другий — кінець
  $$('.vday', el).forEach(b => b.onclick = () => {
    const d = b.dataset.d;
    if (!VS.picking || d < VS.picking) { $('#vf', el).value = d; $('#vt', el).value = d; VS.picking = d; }
    else { $('#vt', el).value = d; VS.picking = null; }
    check();
  });
  $('#vprev', el).onclick = () => { VS.months -= 1; reload(); };
  $('#vnext', el).onclick = () => { VS.months += 1; reload(); };
  $('#vsend', el).onclick = async () => {
    const body = { start: $('#vf', el).value, end: $('#vt', el).value, comment: $('#vc', el).value };
    if (admin) Object.assign(body, { user_id: Number($('#vu', el).value), approve: $('#vapp', el).checked, force: $('#vforce', el).checked });
    try { await api('POST', '/api/vacations', body); toast(admin && body.approve ? t('saved') : t('request_sent')); VS.from = VS.to = ''; reload(); }
    catch (e) { $('#verr', el).innerHTML = errBox(e); }
  };
  $$('[data-ok],[data-no]', el).forEach(b => b.onclick = async () => {
    const item = b.closest('.item');
    try { await api('POST', `/api/vacations/${b.dataset.ok || b.dataset.no}/decide`, { approve: !!b.dataset.ok, comment: $('.dc', item).value }); toast(t('saved')); reload(); }
    catch (e) { $('.derr', item).innerHTML = errBox(e); }
  });
  $$('[data-cancel]', el).forEach(b => b.onclick = async () => { if (!confirm(t('vac_cancel_q'))) return; try { await api('POST', `/api/vacations/${b.dataset.cancel}/cancel`); reload(); } catch (e) { toast(e.message); } });
  if ($('#vmaxs', el)) $('#vmaxs', el).onclick = async () => { try { await api('PUT', '/api/vacations/settings', { max: Number($('#vmax', el).value) }); toast(t('saved')); reload(); } catch (e) { toast(e.message); } };
  if (VS.from && VS.to) check();
}

// ---------------- ГРАФІК: УСІ ЛОКАЦІЇ ОДНОЧАСНО (адміністратор) ----------------
let saWeek = null;
function saOptions(workers, avail, date, slot, s, en, selected) {
  if (!avail) return workers.map(u => `<option value="${u.id}" ${u.id === selected ? 'selected' : ''}>${esc(u.name)}</option>`).join('');
  const groups = { full: [], partial: [], none: [], no: [] };
  for (const u of workers) { const e = (avail[u.id] || {})[date]; groups[avCoverage(e, date, s, en)].push({ u, e }); }
  const opt = ({ u, e }, g) => `<option value="${u.id}" data-g="${g}" class="avo-${g}" ${u.id === selected ? 'selected' : ''}>${esc(u.name)}${g === 'partial' || g === 'no' ? ' — ' + esc(avDesc(e)) : ''}</option>`;
  return ['full', 'partial', 'none', 'no'].filter(g => groups[g].length).map(g => `<optgroup label="${t('av_g_' + g)}">${groups[g].map(x => opt(x, g)).join('')}</optgroup>`).join('');
}
/** Колір списку працівника за доступністю вибраної людини: зелений — може, жовтий — частково, червоний — не може. */
function colorWho(sel) {
  if (!sel) return; sel.classList.remove('who-full', 'who-partial', 'who-no', 'who-none');
  const o = sel.selectedOptions && sel.selectedOptions[0]; if (sel.value && o && o.dataset.g) sel.classList.add('who-' + o.dataset.g);
}
document.addEventListener('change', e => { if (e.target && e.target.matches && e.target.matches('select.who')) colorWho(e.target); });
async function pageScheduleAll(el, keepMsg) {
  schView = 'all'; return pageSchedule(el);
  if (isPhone() || !isAdmin()) return pageScheduleMobile(el, 'all'); // телефон / працівник: компактні таблиці
  el.style.maxWidth = 'none'; // усі три локації на всю ширину екрана
  saWeek = saWeek || weekStart(today());
  const end = addDays(saWeek, 6);
  const locs = S.me.locations;
  const data = await Promise.all(locs.map(async l => {
    const [v, workers] = await Promise.all([api('GET', `/api/schedule/${l.id}?week=${saWeek}`), api('GET', `/api/locations/${l.id}/workers`)]);
    return { loc: v.location, v, workers, slots: ['s1', 's2', 'dl'].concat(v.location.has_restock ? ['rs'] : []) };
  }));
  const nameOf = id => { for (const d of data) { const w = d.workers.find(x => x.id === Number(id)); if (w) return w.name; } return '?'; };
  let head1 = `<th rowspan="2">${t('day')}</th>`, head2 = '';
  for (const d of data) {
    head1 += `<th colspan="${d.slots.length}" class="sa-loc">${esc(d.loc.name)} ${d.v.status === 'published' ? `<span class="pill pub">${t('published')}</span>` : `<span class="pill draft">${t('draft')}</span>`}</th>`;
    head2 += d.slots.map((sl, i) => `<th class="${i === 0 ? 'sa-first' : ''}">${slotName(sl)}</th>`).join('');
  }
  let rows = '';
  for (let i = 0; i < 7; i++) {
    const date = addDays(saWeek, i); const dw = dow(date);
    rows += `<tr class="${dw === 6 ? 'sun' : ''} ${date === today() ? 'today' : ''}"><td class="day" data-l="">${t('dow_full_' + dw)} <span class="d">${ddmm(date)}</span></td>`;
    for (const d of data) {
      const day = d.v.days[i];
      d.slots.forEach((sl, si) => {
        const c = day.cells[sl]; const [ds, de] = DEF(date, sl);
        const st = c ? c.start : ds, en = c ? c.end : de;
        const custom = c && sl !== 'dl' && (c.start !== ds || c.end !== de);
        const empty = d.v.status === 'published' && sl !== 'dl' && date >= today() && !(c && c.user_id);
        rows += `<td data-l="${esc(d.loc.name)} · ${slotName(sl)}" class="${si === 0 ? 'sa-first' : ''} ${sl === 'dl' && day.delivery_day ? 'dl-day' : ''}">
          <div class="cell sa-cell" data-loc="${d.loc.id}" data-date="${date}" data-slot="${sl}">
            <div class="row" style="gap:4px;flex-wrap:nowrap">${empty ? `<span class="excl" title="${t('warn_empty', { slot: slotName(sl) })}">!</span>` : ''}<select class="who" ${day.closed ? 'disabled' : ''}><option value="">—</option>${saOptions(d.workers, d.v.avail, date, sl, st, en, c && c.user_id)}${c && c.user_id && !d.workers.some(u => u.id === c.user_id) ? `<option value="${c.user_id}" selected>${esc(c.name)}</option>` : ''}</select>
            ${sl !== 'dl' ? `<button class="sm tbtn" type="button" title="${t('custom_time')}">⏱</button>` : ''}</div>
            ${sl !== 'dl' ? `<div class="times" style="${custom ? '' : 'display:none'}"><input type="time" class="st" value="${hm(st)}" ${day.closed ? 'disabled' : ''}>–<input type="time" class="en" value="${hm(en)}" ${day.closed ? 'disabled' : ''}></div>` : ''}
            ${c && c.cancelled ? `<span class="small red">✕ ${t('cancelled')}</span>` : ''}${c && c.user_id ? adjBadge(d.v.adj, date, c.user_id) : ''}${sl !== 'dl' && day.cells[sl + 'x'] ? splitLine(day.cells[sl + 'x'], false) : ''}
            <span class="small red sa-conf"></span>
          </div></td>`;
      });
    }
    rows += '</tr>';
  }
  el.innerHTML = `<div class="row" style="justify-content:space-between"><h1>${t('nav_schedule_all')}: ${ddmm(saWeek)} – ${ddmm(end)}.${end.slice(0, 4)}</h1>
      <div class="row"><button id="sw1">‹</button><button id="sw0">${t('this_week')}</button><button id="sw2">›</button></div></div>
    ${schedToggle('all')}<p class="small mute">${t('sched_all_help')}</p><div id="sa-msg">${keepMsg || ''}</div>
    <div class="tbl-wrap"><table class="t sch schall"><thead><tr>${head1}</tr><tr>${head2}</tr></thead><tbody>${rows}</tbody></table></div>
    <div class="row" style="margin-top:12px"><button id="sacopy">${t('copy_prev_week_all')}</button><span class="grow"></span>
      <button id="sasave" class="pri">${t('save_all_locs')}</button>${data.some(d => d.v.status !== 'published') ? `<button id="sapub" class="pri">${t('publish_all_locs')}</button>` : ''}</div>`;
  const cellsOf = locId => $$(`.sa-cell[data-loc="${locId}"]`, el);
  const val = c => ({ date: c.dataset.date, slot: c.dataset.slot, user_id: $('.who', c).value || null, start: $('.st', c) ? $('.st', c).value : null, end: $('.en', c) ? $('.en', c).value : null });
  // одна людина не може бути одночасно на двох змінах / локаціях — підсвічуємо одразу
  const markConflicts = () => markDayDuplicates($$('.sa-cell', el).map(c => ({ el: c, date: c.dataset.date, slot: c.dataset.slot, loc: (locs.find(l => l.id === Number(c.dataset.loc)) || {}).name, user_id: Number($('.who', c).value) || null })), {}, '.sa-conf');
  $$('.sa-cell', el).forEach(c => {
    const tb = $('.tbtn', c); if (tb) tb.onclick = () => { const x = $('.times', c); x.style.display = x.style.display === 'none' ? '' : 'none'; };
    const other = slot => $(`.sa-cell[data-loc="${c.dataset.loc}"][data-date="${c.dataset.date}"][data-slot="${slot}"]`, el);
    const st = $('.st', c), en = $('.en', c);
    if (c.dataset.slot === 's1' && en) en.addEventListener('change', () => { const o = other('s2'); if (o) { $('.st', o).value = en.value; $('.times', o).style.display = ''; } });
    if (c.dataset.slot === 's2' && st) st.addEventListener('change', () => { const o = other('s1'); if (o) { $('.en', o).value = st.value; $('.times', o).style.display = ''; } });
    c.addEventListener('change', markConflicts);
    const sel = $('.who', c); const dd = data.find(x => String(x.loc.id) === c.dataset.loc);
    if (sel) sel.addEventListener('change', () => autoFitCell(c, dd && dd.v.avail));
  });
  markConflicts();
  const go = w => { saWeek = w; pageScheduleAll(el); };
  $('#sw1', el).onclick = () => go(addDays(saWeek, -7)); $('#sw2', el).onclick = () => go(addDays(saWeek, 7)); $('#sw0', el).onclick = () => go(weekStart(today()));
  $('#sacopy', el).onclick = async () => {
    for (const d of data) {
      const pv = await api('GET', `/api/schedule/${d.loc.id}?week=${addDays(saWeek, -7)}`);
      pv.days.forEach((pd_, i) => {
        const date = addDays(saWeek, i);
        for (const sl of d.slots) {
          const c = $(`.sa-cell[data-loc="${d.loc.id}"][data-date="${date}"][data-slot="${sl}"]`, el); if (!c || $('.who', c).disabled) continue;
          const src = pd_.cells[sl];
          $('.who', c).value = src && src.plan_user_id ? String(src.plan_user_id) : '';
          if (sl !== 'dl') { const [ds, de] = DEF(date, sl); const s0 = src && src.plan_start != null ? src.plan_start : ds, e0 = src && src.plan_end != null ? src.plan_end : de; $('.st', c).value = hm(s0); $('.en', c).value = hm(e0); $('.times', c).style.display = (s0 !== ds || e0 !== de) ? '' : 'none'; }
        }
      });
    }
    markConflicts(); toast(t('copied_check'));
  };
  const saveAll = async publish => {
    if ($$('.dup-bad', el).length && !confirm(t('dup_confirm'))) return;
    const warns = [];
    for (const d of data) if (d.v.avail) { S.workers = d.workers; warns.push(...availWarnings(d.v.avail, cellsOf(d.loc.id).map(val)).map(w => `${d.loc.name}: ${w.replace(/^• /, '')}`)); }
    if (warns.length && !confirm(t('av_warn_confirm') + '\n\n' + warns.map(w => '• ' + w).join('\n'))) return;
    const results = []; let allOk = true;
    for (const d of data) {
      try { await api('PUT', `/api/schedule/${d.loc.id}`, { week: saWeek, cells: cellsOf(d.loc.id).map(val), publish: publish && d.v.status !== 'published' }); results.push(`<div class="okbox">✓ ${esc(d.loc.name)}: ${publish && d.v.status !== 'published' ? t('published_ok') : t('saved')}</div>`); }
      catch (e) { allOk = false; results.push(`<div><b>${esc(d.loc.name)}</b>${errBox(e)}</div>`); }
    }
    await loadWorkers(); // повернути список працівників поточної локації
    if (allOk) { toast(publish ? t('published_ok') : t('saved')); pageScheduleAll(el, results.join('')); }
    else { $('#sa-msg', el).innerHTML = results.join(''); $('#sa-msg', el).scrollIntoView({ behavior: 'smooth' }); }
  };
  $('#sasave', el).onclick = () => saveAll(false);
  if ($('#sapub', el)) $('#sapub', el).onclick = () => { if (confirm(t('publish_q'))) saveAll(true); };
}

// ---------------- ГРАФІК (адміністратор, комп'ютер): ОДИН РЕДАКТОР ДЛЯ ОДНІЄЇ АБО ВСІХ ЛОКАЦІЙ ----------------
let schView = (() => { try { return localStorage.getItem('schView'); } catch (e) { return null; } })();
/** 'all' — усі локації разом, 'single' — лише вибрана (поточна) локація. Адміністратор за замовчуванням бачить усі. */
function schMode() {
  const many = isAdmin() || S.me.locations.length > 1;
  if (schView === 'all' && many) return 'all';
  if (schView === 'single' || !many) return 'single';
  return isAdmin() ? 'all' : 'single';
}
window.schGo = async (mode, locId) => {
  if (mobDirty && !confirm(t('unsaved_q'))) return;
  schView = mode; try { localStorage.setItem('schView', mode); } catch (e) { /* ignore */ }
  schWeek = saWeek = schWeek || saWeek || null;
  if (locId && locId !== S.loc) { S.loc = locId; sessionStorage.setItem('loc', S.loc); await loadWorkers(); }
  if (location.hash === '#/schedule') route(); else location.hash = '#/schedule';
};
const PART_SLOTS = ['s1', 's2', 'rs'];
async function pageScheduleDesk(el, mode, keepMsg) {
  const multi = mode === 'all';
  el.style.maxWidth = '';
  const week = schWeek = saWeek = (schWeek || saWeek || weekStart(today()));
  const end = addDays(week, 6);
  const locList = multi ? S.me.locations : [curLoc()];
  const data = await Promise.all(locList.map(async l => {
    const [v, workers] = await Promise.all([api('GET', `/api/schedule/${l.id}?week=${week}`), api('GET', `/api/locations/${l.id}/workers`)]);
    const wmap = {}; (v.warnings || []).forEach(w => { if (w.kind === 'empty') wmap[w.date + ':' + w.slot] = w; if (w.kind === 'delivery') wmap[w.date + ':dl'] = w; });
    return { loc: v.location, v, workers, wmap, slots: ['s1', 's2', 'dl'].concat(v.location.has_restock ? ['rs'] : []) };
  }));
  const D = {}; data.forEach(d => { D[d.loc.id] = d; });
  const opts = (d, date, sl, s, e, sel, selName) => `<option value="">—</option>${saOptions(d.workers, d.v.avail, date, sl, s, e, sel)}${sel && !d.workers.some(u => u.id === sel) ? `<option value="${sel}" selected>${esc(selName || '?')}</option>` : ''}`;
  const planChg = c => c && c.plan_user_id && (c.plan_user_id !== c.user_id || c.plan_start !== c.start || c.plan_end !== c.end) ? `<span class="chg">${t('plan')}: ${esc(c.plan_name)} ${hm(c.plan_start)}–${hm(c.plan_end)}</span>` : '';
  // друга (третя…) людина в тій самій зміні: «з 17:30 — інша людина»
  const partHtml = (d, day, sl, p, s, e) => {
    const dis = day.closed ? 'disabled' : '';
    return `<div class="part" data-pid="${p && p.id ? p.id : ''}">
      <div class="row" style="gap:4px;flex-wrap:nowrap"><select class="who" ${dis}>${opts(d, day.date, sl, s, e, p && p.user_id, p && p.name)}</select>${!day.closed ? `<button type="button" class="sm pdel" title="${t('part_remove')}">✕</button>` : ''}</div>
      <div class="ptimes"><input type="time" class="st" value="${hm(s)}" ${dis}>–<input type="time" class="en" value="${hm(e)}" ${dis}></div>
      ${p && p.cancelled ? `<span class="small red rst-l">✕ ${t('cancelled')} <button type="button" class="sm" data-prestore="1">↩ ${t('restore_shift')}</button></span>` : ''}${p && p.user_id ? adjBadge(d.v.adj, day.date, p.user_id) : ''}${planChg(p)}
      ${p && p.id && p.user_id && !day.closed && d.v.status === 'published' ? `<div class="acts"><button class="sm" data-fix="${d.loc.id}|${p.id}">${t('fact')}</button></div>` : ''}
      <span class="small red dup-msg"></span></div>`;
  };
  const cellHtml = (d, day, sl, first) => {
    const c = day.cells[sl]; const date = day.date; const w = d.wmap[date + ':' + sl];
    const [ds, de] = DEF(date, sl);
    const x = sl !== 'dl' ? day.cells[sl + 'x'] : null;
    const st = c ? c.start : ds, en = c ? c.end : de;
    const custom = (c && sl !== 'dl' && (c.start !== ds || c.end !== de)) || x;
    const dis = day.closed ? 'disabled' : '';
    const pub = d.v.status === 'published';
    return `<td data-l="${multi ? esc(d.loc.name) + ' · ' : ''}${slotName(sl)}" class="sl-${sl} ${first && multi ? 'sa-first' : ''} ${sl === 'dl' && day.delivery_day ? 'dl-day' : ''}">
      <div class="cell sa-cell ${c && c.user_id ? '' : 'empty'}" data-loc="${d.loc.id}" data-date="${date}" data-slot="${sl}">
      <div class="row" style="gap:4px;flex-wrap:nowrap">${w ? `<span class="excl" title="${esc(w.text)}">!</span>` : ''}<select class="who" ${dis}>${opts(d, date, sl, st, en, c && c.user_id, c && c.name)}</select></div>
      ${sl !== 'dl' && !custom && c && c.user_id ? `<div class="tm-l">${hm(st)}–${hm(en)}</div>` : ''}
      ${sl !== 'dl' ? `<div class="times" style="${custom ? '' : 'display:none'}"><input type="time" class="st" value="${hm(st)}" ${dis}>–<input type="time" class="en" value="${hm(en)}" ${dis}></div>` : ''}
      ${c && c.cancelled ? `<span class="small red rst-l">✕ ${t('cancelled')} <button type="button" class="sm" data-restore="1">↩ ${t('restore_shift')}</button></span>` : ''}${c && c.user_id ? adjBadge(d.v.adj, date, c.user_id) : ''}${planChg(c)}
      ${sl === 'dl' && day.delivery && day.delivery.pallets != null ? `<div class="small pl-line">${pal(day.delivery.pallets)} ${t('pallets_short')} (${esc(day.delivery.name)})${day.delivery.photos && day.delivery.photos.length ? ` <button type="button" class="ph-l" data-dphd="${d.loc.id}|${date}">📷 ${day.delivery.photos.length}</button>` : ` <span class="red">${t('pal_no_photo')}</span>`}</div>` : ''}
      ${w ? `<span class="small red">${esc(w.text)}</span>` : ''}<span class="small red dup-msg"></span>
      ${x ? partHtml(d, day, sl, x, x.start, x.end) : ''}
      ${trLines(day, sl, !day.closed)}
      <div class="acts">${sl !== 'dl' ? `<button class="sm tbtn" type="button" title="${t('custom_time')}">⏱ ${t('sch_time_btn')}</button>` : ''}${c && c.id && c.user_id && !day.closed && sl !== 'dl' && pub ? `<button class="sm" data-fix="${d.loc.id}|${c.id}">${t('fact')}</button>` : ''}
        ${PART_SLOTS.includes(sl) && !day.closed ? `<button class="sm addpart" type="button" title="${t('part_help')}" ${x ? 'style="display:none"' : ''}>${t('part_add')}</button>` : ''}
        ${PART_SLOTS.includes(sl) && !day.closed ? `<button class="sm" type="button" data-tr="${d.loc.id}|${date}|${sl}" title="${t('tr_add_help')}">${t('tr_add_btn')}</button>` : ''}
        ${pub && sl === 'dl' && !day.closed && (c || day.delivery) && date <= today() ? `<button class="sm" data-pal="${d.loc.id}|${date}" title="${t('pallets_count')}">${t('ct_pallets_btn')}</button>` : ''}</div>
    </div></td>`;
  };
  // таблиці: кожна локація окремо (одна під одною), заокруглені видовжені клітинки — як у компактному вигляді
  const hint = sl => sl === 'dl' ? t('dl_any_day') : sl === 'rs' ? '18:00–23:00' : sl === 's1' ? '06:00/08:00–14:30' : '14:30–23:00';
  const tableFor = d => {
    let rows = '';
    for (let i = 0; i < 7; i++) {
      const date = addDays(week, i); const dw = dow(date); const day = d.v.days[i];
      rows += `<tr class="${dw === 6 ? 'sun' : ''} ${date === today() ? 'today' : ''}"><td class="day" data-l=""><span class="dn">${t('dow_full_' + dw)}</span><span class="d">${ddmm(date)}</span>${date === today() ? `<span class="today-b">${t('sch_today')}</span>` : ''}${day.closed ? `<span class="small mute">${t('sch_closed')}</span>` : ''}<a href="#/shiftcards" class="small dcard" onclick="sessionStorage.setItem('cardDate','${date}');S.loc=${d.loc.id}">${t('sch_card')}</a></td>`;
      d.slots.forEach(sl => { rows += cellHtml(d, day, sl, false); });
      rows += '</tr>';
    }
    return `<div class="dsk-box">${multi ? `<div class="ct-title"><b>${esc(d.loc.name)}</b>${d.v.status === 'published' ? `<span class="pill pub">${t('published')}</span>` : `<span class="pill draft">${t('draft')}</span>`}</div>` : ''}
      <div class="tbl-wrap"><table class="t sch schc dsk"><thead><tr><th class="dh"></th>${d.slots.map(sl => `<th>${slotName(sl)}<small>${hint(sl)}</small></th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div></div>`;
  };
  const anyDraft = data.some(d => d.v.status !== 'published');
  const status1 = !multi ? `<div class="row" style="margin-bottom:6px">${data[0].v.status === 'published' ? `<span class="pill pub">${t('published')}</span>` : `<span class="pill draft">${t('draft')}</span>`}<span class="small mute">${t('sched_rules_info')}</span></div>` : '';
  el.innerHTML = `<div id="schd"><div class="row" style="justify-content:space-between"><h1>${t('nav_schedule')}${multi ? ' · ' + t('sched_all_locs_short') : ''}: ${ddmm(week)} – ${ddmm(end)}.${end.slice(0, 4)}</h1>
      <div class="row"><button id="wprev">‹</button><button id="wnow">${t('this_week')}</button><button id="wnext">›</button></div></div>
    ${status1}${schedToggle(mode)}<p class="small mute">${t('sched_unified_help')}</p><div id="sch-err">${keepMsg || ''}</div>
    <p class="small"><a href="javascript:void 0" onclick="setSchEditor('compact')">${t('sch_compact_view')}</a></p>
    ${data.map(tableFor).join('')}
    <div class="row" style="margin-top:12px"><button id="copyprev">${multi ? t('copy_prev_week_all') : t('copy_prev_week')}</button><span class="grow"></span>
      <button id="save" class="${!anyDraft ? 'pri' : ''}">${multi ? t('save_all_locs') : (anyDraft ? t('save_draft') : t('save_published'))}</button>${anyDraft ? `<button id="publish" class="pri">${multi ? t('publish_all_locs') : t('publish')}</button>` : ''}
      <button id="addadj">⏱ ${t('add_extra_admin')}</button></div><p class="small mute">${t('sched_admin_help')}</p></div>`;
  bindPhotoView(el);
  const reload = msg => pageScheduleDesk(el, mode, msg);
  const go = w => { schWeek = saWeek = w; reload(); };
  $('#wprev', el).onclick = () => go(addDays(week, -7)); $('#wnext', el).onclick = () => go(addDays(week, 7)); $('#wnow', el).onclick = () => go(weekStart(today()));

  const cellOf = (loc, date, sl) => $(`.cell[data-loc="${loc}"][data-date="${date}"][data-slot="${sl}"]`, el);
  const mainEl = (c, cls) => [...c.querySelectorAll('.' + cls)].find(x => !x.closest('.part'));
  const partOf = c => $('.part', c);
  const lastEnd = c => { const p = partOf(c); return p ? $('.en', p) : mainEl(c, 'en'); };
  const showTimes = c => { const x = $('.times', c); if (x) x.style.display = ''; };
  const dupCheck = () => {
    const entries = [];
    $$('.cell[data-slot]', el).forEach(c => {
      const ln = D[c.dataset.loc].loc.name;
      entries.push({ el: c, date: c.dataset.date, slot: c.dataset.slot, loc: ln, user_id: Number(mainEl(c, 'who').value) || null });
      const p = partOf(c); if (p) entries.push({ el: p, date: c.dataset.date, slot: c.dataset.slot, loc: ln, user_id: Number($('.who', p).value) || null });
    });
    markDayDuplicates(entries, multi ? {} : (data[0].v.elsewhere || {}));
  };
  const addPart = (c, p) => {
    const d = D[c.dataset.loc]; const day = d.v.days.find(x => x.date === c.dataset.date); const sl = c.dataset.slot;
    const en = mainEl(c, 'en'), stt = mainEl(c, 'st');
    const s0 = parseHM(stt.value), e0 = parseHM(en.value);
    let at = p ? p.start : (sl === 's2' ? 1080 : sl === 'rs' ? 1200 : Math.round((s0 + e0) / 2 / 30) * 30);
    at = Math.max(s0 + 30, Math.min(e0 - 30, at));
    const pe = p ? p.end : e0;
    $('.acts', c).insertAdjacentHTML('beforebegin', partHtml(d, day, sl, p && p.user_id ? { user_id: p.user_id, name: p.name } : null, at, pe));
    en.value = hm(at); showTimes(c);
    $('.addpart', c).style.display = 'none';
    dupCheck();
  };
  const removePart = c => {
    const p = partOf(c); if (!p) return;
    mainEl(c, 'en').value = $('.en', p).value; p.remove();
    const b = $('.addpart', c); if (b) b.style.display = '';
    dupCheck();
  };
  // події (делегування — працює і для доданих частин)
  $('#schd', el).addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const c = b.closest('.cell');
    if (b.classList.contains('tbtn')) { const x = $('.times', c); x.style.display = x.style.display === 'none' ? '' : 'none'; }
    else if (b.classList.contains('addpart')) addPart(c);
    else if (b.classList.contains('pdel')) removePart(c);
    else if (b.dataset.restore) { c.dataset.restore = '1'; b.closest('.rst-l').innerHTML = `↩ ${t('restore_pending')}`; }
    else if (b.dataset.prestore) { const p = b.closest('.part'); p.dataset.restore = '1'; b.closest('.rst-l').innerHTML = `↩ ${t('restore_pending')}`; }
    else if (b.dataset.fix) { const [loc, id] = b.dataset.fix.split('|'); fixShiftModal(D[loc].v, Number(id), () => reload(), D[loc].workers); }
    else if (b.dataset.pal) { const [loc, date] = b.dataset.pal.split('|'); palletModal(date, D[loc].v, () => reload(), D[loc].workers, Number(loc)); }
    else if (b.dataset.tr) { const [loc, date, sl] = b.dataset.tr.split('|'); trainingModal(Number(loc), date, sl, D[loc].workers, () => reload()); }
    else if (b.dataset.trdel) trainingDelete(Number(b.dataset.trdel), () => reload());
    else if (b.dataset.dphd) { const [loc, date] = b.dataset.dphd.split('|'); const dd = D[loc]; const day = dd.v.days.find(x => x.date === date);
      palPhotosModal(day.delivery.photos, `${t('pal_photos')} · ${dd.loc.name} · ${t('dow_full_' + dow(date))} ${ddmm(date)} · ${pal(day.delivery.pallets)} ${t('pallets_short')} (${day.delivery.name})`); }
  });
  $$('.cell[data-slot]', el).forEach(c => {
    const sl = c.dataset.slot;
    mainEl(c, 'who').addEventListener('change', () => autoFitCell(c, D[c.dataset.loc].v.avail));
    $$('select.who', c).forEach(colorWho);
    c.addEventListener('change', e => {
      const tg = e.target; const p = partOf(c);
      // кінець першої людини = початок наступної (і навпаки)
      if (p && tg === mainEl(c, 'en')) $('.st', p).value = tg.value;
      if (p && tg === $('.st', p)) mainEl(c, 'en').value = tg.value;
      // передача зміни: кінець 1-ї зміни (останньої людини) = початок 2-ї
      if (sl === 's1' && tg === lastEnd(c)) { const o = cellOf(c.dataset.loc, c.dataset.date, 's2'); if (o) { mainEl(o, 'st').value = tg.value; showTimes(o); } }
      if (sl === 's2' && tg === mainEl(c, 'st')) { const o = cellOf(c.dataset.loc, c.dataset.date, 's1'); if (o) { lastEnd(o).value = tg.value; showTimes(o); } }
      dupCheck();
    });
  });
  dupCheck();
  const collect = locId => {
    const out = [];
    $$(`.cell[data-loc="${locId}"]`, el).forEach(c => {
      const date = c.dataset.date, sl = c.dataset.slot; const p = partOf(c);
      const pUser = p ? $('.who', p).value || null : null;
      const st = mainEl(c, 'st'), en = mainEl(c, 'en');
      out.push({ restore: c.dataset.restore === '1', date, slot: sl, user_id: mainEl(c, 'who').value || null, start: st ? st.value : null, end: en ? (p && !pUser ? $('.en', p).value : en.value) : null });
      if (PART_SLOTS.includes(sl)) out.push(p && pUser ? { restore: p.dataset.restore === '1', date, slot: sl + 'x', user_id: pUser, start: $('.st', p).value, end: $('.en', p).value } : { date, slot: sl + 'x', user_id: null });
    });
    return out;
  };
  const save = async publish => {
    if ($$('.dup-bad', el).length && !confirm(t('dup_confirm'))) return;
    const warns = [];
    for (const d of data) if (d.v.avail) { S.workers = d.workers; warns.push(...availWarnings(d.v.avail, collect(d.loc.id).map(x => ({ ...x, slot: x.slot.replace(/x$/, '') }))).map(w => multi ? `• ${d.loc.name}: ${w.replace(/^• /, '')}` : w)); }
    await loadWorkers();
    if (warns.length && !confirm(t('av_warn_confirm') + '\n\n' + warns.join('\n'))) return;
    const results = []; let ok = true;
    for (const d of data) {
      const pub = publish && d.v.status !== 'published';
      try { await api('PUT', `/api/schedule/${d.loc.id}`, { week, cells: collect(d.loc.id), publish: pub, parts: true }); results.push(`<div class="okbox">✓ ${esc(d.loc.name)}: ${pub ? t('published_ok') : t('saved')}</div>`); }
      catch (e) { ok = false; results.push(`<div><b>${esc(d.loc.name)}</b>${errBox(e)}</div>`); }
    }
    if (ok) { toast(publish ? t('published_ok') : t('saved')); reload(multi ? results.join('') : ''); }
    else { $('#sch-err', el).innerHTML = results.join(''); $('#sch-err', el).scrollIntoView({ behavior: 'smooth' }); }
  };
  $('#save', el).onclick = () => save(false);
  if ($('#publish', el)) $('#publish', el).onclick = () => { if (confirm(t('publish_q'))) save(true); };
  $('#addadj', el).onclick = () => adjModal(() => reload());
  $('#copyprev', el).onclick = async () => {
    for (const d of data) {
      const pv = await api('GET', `/api/schedule/${d.loc.id}?week=${addDays(week, -7)}`);
      pv.days.forEach((pd_, i) => {
        const date = addDays(week, i);
        for (const sl of d.slots) {
          const c = cellOf(d.loc.id, date, sl); if (!c || mainEl(c, 'who').disabled) continue;
          const src = pd_.cells[sl];
          mainEl(c, 'who').value = src && src.plan_user_id ? String(src.plan_user_id) : '';
          if (sl === 'dl') continue;
          removePart(c);
          const [ds, de] = DEF(date, sl); const s0 = src && src.plan_start != null ? src.plan_start : ds, e0 = src && src.plan_end != null ? src.plan_end : de;
          mainEl(c, 'st').value = hm(s0); mainEl(c, 'en').value = hm(e0); $('.times', c).style.display = (s0 !== ds || e0 !== de) ? '' : 'none';
          const sx = pd_.cells[sl + 'x'];
          if (sx && sx.plan_user_id) { mainEl(c, 'en').value = hm(sx.plan_end); addPart(c, { user_id: sx.plan_user_id, name: sx.plan_name, start: sx.plan_start, end: sx.plan_end }); }
        }
      });
    }
    dupCheck(); toast(t('copied_check'));
  };
}

const SLOT_ICON = { s1: '', s2: '', dl: '', rs: '' };

// ---------------- ОДНА ЛЮДИНА — ОДИН ЗАПИС НА ДЕНЬ (підсвітка) ----------------
/**
 * entries: [{el, date, slot, loc, user_id}] — клітинки на екрані; elsewhere: {date: [{user_id, loc, slot}]} — інші локації з сервера.
 * Якщо людина того самого дня записана ще кудись (будь-яка зміна, доставка, докладка, будь-яка локація) — клітинка червона з підписом,
 * а в списках вибору цього дня така людина позначена 🔴.
 */
function markDayDuplicates(entries, elsewhere, msgSel = '.dup-msg') {
  const where = x => `${x.loc} · ${slotName(x.slot)}`;
  const byDay = {};
  for (const e of entries) if (e.user_id) (byDay[e.date + ':' + e.user_id] = byDay[e.date + ':' + e.user_id] || []).push(e);
  for (const [date, list] of Object.entries(elsewhere)) for (const x of list) (byDay[date + ':' + x.user_id] = byDay[date + ':' + x.user_id] || []).push({ ...x, date });
  for (const e of entries) {
    e.el.classList.remove('dup-bad', 'sa-bad');
    const m = $(msgSel, e.el); if (m) m.textContent = '';
    if (!e.user_id) continue;
    const all_ = byDay[e.date + ':' + e.user_id].filter(x => x !== e);
    const okDl = x => x.loc === e.loc && (x.slot === 'dl') !== (e.slot === 'dl'); // зміна + доставка в тій самій локації — нормально
    const others = all_.filter(x => !okDl(x));
    if (all_.length && !others.length && m) { m.textContent = e.slot === 'dl' ? t('dl_on_own_shift') : t('shift_plus_dl'); m.classList.add('dup-ok'); continue; }
    if (m) m.classList.remove('dup-ok');
    if (!others.length) continue;
    e.el.classList.add('dup-bad');
    if (m) m.textContent = t('dup_already', { where: others.map(where).join(', ') });
  }
  // позначки у списках вибору
  for (const e of entries) {
    const sel = $('select.who', e.el); if (!sel) continue;
    for (const o of sel.options) {
      if (!o.value) continue;
      if (o.dataset.base == null) o.dataset.base = o.textContent;
      const others = (byDay[e.date + ':' + o.value] || []).filter(x => x !== e && x.el !== e.el && !(x.loc === e.loc && (x.slot === 'dl') !== (e.slot === 'dl')));
      const nm = o.dataset.base.replace(/^(✅|🟡|⛔|▫️) /u, '');
      // вибрана людина — коротко «🔴 Ім'я» (пояснення під клітинкою), інші в списку — з підказкою, де вже записані
      o.textContent = !others.length ? o.dataset.base : (o.value === sel.value ? nm : `${nm} — ${t('dup_already', { where: others.map(where).join(', ') })}`);
    }
  }
}

// ---------------- ГРАФІК НА ТЕЛЕФОНІ: КОМПАКТНІ ТАБЛИЦІ + ПЕРЕМИКАЧ ЛОКАЦІЙ ----------------
const isPhone = () => window.matchMedia('(max-width: 760px)').matches;
const schEditor = () => { try { return localStorage.getItem('schEditor') || 'compact'; } catch (e) { return 'compact'; } };
window.setSchEditor = v => { try { localStorage.setItem('schEditor', v); } catch (e) {} route(); };
/** Фото палет на весь екран (з телефону й ноутбука). */
function palPhotosModal(photos, title) {
  modal(`<h2 style="margin-top:0">${esc(title || t('pal_photos'))}</h2>${photos.map(p => `<p style="margin:0 0 10px"><img src="/api/deliveries/photo/${p.id}" style="width:100%;border-radius:10px" alt=""><br><a href="/api/deliveries/photo/${p.id}" target="_blank" rel="noopener" class="small">${t('report_open_new')} ↗</a></p>`).join('')}<div class="row end"><button onclick="closeModal()">${t('ct_close')}</button></div>`, true);
}
/** Перемикач «Ця локація / Усі локації» (адміністратор — завжди; працівник — якщо має кілька локацій). */
function schedToggle(mode) {
  if (!isAdmin() && S.me.locations.length < 2) return '';
  return `<div class="seg schtoggle"><button type="button" class="${mode === 'all' ? 'on' : ''}" onclick="schGo('all')">${isAdmin() ? t('sched_all_locs_short') : t('sched_my_locs')}</button>${S.me.locations.map(l => `<button type="button" class="${mode === 'single' && l.id === S.loc ? 'on' : ''}" onclick="schGo('single',${l.id})">${esc(l.name.replace(/\s*\d+[a-zA-Z]?$/, ''))}</button>`).join('')}</div>`;
  return `<div class="seg schtoggle"><a href="#/schedule" class="${mode === 'single' ? 'on' : ''}" onclick="if(saWeek)schWeek=saWeek">📍 ${t('sched_one_loc')}</a><a href="#/scheduleall" class="${mode === 'all' ? 'on' : ''}" onclick="if(schWeek)saWeek=schWeek">🗂 ${isAdmin() ? t('sched_all_locs_short') : t('sched_my_locs')}</a></div>`;
}
const SLOT_TIMES = { s1: '6:00–14:30', s2: '14:30–23:00', dl: '', rs: '18–23' };
let mobDirty = false, mobPendingSplit = null;
const mobGuests = new Set(), mobGuestNames = {}; // працівники з інших локацій, яких адміністратор підтвердив
async function pageScheduleMobile(el, mode) {
  const single = mode === 'single';
  let week = schWeek = saWeek = (schWeek || saWeek || weekStart(today()));
  const admin = isAdmin();
  const locList = single ? [curLoc()] : S.me.locations;
  const data = await Promise.all(locList.map(async l => {
    const [v, workers] = await Promise.all([api('GET', `/api/schedule/${l.id}?week=${week}`), admin ? api('GET', `/api/locations/${l.id}/workers`) : Promise.resolve([])]);
    return { loc: v.location, v, workers, slots: ['s1', 's2', 'dl'].concat(v.location.has_restock ? ['rs'] : []) };
  }));
  const names = {};
  for (const d of data) { d.workers.forEach(w => names[w.id] = w.name); d.v.days.forEach(day => Object.values(day.cells).forEach(c => { if (c.user_id) names[c.user_id] = c.name; })); }
  Object.assign(names, mobGuestNames); // працівники з інших локацій, додані з підтвердженням
  const locName = id => (data.find(d => String(d.loc.id) === String(id)) || {}).loc.name;
  // стан клітинок: "loc|date|slot" -> {user_id, start, end, id, cancelled}
  const st = {};
  for (const d of data) d.v.days.forEach(day => d.slots.forEach(sl => {
    const c = day.cells[sl];
    st[`${d.loc.id}|${day.date}|${sl}`] = c && c.user_id ? { user_id: c.user_id, start: c.start, end: c.end, id: c.id, cancelled: c.cancelled } : { user_id: null, start: null, end: null, id: c && c.id };
  }));
  mobDirty = false;
  const dupInfo = () => {
    const byDay = {}; const add = (key, e) => (byDay[key] = byDay[key] || []).push(e);
    for (const [k, c] of Object.entries(st)) if (c.user_id) { const [loc, date, sl] = k.split('|'); add(date + ':' + c.user_id, { k, ln: locName(loc), sl, where: `${locName(loc)} · ${slotName(sl)}` }); }
    if (single && data[0].v.elsewhere) for (const [date, list] of Object.entries(data[0].v.elsewhere)) for (const x of list) add(date + ':' + x.user_id, { k: null, ln: x.loc, sl: x.slot, where: `${x.loc} · ${slotName(x.slot)}` });
    const out = {};
    // зміна + доставка в тій самій локації — нормально (людина на своїй зміні приймає доставу)
    const okPair = (a, b) => a.ln === b.ln && (a.sl === 'dl') !== (b.sl === 'dl');
    for (const list of Object.values(byDay)) if (list.length > 1) for (const e of list) if (e.k) { const o = list.filter(x => x !== e && !okPair(x, e)); if (o.length) out[e.k] = o.map(x => x.where); }
    return { out, byDay };
  };
  const table = d => {
    if (d.v.status === 'hidden') return `<div class="card mute"><b>${esc(d.loc.name)}</b>: ${t('schedule_hidden')}</div>`;
    const dup = admin ? dupInfo().out : {};
    let h = `<div class="ct-box"><div class="ct-title"><b>${esc(d.loc.name)}</b>${admin ? (d.v.status === 'published' ? `<span class="pill pub">${t('published')}</span>` : `<span class="pill draft">${t('draft')}</span>`) : ''}</div>
      <table class="ct"><thead><tr><th class="ct-day"></th>${d.slots.map(sl => `<th>${t('slot_short_' + sl)}${SLOT_TIMES[sl] ? `<small>${SLOT_TIMES[sl]}</small>` : ''}</th>`).join('')}</tr></thead><tbody>`;
    d.v.days.forEach(day => {
      h += `<tr class="${day.dow === 6 ? 'sun' : ''} ${day.date === today() ? 'today' : ''}"><th class="ct-day">${t('dow_' + day.dow)}<small>${ddmm(day.date)}${day.dow === 6 ? ' · 8:00' : ''}</small></th>`;
      d.slots.forEach(sl => {
        const k = `${d.loc.id}|${day.date}|${sl}`; const c = st[k];
        const tl = c.user_id && sl !== 'dl' ? timeLabel({ date: day.date, slot: sl, start: c.start, end: c.end }) : '';
        const empty = admin && d.v.status === 'published' && sl !== 'dl' && day.date >= today() && !c.user_id;
        const mine = c.user_id === S.me.user.id;
        const phs = sl === 'dl' && day.delivery && day.delivery.photos ? day.delivery.photos : [];
        const pl = sl === 'dl' && day.delivery && day.delivery.pallets != null ? `<small>${pal(day.delivery.pallets)} ${t('pallets_short')}</small>${phs.length ? `<button type="button" class="ph-l" data-phd="${d.loc.id}|${day.date}" title="${t('pal_photos')}">📷 ${phs.length}</button>` : (admin ? `<small class="red">${t('pal_no_photo')}</small>` : '')}` : '';
        const drate = sl !== 'dl' && d.v.rates && d.v.rates[day.date] ? d.v.rates[day.date][sl] : null;
        h += `<td class="ctc ${dup[k] ? 'ct-dup' : ''} ${empty ? 'ct-empty' : ''} ${mine ? 'ct-mine' : ''} ${admin && !day.closed ? 'ct-edit' : ''}" data-k="${k}">${empty ? '<b class="red">! </b>' : ''}${c.user_id ? `<span class="${c.cancelled ? 'cancel' : ''}">${esc(names[c.user_id] || '?')}</span>` : (admin && !day.closed ? '<span class="ct-plus">+</span>' : '<span class="mute">—</span>')}${tl ? `<small>${esc(tl)}</small>` : ''}${drate ? `<small class="ct-rate">💰 ${String(drate).replace('.', ',')} zł</small>` : ''}${sl !== 'dl' && day.cells[sl + 'x'] ? `<small class="split-m ${day.cells[sl + 'x'].user_id === S.me.user.id ? 'me-x' : ''}">→ ${esc(day.cells[sl + 'x'].name)} ${t('from_time', { t: hm(day.cells[sl + 'x'].start) })}</small>` : ''}${pl}${(day.training || []).filter(x => x.slot === sl).map(x => `<small class="tr-m ${x.user_id === S.me.user.id ? 'me-x' : ''}">${t('tr_short')}: ${esc(x.name)} ${trTime(x)}</small>`).join('')}${admin && c.user_id ? adjBadge(d.v.adj, day.date, c.user_id) : ''}</td>`;
      });
      h += '</tr>';
    });
    return h + '</tbody></table></div>';
  };
  const cellsFor = d => { const out = []; d.v.days.forEach(day => d.slots.forEach(sl => { const c = st[`${d.loc.id}|${day.date}|${sl}`]; out.push({ date: day.date, slot: sl, user_id: c.user_id || null, start: c.user_id && c.start != null ? hm(c.start) : null, end: c.user_id && c.end != null ? hm(c.end) : null, restore: !!c.restore }); })); return out; };
  const render = msg => {
    const end = addDays(week, 6);
    const anyDraft = data.some(d => d.v.status !== 'published' && d.v.status !== 'hidden');
    el.innerHTML = `<div class="row" style="justify-content:space-between"><h1 style="margin-bottom:6px">${t('nav_schedule')}: ${ddmm(week)} – ${ddmm(end)}</h1></div>
      ${schedToggle(mode)}
      <div class="row" style="margin:8px 0"><button id="mw1">‹</button><button id="mw0">${t('this_week')}</button><button id="mw2">›</button>${admin ? `<span class="grow"></span><button id="mtr">+ ${t('tr_add_btn')}</button>` : ''}</div>
      ${admin ? `<p class="small mute">${t('mob_tap_help')}</p>` : ''}<div id="mob-msg">${msg || ''}</div>
      ${admin && !isPhone() ? `<p class="small"><a href="javascript:void 0" onclick="setSchEditor('full')">${t('sch_full_editor')}</a> <span class="mute">— ${t('sch_full_editor_help')}</span></p>` : ''}
      <div class="ct-grid ${data.length > 1 ? 'multi' : ''}">${data.map(table).join('')}</div>
      ${admin ? `<div class="ct-spacer" style="height:76px"></div><div class="ct-bar"><button id="mcopy" class="sm">${t('mob_copy')}</button><button id="msave" class="pri">${t('save')}${data.length > 1 ? ' · ' + data.length : ''}</button>${anyDraft ? `<button id="mpub" class="pri">${t('publish')}</button>` : ''}</div>` : ''}`;
    const go = w => { if (mobDirty && !confirm(t('unsaved_q'))) return; schWeek = saWeek = w; pageScheduleMobile(el, mode); };
    $$('[data-phd]', el).forEach(b => b.onclick = e => { e.stopPropagation(); const [lid, date] = b.dataset.phd.split('|'); const dd = data.find(x => String(x.loc.id) === lid); const day = dd.v.days.find(x => x.date === date);
      palPhotosModal(day.delivery.photos, `${t('pal_photos')} · ${dd.loc.name} · ${t('dow_full_' + dow(date))} ${ddmm(date)} · ${pal(day.delivery.pallets)} ${t('pallets_short')} (${day.delivery.name})`); });
    $('#mw1', el).onclick = () => go(addDays(week, -7)); $('#mw2', el).onclick = () => go(addDays(week, 7)); $('#mw0', el).onclick = () => go(weekStart(today()));
    if (!admin) return;
    $$('td.ct-edit', el).forEach(td => bindCellPress(td, () => pick(td.dataset.k), () => startSplit(td.dataset.k)));
    $('#msave', el).onclick = () => save(false);
    if ($('#mpub', el)) $('#mpub', el).onclick = () => { if (confirm(t('publish_q'))) save(true); };
    $('#mcopy', el).onclick = copyPrev;
    if ($('#mtr', el)) $('#mtr', el).onclick = trChooser;
  };
  // вибір працівника на клітинку (нижня панель)
  const pick = k => {
    const [locId, date, sl] = k.split('|'); const d = data.find(x => String(x.loc.id) === locId); const day = d.v.days.find(x => x.date === date);
    const c = st[k]; const [ds, de] = DEF(date, sl);
    const k1 = `${locId}|${date}|s1`, k2 = `${locId}|${date}|s2`;
    // стандартний час клітинки; межа з сусідньою зміною рахується, лише якщо сусід не підлаштований під цю людину
    const baseS = sl === 's2' && st[k1] && st[k1].user_id && !(c.user_id && st[k1].end === c.start) ? st[k1].end : ds;
    const baseE = sl === 's1' && st[k2] && st[k2].user_id && !(c.user_id && st[k2].start === c.end) ? st[k2].start : de;
    const defS = c.start ?? baseS, defE = c.end ?? baseE;
    // час поточної людини підставлено з її доступності (напр. «від 17:30»)? тоді для іншої людини почати зі стандартного
    const prevFit = (() => { if (!c.user_id || sl === 'dl' || !d.v.avail) return false; const pe = (d.v.avail[c.user_id] || {})[date];
      if (!pe || pe.kind === 'all') return false; const [ps, pn] = fitAvail(pe, date, baseS, baseE); return (ps !== baseS || pn !== baseE) && ps === defS && pn === defE; })();
    const { byDay } = dupInfo();
    const busy = uid => (byDay[date + ':' + uid] || []).filter(x => x.k !== k && !(x.ln === d.loc.name && (x.sl === 'dl') !== (sl === 'dl'))).map(x => x.where);
    // порядок: можуть → частково → не заповнили / не можуть → уже записані цього дня (у самому низу)
    const groups = { full: [], partial: [], none: [], no: [], busy: [] };
    for (const u of d.workers) { const e = d.v.avail ? (d.v.avail[u.id] || {})[date] : null; const g = d.v.avail ? avCoverage(e, date, sl === 'dl' ? null : baseS, sl === 'dl' ? null : baseE) : 'none';
      (busy(u.id).length && c.user_id !== u.id ? groups.busy : groups[g]).push({ u, e, g }); }
    const icon = { full: '', partial: '', none: '', no: '' };
    const btn = ({ u, e, g: g0 }, g) => { const b = busy(u.id); if (g === 'busy') g = g0; return `<button type="button" class="pk pk-${g} ${c.user_id === u.id ? 'on' : ''} ${b.length ? 'pk-busy' : ''}" data-u="${u.id}"><span>${esc(u.name)}</span>${(g === 'partial' || g === 'no') && e ? `<small>${esc(avDesc(e))}</small>` : ''}${b.length ? `<small class="red">${esc(t('dup_already', { where: b.join(', ') }))}</small>` : ''}</button>`; };
    const body = modal(`<h2 style="margin:0 0 2px">${t('dow_full_' + dow(date))} ${ddmm(date)} · ${slotName(sl)}</h2><p class="small mute" style="margin:0 0 8px">${esc(d.loc.name)}</p>
      ${sl !== 'dl' ? `<div class="row pk-times"><label>${t('start')} <input type="time" id="pks" value="${hm(defS)}"></label><label>${t('end')} <input type="time" id="pke" value="${hm(defE)}"></label>${c.user_id ? `<button class="pri sm" id="pkok">✓ ${t('mob_time_ok')}</button>` : ''}</div>` : ''}
      <div class="pk-list"><button type="button" class="pk ${!c.user_id ? 'on' : ''}" data-u=""><span>— ${t('nobody')}</span></button>
      ${['full', 'partial', 'none', 'no', 'busy'].filter(g => groups[g].length).map(g => `<div class="pk-g pk-g-${g}">${t('av_g_' + g)}</div>${groups[g].map(x => btn(x, g)).join('')}`).join('')}
      ${admin ? `<button type="button" class="sm" id="pkguest" style="margin-top:6px">+ ${t('guest_btn')}</button><div id="pkglist"></div>` : ''}</div>
      ${c.cancelled ? `<div class="warnbox small" style="margin-top:8px">✕ ${t('mob_cancelled_hint')}</div>` : ''}
      <div class="row" style="margin-top:10px">${d.v.status === 'published' && c.id && st[k].user_id && sl !== 'dl' ? `<button class="sm" id="pkfact">${t('fact')}</button>` : ''}
      ${c.id && st[k].user_id && !c.cancelled && sl !== 'dl' && !day.cells[sl + 'x'] ? `<button class="sm" id="pksplit">${t('split')}</button>` : ''}
      ${day.cells[sl + 'x'] ? `<button class="sm danger" id="pkunsplit">${t('unsplit')}: ${esc(day.cells[sl + 'x'].name)}</button>` : ''}
      ${d.v.status === 'published' && sl === 'dl' && date <= today() && (c.user_id || day.delivery) ? `<button class="sm" id="pkpal">${t('ct_pallets_btn')}</button>${day.delivery && day.delivery.photos && day.delivery.photos.length ? `<button class="sm" id="pkph">📷 ${t('ct_photo')} ${day.delivery.photos.length}</button>` : ''}` : ''}
      ${!day.closed ? `<button class="sm" id="pktr">+ ${t('tr_add_btn')}</button>` : ''}
      ${!day.closed && sl !== 'dl' ? `<button class="sm" id="pkrate">💰 ${t('dr_btn')}${d.v.rates && d.v.rates[date] && d.v.rates[date][sl] ? ': ' + String(d.v.rates[date][sl]).replace('.', ',') + ' zł' : ''}</button>` : ''}</div>
      ${trLines(day, sl, !day.closed)}`);
    const apply = (uid, fit) => {
      let s = sl === 'dl' ? null : (parseHM($('#pks', body).value) ?? ds), en = sl === 'dl' ? null : (parseHM($('#pke', body).value) ?? de);
      // інша людина, а час лишився з доступності попередньої — повернути стандартний час зміни
      if (uid && Number(uid) !== c.user_id && prevFit && s === defS && en === defE) { s = baseS; en = baseE; }
      // час ще не змінювали — підставити час із диспозиції (напр. «від 17:30»)
      if (fit && uid && sl !== 'dl' && d.v.avail && ((s === defS && en === defE) || (s === baseS && en === baseE))) {
        const e = (d.v.avail[uid] || {})[date];
        if (e && e.kind !== 'all') { const [ns, ne] = fitAvail(e, date, s, en); if (ns !== s || ne !== en) { s = ns; en = ne; toast(t('av_autofit', { name: (d.workers.find(w => w.id === Number(uid)) || {}).name || '', time: `${hm(s)}–${hm(en)}` })); } }
      }
      st[k] = { ...st[k], user_id: uid ? Number(uid) : null, start: uid ? s : null, end: uid ? en : null, cancelled: 0, restore: !!(uid && st[k].cancelled) };
      if (uid && sl === 's1' && st[k2] && st[k2].user_id) st[k2].start = en; // пересменка: кінець 1-ї = початок 2-ї
      if (uid && sl === 's2' && st[k1] && st[k1].user_id) st[k1].end = s;
      mobDirty = true; closeModal(); render();
    };
    $$('.pk', body).forEach(b => b.onclick = () => apply(b.dataset.u, true));
    // працівник з іншої локації: лише адміністратор і лише після підтвердження «Точно додати?»
    if ($('#pkguest', body)) $('#pkguest', body).onclick = async () => {
      const box = $('#pkglist', body); box.innerHTML = '<div class="loading">…</div>';
      let users = [];
      try { users = await api('GET', '/api/users'); } catch (e) { box.innerHTML = errBox(e); return; }
      const mine = new Set(d.workers.map(w => w.id));
      const list = users.filter(u => u.active && !u.deleted && !mine.has(u.id) && !String(u.login || '').startsWith('~del')).sort((a, b) => a.name.localeCompare(b.name));
      box.innerHTML = `<div class="pk-g">${t('guest_title')}</div>` + (list.map(u => { const b2 = busy(u.id);
        return `<button type="button" class="pk pk-guest ${b2.length ? 'pk-busy' : ''}" data-gu="${u.id}"><span>${esc(u.name)}</span>${b2.length ? `<small class="red">${esc(t('dup_already', { where: b2.join(', ') }))}</small>` : ''}</button>`; }).join('') || `<p class="small mute">${t('guest_none')}</p>`);
      $('#pkguest', body).style.display = 'none';
      $$('[data-gu]', box).forEach(gb => gb.onclick = () => {
        const u = list.find(x => x.id === Number(gb.dataset.gu)); const b2 = busy(u.id);
        const q = b2.length ? t('guest_q', { name: u.name, where: b2.join(', '), loc: d.loc.name }) : t('guest_q_free', { name: u.name, loc: d.loc.name });
        if (!confirm(q)) return;
        mobGuests.add(u.id); mobGuestNames[u.id] = u.name;
        apply(String(u.id), false);
      });
    };
    if ($('#pkok', body)) $('#pkok', body).onclick = () => apply(String(c.user_id));
    if ($('#pkfact', body)) $('#pkfact', body).onclick = () => fixShiftModal(d.v, c.id, () => pageScheduleMobile(el, mode), d.workers);
    if ($('#pksplit', body)) $('#pksplit', body).onclick = () => { closeModal(); startSplit(k); };
    if ($('#pkunsplit', body)) $('#pkunsplit', body).onclick = () => unsplit(day.cells[sl + 'x'].id, () => { closeModal(); pageScheduleMobile(el, mode); });
    if ($('#pkpal', body)) $('#pkpal', body).onclick = () => palletModal(date, d.v, () => pageScheduleMobile(el, mode), d.workers, d.loc.id);
    if ($('#pkph', body)) $('#pkph', body).onclick = () => palPhotosModal(day.delivery.photos);
    if ($('#pktr', body)) $('#pktr', body).onclick = () => trainingModal(d.loc.id, date, sl, d.workers, () => refreshTraining(d));
    // особлива ставка на цю зміну цього дня (напр. 31.12 вечір — 35 zł/год); порожньо — прибрати
    if ($('#pkrate', body)) $('#pkrate', body).onclick = async () => {
      const cur = d.v.rates && d.v.rates[date] ? d.v.rates[date][sl] : null;
      const v = prompt(t('dr_prompt', { day: `${t('dow_' + dow(date))} ${ddmm(date)}`, slot: slotName(sl), loc: d.loc.name }), cur != null ? String(cur).replace('.', ',') : '');
      if (v === null) return;
      try { const r = await api('PUT', '/api/day-rates', { location_id: d.loc.id, date, slot: sl, rate: v });
        d.v.rates = d.v.rates || {}; d.v.rates[date] = d.v.rates[date] || {}; if (r.rate == null) delete d.v.rates[date][sl]; else d.v.rates[date][sl] = r.rate;
        toast(r.rate == null ? t('dr_removed') : t('dr_saved', { rate: String(r.rate).replace('.', ',') })); closeModal(); render(); }
      catch (e) { toast(e.message); }
    };
    $$('[data-trdel]', body).forEach(b => b.onclick = () => trainingDelete(Number(b.dataset.trdel), () => { closeModal(); refreshTraining(d); }));
  };
  // після додавання/видалення навчання — оновити лише навчання (незбережені зміни графіка лишаються)
  const refreshTraining = async d => { const v = await api('GET', `/api/schedule/${d.loc.id}?week=${week}`); d.v.days.forEach((day, i) => { day.training = v.days[i].training; }); render(); };
  // «+ Навчання» над таблицею: одне вікно — локація, день, працівник, що саме (зміна / палети / вибрані години)
  const trChooser = () => {
    const open = data.filter(d => d.v.status !== 'hidden');
    const dates = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(week, i));
    trainingModal(null, dates.includes(today()) ? today() : dates[0], 's1', null, id => refreshTraining(open.find(d => d.loc.id === id)),
      { locs: open.map(d => ({ id: d.loc.id, workers: d.workers })), dates });
  };
  const copyPrev = async () => {
    for (const d of data) {
      const pv = await api('GET', `/api/schedule/${d.loc.id}?week=${addDays(week, -7)}`);
      pv.days.forEach((pd_, i) => {
        const date = addDays(week, i); if (d.v.days[i].closed) return;
        for (const sl of d.slots) {
          const src = pd_.cells[sl]; const [ds, de] = DEF(date, sl); const k = `${d.loc.id}|${date}|${sl}`;
          st[k] = src && src.plan_user_id ? { ...st[k], user_id: src.plan_user_id, start: sl === 'dl' ? null : (src.plan_start ?? ds), end: sl === 'dl' ? null : (src.plan_end ?? de) } : { ...st[k], user_id: null, start: null, end: null };
        }
      });
    }
    mobDirty = true; render(`<div class="okbox">${t('copied_check')}</div>`);
  };
  const save = async publish => {
    if (Object.keys(dupInfo().out).length && !confirm(t('dup_confirm'))) return;
    const warns = [];
    for (const d of data) if (d.v.avail) { S.workers = d.workers; warns.push(...availWarnings(d.v.avail, cellsFor(d)).map(w => (data.length > 1 ? '• ' + d.loc.name + ': ' + w.replace(/^• /, '') : w))); }
    await loadWorkers();
    if (warns.length && !confirm(t('av_warn_confirm') + '\n\n' + warns.join('\n'))) return;
    const results = []; let ok = true;
    for (const d of data) {
      if (d.v.status === 'hidden') continue;
      try { await api('PUT', `/api/schedule/${d.loc.id}`, { week, cells: cellsFor(d), guests: [...mobGuests], publish: publish && d.v.status !== 'published' }); results.push(`<div class="okbox">✓ ${esc(d.loc.name)}: ${publish && d.v.status !== 'published' ? t('published_ok') : t('saved')}</div>`); }
      catch (e) { ok = false; results.push(`<div><b>${esc(d.loc.name)}</b>${errBox(e)}</div>`); }
    }
    if (ok) { mobDirty = false; toast(publish ? t('published_ok') : t('saved')); pageScheduleMobile(el, mode); }
    else { mobPendingSplit = null; render(results.join('')); $('#mob-msg', el).scrollIntoView({ behavior: 'smooth' }); }
  };
  // розділити зміну: довге натискання на телефоні, подвійний клік на ноутбуці, або кнопка «Розділити зміну» у вікні клітинки
  const startSplit = async k => {
    const [locId, date, sl] = k.split('|'); const d = data.find(x => String(x.loc.id) === locId); if (!d) return;
    const day = d.v.days.find(x => x.date === date);
    if (sl === 'dl' || !day || day.closed) return;
    const part = day.cells[sl + 'x'];
    if (part) { unsplit(part.id, () => pageScheduleMobile(el, mode)); return; } // уже розділено — запропонувати скасувати
    if (mobDirty) { // спершу зберегти зміни, потім одразу відкрити розділення
      if (!confirm(t('split_save_first'))) return;
      mobPendingSplit = k; await save(false); return;
    }
    const c = day.cells[sl];
    if (!c || !c.id || !c.user_id || c.cancelled) { toast(t('split_need_person')); return; }
    splitModal(d.v, c.id, () => pageScheduleMobile(el, mode), d.workers);
  };
  render();
  if (mobPendingSplit) { const pk = mobPendingSplit; mobPendingSplit = null; startSplit(pk); }
}
/** Клітинка графіка: звичайне натискання — вибір працівника; утримання ~1 с (телефон) або подвійний клік (ноутбук) — розділити зміну. */
function bindCellPress(td, onTap, onLong) {
  let timer = null, sx = 0, sy = 0, longFired = false, clickT = null;
  const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } td.classList.remove('ct-pressing'); };
  td.addEventListener('touchstart', e => {
    longFired = false; const p = e.touches[0]; sx = p.clientX; sy = p.clientY;
    td.classList.add('ct-pressing');
    timer = setTimeout(() => { timer = null; longFired = true; td.classList.remove('ct-pressing'); try { navigator.vibrate && navigator.vibrate(30); } catch (_) {} onLong(); }, 1000);
  }, { passive: true });
  td.addEventListener('touchmove', e => { const p = e.touches[0]; if (Math.abs(p.clientX - sx) > 10 || Math.abs(p.clientY - sy) > 10) cancel(); }, { passive: true });
  td.addEventListener('touchend', e => { cancel(); if (longFired) e.preventDefault(); });
  td.addEventListener('touchcancel', cancel);
  td.addEventListener('contextmenu', e => e.preventDefault());
  td.addEventListener('click', e => {
    if (longFired) { longFired = false; return; } // після утримання — без звичайного натискання
    if (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents) { onTap(); return; }
    if (matchMedia('(hover: none)').matches) { onTap(); return; } // сенсорний екран
    if (clickT) { clearTimeout(clickT); clickT = null; onLong(); return; } // подвійний клік
    clickT = setTimeout(() => { clickT = null; onTap(); }, 260);
  });
}


// ---------------- ЗВІТ POWER BI У ПРОГРАМІ («Пшецена») ----------------
async function pageReport(el) {
  const [r, pz] = await Promise.all([api('GET', `/api/report-embed?loc=${S.loc}`), api('GET', `/api/przecena?loc=${S.loc}`)]);
  el.style.maxWidth = 'none';
  const admin = isOwner();
  const newCount = pz.items.filter(i => i.is_new).length;
  el.innerHTML = `<h1 style="margin-bottom:6px">🏷️ ${esc(r.title)} · ${esc(curLoc().name)}</h1>
    <p class="small mute">${t('pz_help_worker')}${pz.last ? ` ${t('pz_updated', { at: lts(pz.last.at) })}` : ''}</p>
    ${admin ? `<div class="card"><div class="row"><b class="grow">${t('pz_upload_title')}</b><label class="pri sm" style="cursor:pointer;padding:6px 12px;border-radius:8px;background:var(--acc);color:#fff">📤 ${t('pz_upload')}<input type="file" id="pzfile" accept=".xlsx,.csv" style="display:none"></label></div><p class="small mute">${t('pz_upload_help')}</p><div class="row small" id="pzrem"></div><div id="pzres"></div></div>` : ''}
    ${pz.items.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>${t('pz_name')}</th><th>${t('pz_index')}</th><th>${t('pz_group')}</th><th>${t('pz_qty')}</th><th>${t('pz_price')}</th></tr></thead><tbody>
      ${pz.items.map(i => `<tr class="${i.is_new ? 'diff' : ''}"><td>${i.is_new ? '<span class="pill pending">' + t('pz_new') + '</span> ' : ''}${esc(i.opis || '')}</td><td>${esc(i.indeks)}</td><td class="small">${esc((i.grupa || '').replace(/^S_/, ''))}</td><td class="n">${i.qty ?? ''}</td><td class="n">${i.price != null ? i.price.toFixed(2).replace('.', ',') + ' zł' : ''}</td></tr>`).join('')}
      </tbody></table></div><p class="small mute">${t('pz_total', { n: pz.items.length, fresh: newCount })}</p>` : `<div class="card mute">${t('pz_empty')}</div>`}`;
  if ($('#pzrem', el)) {
    const rc = await api('GET', '/api/przecena/remind');
    $('#pzrem', el).innerHTML = `<label><input type="checkbox" id="pzron" ${rc.on ? 'checked' : ''}> ${t('pz_remind')}</label><select id="pzrd">${[0, 1, 2, 3, 4, 5, 6].map(i => `<option value="${i}" ${rc.dow === i ? 'selected' : ''}>${t('dow_full_' + i)}</option>`).join('')}</select><input type="time" id="pzrt" value="${rc.time}"><button class="sm" id="pzrs">${t('save')}</button>`;
    $('#pzrs', el).onclick = async () => { await api('PUT', '/api/przecena/remind', { on: $('#pzron', el).checked, dow: Number($('#pzrd', el).value), time: $('#pzrt', el).value }); toast(t('saved')); };
  }
  if ($('#pzfile', el)) $('#pzfile', el).onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const box = $('#pzres', el); box.innerHTML = '<div class="loading">…</div>';
    const b64 = await new Promise((ok, bad) => { const rd = new FileReader(); rd.onload = () => ok(String(rd.result).split(',')[1]); rd.onerror = bad; rd.readAsDataURL(f); });
    try { const res = await api('POST', '/api/przecena/import', { name: f.name, data: b64 }); box.innerHTML = `<div class="okbox" style="white-space:pre-line">${esc(res.text)}</div>`; await refreshMe(); setTimeout(() => pageReport(el), 2500); }
    catch (er) { box.innerHTML = errBox(er); }
  };
}

// ---------------- ПРОСТРОЧКА (Cyberstore «Potencjalne braki (Przeterminy)») ----------------
async function pageExpired(el) {
  const pz = await api('GET', `/api/przecena?loc=${S.loc}&kind=przeterminy`);
  const admin = isOwner();
  const newCount = pz.items.filter(i => i.is_new).length;
  el.innerHTML = `<h1 style="margin-bottom:6px">⛔ ${t('ex_title')} · ${esc(curLoc().name)}</h1>
    <p class="small mute">${t('ex_help_worker')}${pz.last ? ` ${t('pz_updated', { at: lts(pz.last.at) })}` : ''}</p>
    ${admin ? `<div class="card"><div class="row"><b class="grow">${t('ex_upload_title')}</b><label class="pri sm" style="cursor:pointer;padding:6px 12px;border-radius:8px;background:var(--acc);color:#fff">📤 ${t('pz_upload')}<input type="file" id="exfile" accept=".xlsx,.csv" style="display:none"></label></div><p class="small mute">${t('ex_upload_help')}</p><div id="exres"></div></div>` : ''}
    ${pz.items.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>${t('pz_name')}</th><th>${t('ex_expired_qty')}</th><th>${t('ex_days')}</th><th>${t('ex_stock')}</th><th>${t('ex_value')}</th><th>${t('pz_index')}</th></tr></thead><tbody>
      ${pz.items.map(i => `<tr class="${i.is_new ? 'diff' : ''}"><td>${i.is_new ? '<span class="pill pending">' + t('pz_new') + '</span> ' : ''}${esc(i.opis || '')}</td><td class="n"><b>${i.qty ?? ''}</b></td><td class="n">${i.days ?? ''}</td><td class="n">${i.stock ?? ''}</td><td class="n">${i.value != null ? i.value + ' zł' : ''}</td><td class="small">${esc(i.indeks)}</td></tr>`).join('')}
      </tbody></table></div><p class="small mute">${t('pz_total', { n: pz.items.length, fresh: newCount })}</p>` : `<div class="card mute">${t('pz_empty')}</div>`}`;
  if ($('#exfile', el)) $('#exfile', el).onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const box = $('#exres', el); box.innerHTML = '<div class="loading">…</div>';
    const b64 = await new Promise((ok, bad) => { const rd = new FileReader(); rd.onload = () => ok(String(rd.result).split(',')[1]); rd.onerror = bad; rd.readAsDataURL(f); });
    try { const res = await api('POST', '/api/przecena/import', { name: f.name, data: b64 }); box.innerHTML = `<div class="okbox" style="white-space:pre-line">${esc(res.text)}</div>`; await refreshMe(); setTimeout(() => pageExpired(el), 2500); }
    catch (er) { box.innerHTML = errBox(er); }
  };
}

// ---------------- ДОДАТКОВИЙ ЧАС: ІСТОРІЯ Й АНУЛЮВАННЯ (адміністратор) ----------------
/** Маленьке «+20» (зелене) або «−20» (червоне) біля імені в графіку — лише адміністраторам. */
function adjBadge(map, date, uid) {
  const a = map && map[date] && map[date][uid]; if (!a || !a.m) return '';
  return `<span class="adj-b ${a.m > 0 ? 'plus' : 'minus'}" title="${esc(t('kind_extra') + ': ' + a.info)}">${a.m > 0 ? '+' : '−'}${Math.abs(a.m)}</span>`;
}
const XF = { loc: null, month: null, user: '', status: '' };
async function pageExtraTime(el) {
  if (XF.loc === null) XF.loc = String(S.loc);
  XF.month = XF.month || today().slice(0, 7);
  const [from, to] = monthRange(XF.month);
  const [rows, users] = await Promise.all([
    api('GET', `/api/adjustments?loc=${XF.loc}&from=${from}&to=${to}${XF.user ? '&user=' + XF.user : ''}${XF.status ? '&status=' + XF.status : ''}`),
    api('GET', '/api/users')]);
  const active = rows.filter(a => !a.deleted);
  const sum = k => active.filter(a => a.kind === k).reduce((s, a) => s + a.minutes, 0);
  const fm = m => (m > 0 ? '+' : m < 0 ? '−' : '') + hmShort(Math.abs(m));
  el.innerHTML = `<div class="row"><h1 class="grow">⏱ ${t('nav_extratime')}</h1><button class="pri" id="xadd">+ ${t('add_extra_admin')}</button></div>
    <div class="card"><div class="row">
      <select id="xl"><option value="all">${t('all_locations')}</option>${S.me.locations.map(l => `<option value="${l.id}" ${String(l.id) === XF.loc ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
      <input type="month" id="xm" value="${XF.month}">
      <select id="xu"><option value="">${t('all_workers')}</option>${users.filter(u => u.active).map(u => `<option value="${u.id}" ${String(u.id) === XF.user ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
      <select id="xs"><option value="">${t('xt_all')}</option><option value="active" ${XF.status === 'active' ? 'selected' : ''}>${t('xt_active')}</option><option value="annulled" ${XF.status === 'annulled' ? 'selected' : ''}>${t('xt_annulled')}</option></select>
    </div><p class="small" style="margin:8px 0 0">${t('xt_sum')}: <b class="${sum('extra') < 0 ? 'red' : ''}">${fm(sum('extra'))}</b>${sum('training') ? ` · ${t('kind_training')}: <b>${fm(sum('training'))}</b>` : ''}</p></div>
    <div class="card list">${rows.map(a => `<div class="item"><div class="grow ${a.deleted ? 'mute' : ''}">
        <div class="row"><span class="adj-b ${a.deleted ? '' : (a.minutes > 0 ? 'plus' : 'minus')}" style="font-size:13px">${a.minutes > 0 ? '+' : '−'}${Math.abs(a.minutes)} ${t('min')}</span>
          <b class="${a.deleted ? 'cancel' : ''}">${esc(a.user_name)}</b><span class="small">${ddmm(a.date)} ${t('dow_' + dow(a.date))} · ${esc(a.location)} · ${t('kind_' + a.kind)}</span>
          ${a.deleted ? `<span class="pill rejected">${t('xt_annulled_one')}</span>` : ''}</div>
        <div class="small">${esc(a.comment || '')}</div>
        <div class="small mute">${a.request_id ? `${t('src_request')} #${a.request_id} · ` : ''}${t('xt_added')}: ${esc(a.created_name || '—')}${a.approved_name ? ` · ${t('c_approved_by')}: ${esc(a.approved_name)}` : ''} · ${lts(a.created_at)}</div>
        ${a.deleted ? `<div class="small red">✕ ${t('xt_annulled_by')}: ${esc(a.annulled_name || '—')}${a.annulled_at ? ', ' + lts(a.annulled_at) : ''}${a.annul_reason ? ' — ' + esc(a.annul_reason) : ''}</div>` : ''}</div>
      ${!a.deleted && !a.closed ? `<button class="sm danger" data-annul="${a.id}">${t('xt_annul')}</button>` : (a.closed && !a.deleted ? '<span class="small mute">🔒</span>' : '')}</div>`).join('') || `<p class="mute">${t('no_data')}</p>`}</div>
    <p class="small mute">${t('xt_help')}</p>`;
  const reload = () => pageExtraTime(el);
  $('#xl', el).onchange = e => { XF.loc = e.target.value; reload(); };
  $('#xm', el).onchange = e => { XF.month = e.target.value; reload(); };
  $('#xu', el).onchange = e => { XF.user = e.target.value; reload(); };
  $('#xs', el).onchange = e => { XF.status = e.target.value; reload(); };
  $('#xadd', el).onclick = () => adjModal(reload);
  $$('[data-annul]', el).forEach(b => b.onclick = () => {
    const a = rows.find(x => x.id === Number(b.dataset.annul));
    const m = modal(`<h2>${t('xt_annul')}</h2><p><b>${esc(a.user_name)}</b> · ${ddmm(a.date)} · ${a.minutes > 0 ? '+' : '−'}${Math.abs(a.minutes)} ${t('min')}<br><span class="small">${esc(a.comment || '')}</span></p>
      <label class="f"><span>${t('xt_reason')}</span><textarea id="xr" maxlength="300"></textarea></label><div id="xerr"></div>
      <div class="row end"><button onclick="closeModal()">${t('cancel')}</button><button class="danger" id="xok">${t('xt_annul')}</button></div>`);
    $('#xok', m).onclick = async () => { try { await api('POST', `/api/adjustments/${a.id}/annul`, { reason: $('#xr', m).value }); closeModal(); toast(t('saved')); reload(); } catch (e) { $('#xerr', m).innerHTML = errBox(e); } };
  });
}

// ---------------- РОЗДІЛЕННЯ ЗМІНИ (заміна з певної години) ----------------
function splitLine(x, canUndo, meId) {
  return `<div class="split-line ${meId && x.user_id === meId ? 'me-x' : ''}">↳ ${esc(x.name)} <span class="tm">${hm(x.start)}–${hm(x.end)}</span> <span class="small mute">(${t('split_short')})</span>${canUndo ? ` <button class="sm" data-unsplit="${x.id}" title="${t('unsplit')}">✕</button>` : ''}</div>`;
}
function splitModal(v, id, done, workers = S.workers) {
  let c; v.days.forEach(d => Object.values(d.cells).forEach(x => { if (x.id === id) c = x; }));
  const mid = Math.min(c.end - 30, Math.max(c.start + 30, Math.round((c.start + c.end) / 2 / 30) * 30));
  const b = modal(`<h2>✂ ${t('split')}</h2><p class="small mute">${t('split_help')}</p>
    <p><b>${shiftText({ ...c })}</b></p>
    <label class="f"><span>${t('split_time', { name: esc(c.name) })}</span><input type="time" id="spt" value="${hm(c.slot === 's2' ? Math.max(c.start + 30, Math.min(1080, c.end - 30)) : mid)}"></label>
    <label class="f"><span>${t('split_who')}</span><select id="spu">${workers.filter(u => u.id !== c.user_id).map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></label>
    <label class="f"><span>${t('comment_opt')}</span><input id="spc" maxlength="300" placeholder="${t('split_ph')}" style="width:100%"></label>
    <div id="sperr"></div><div class="row end"><button onclick="closeModal()">${t('cancel')}</button><button class="pri" id="spok">${t('split')}</button></div>`);
  $('#spok', b).onclick = async () => {
    try { await api('POST', `/api/shifts/${id}/split`, { time: $('#spt', b).value, user_id: Number($('#spu', b).value), comment: $('#spc', b).value }); closeModal(); toast(t('saved')); done(); }
    catch (e) { $('#sperr', b).innerHTML = errBox(e); }
  };
}
async function unsplit(id, done) {
  if (!confirm(t('unsplit_q'))) return;
  try { await api('DELETE', `/api/shifts/${id}/split`); toast(t('saved')); done(); } catch (e) { toast(e.message); }
}

// ---------------- БЮДЖЕТ: ДОХІД АДМІНІСТРАТОРІВ ЗА МІСЯЦЬ ----------------
const BG_COLORS = ['#1e88e5', '#43a047', '#9e9e9e', '#fbc02d', '#e53935', '#d81b60', '#8e24aa', '#00897b', '#fb8c00', '#5e35b1', '#6d4c41', '#3949ab'];
let bgMonth = null, bgLoc = null;
async function pageBudget(el) {
  bgMonth = bgMonth || today().slice(0, 7);
  const locs = await api('GET', '/api/budget/locs');
  if (!locs.length) { el.innerHTML = `<h1>💰 ${t('nav_months_budget')}</h1><div class="card mute">${t('bg_no_locs')}</div>`; return; }
  if (!locs.some(l => l.id === bgLoc)) bgLoc = (locs.find(l => l.id === S.loc) || locs[0]).id;
  const [v, hist] = await Promise.all([api('GET', `/api/budget?loc=${bgLoc}&month=${bgMonth}`), api('GET', `/api/budget/history?loc=${bgLoc}&month=${bgMonth}`)]);
  const shift = n => { const [y, m] = bgMonth.split('-').map(Number); return fd(new Date(Date.UTC(y, m - 1 + n, 1))).slice(0, 7); };
  const ro = v.closed;
  const rowsOf = kind => v.entries.filter(e => e.kind === kind).map(e => `<tr><td>${esc(e.category)}${e.recurring_id ? ` <span class="small mute" title="${t('bg_recurring_help')}">↻</span>` : ''}${e.comment ? `<div class="small mute">${esc(e.comment)}</div>` : ''}</td><td class="small mute" style="white-space:nowrap">${ddmm(e.date)}</td><td class="n" style="white-space:nowrap">${zl(e.amount)}</td>
    <td class="noclick" style="white-space:nowrap">${ro ? '' : `<button class="sm" data-ed="${e.id}" title="${t('edit')}">✎</button><button class="sm" data-del="${e.id}" title="${t('delete')}">✕</button>`}</td></tr>`).join('');
  const w = v.wages;
  // кругова діаграма видатків
  const cats = Object.entries(v.byCat).filter(([, a]) => a > 0).sort((a, b) => b[1] - a[1]);
  let acc = 0; const stops = cats.map(([, a], i) => { const s = acc; acc += a / v.expense * 100; return `${BG_COLORS[i % BG_COLORS.length]} ${s}% ${acc}%`; });
  const catName = c => c === '__wages' ? t('bg_wages') : c;
  el.innerHTML = `<div class="row" style="justify-content:space-between"><h1>💰 ${t('nav_months_budget')}</h1>
      <div class="row"><button id="bm1">‹</button><input type="month" id="bm" value="${bgMonth}"><button id="bm2">›</button></div></div>
    ${locs.length > 1 ? `<div class="seg schtoggle" id="bgl">${locs.map(l => `<button type="button" data-l="${l.id}" class="${l.id === bgLoc ? 'on' : ''}">📍 ${esc(l.name)}</button>`).join('')}</div>` : `<p><b>📍 ${esc(v.location)}</b></p>`}
    <p class="small mute">${t('bg_help')}</p>
    ${v.saved_at && !ro ? `<div class="small mute" style="margin-bottom:6px">💾 ${t('bg_saved_info', { name: esc(v.saved_name || ''), at: lts(v.saved_at), rest: zl(v.saved.rest) })}</div>` : ''}
    ${ro ? `<div class="okbox">🔒 ${t('bg_closed_by', { name: esc(v.closed_name || ''), at: lts(v.closed_at) })}</div>` : ''}
    <div class="card bg-rest ${v.rest < 0 ? 'neg' : ''}"><div class="small">${t('bg_rest')}</div><div class="bg-big">${zl(v.rest)}</div>
      <div class="small">${t('bg_income')} ${zl(v.income)} − ${t('bg_expense')} ${zl(v.expense)}</div></div>
    <div class="bg-grid">
      <div class="card"><div class="row"><h2 class="grow bg-h in">${t('bg_income_title')}</h2>${ro ? '' : `<button class="sm pri" data-add="income">+ ${t('bg_add_income')}</button>`}</div>
        <div class="tbl-wrap"><table class="t"><tbody>${rowsOf('income') || `<tr><td class="mute">${t('bg_no_income')}</td></tr>`}
          <tr class="total"><td colspan="2">${t('bg_income_total')}</td><td class="n">${zl(v.income)}</td><td></td></tr></tbody></table></div></div>
      <div class="card"><div class="row"><h2 class="grow bg-h out">${t('bg_expense_title')}</h2>${ro ? '' : `<button class="sm pri" data-add="expense">+ ${t('bg_add_expense')}</button>`}</div>
        <div class="tbl-wrap"><table class="t"><tbody>
          <tr class="bg-auto"><td>${t('bg_wages')} <span class="small mute">${ddmm(w.from)}–${ddmm(w.to)}</span> <span class="pill pub" title="${t('bg_wages_help')}">${ro ? '🔒' : '⟳'} ${t('bg_from_app')}</span> <button class="sm" id="bgw">${t('bg_details')}</button></td><td></td><td class="n">${zl(w.total)}</td><td></td></tr>
          ${rowsOf('expense')}
          <tr class="total"><td colspan="2">${t('bg_expense_total')}</td><td class="n">${zl(v.expense)}</td><td></td></tr></tbody></table></div>
        <div id="bgwd" style="display:none"><p class="small mute">${t('bg_wages_help')}</p><p class="small"><b>${t('bg_period')}: ${ddmm(w.from)} – ${ddmm(w.to)}</b></p><div class="tbl-wrap"><table class="t"><thead><tr><th>${t('c_worker')}</th><th>${t('c_total_dec')}</th><th>${t('c_accrued')}</th><th>${t('bg_prev_short')}</th><th>${t('bg_change')}</th><th>${t('c_advance')}</th></tr></thead><tbody>
          ${w.people.map(p => `<tr class="${p.skipped ? 'mute' : ''}"><td>${esc(p.name)}${p.skipped ? ` <span class="small">(${t('bg_admin_skipped')})</span>` : ''}</td><td class="n">${p.hours != null ? String(p.hours).replace('.', ',') : ''}</td><td class="n">${zl(p.accrued)}</td><td class="n mute">${!p.skipped && v.prev && v.prev.people[p.name] != null ? zl(v.prev.people[p.name]) : ''}</td><td class="n">${p.skipped || !v.prev ? '' : chgHtml(p.accrued, v.prev.people[p.name] || 0, false, true)}</td><td class="n">${p.advance ? zl(p.advance) : ''}</td></tr>`).join('') || `<tr><td colspan="6" class="mute">${t('no_data')}</td></tr>`}
        </tbody></table></div></div></div>
    </div>
    ${cats.length ? `<div class="card"><h2 style="margin-top:0">${t('bg_chart')}</h2><div class="bg-chart"><div class="bg-donut" style="background:conic-gradient(${stops.join(',')})"><div></div></div>
      <div class="bg-legend">${cats.map(([c, a], i) => `<div><span style="background:${BG_COLORS[i % BG_COLORS.length]}"></span>${esc(catName(c))} — ${zl(a)} <b>${Math.round(a / v.expense * 100)}%</b></div>`).join('')}</div></div></div>` : ''}
    ${statsHtml(v)}
    ${adminChartHtml(hist, bgMonth)}
    <details class="card" id="bgrec"><summary><b>${t('bg_recurring')}</b> <span class="small mute">— ${t('bg_recurring_help')}</span></summary>
      <div id="recbox" style="margin-top:8px"></div>
      <label class="f" style="margin-top:8px"><input type="checkbox" id="bginc" ${w.incl ? 'checked' : ''}> ${t('bg_incl_admins')}</label>
      <div class="row"><button id="recadd">+ ${t('bg_add_row')}</button><span class="grow"></span><button class="pri" id="recsave">${t('save')}</button></div></details>
    <div class="row" style="margin-top:12px"><span class="grow"></span>${ro ? `<button id="bgreopen">${t('reopen')}</button>` : `<button id="bgsave" title="${t('bg_save_help')}">💾 ${t('bg_save')}</button><button class="pri" id="bgclose">🔒 ${t('bg_close')}</button>`}</div>
    <p class="small mute">${t('bg_close_help')}</p>`;
  const reload = () => pageBudget(el);
  const goM = m => { bgMonth = m; reload(); };
  $('#bm1', el).onclick = () => goM(shift(-1)); $('#bm2', el).onclick = () => goM(shift(1)); $('#bm', el).onchange = e => e.target.value && goM(e.target.value);
  $$('[data-gm]', el).forEach(r => r.onclick = () => goM(r.dataset.gm));
  $('#bgw', el).onclick = () => { const x = $('#bgwd', el); x.style.display = x.style.display === 'none' ? '' : 'none'; };
  $$('[data-add]', el).forEach(b => b.onclick = () => budgetModal(v, { kind: b.dataset.add }, reload));
  $$('[data-ed]', el).forEach(b => b.onclick = () => budgetModal(v, v.entries.find(e => e.id === Number(b.dataset.ed)), reload));
  $$('[data-del]', el).forEach(b => b.onclick = async () => { const e = v.entries.find(x => x.id === Number(b.dataset.del)); if (!confirm(t('bg_del_q', { c: e.category, a: zl(e.amount) }))) return; try { await api('DELETE', `/api/budget/entries/${e.id}`); toast(t('saved')); reload(); } catch (er) { toast(er.message); } });
  const mp = document.getElementById('mpart'); if (mp && el.id === 'bgpart') await monthsList(mp, bgLoc);
  $$('#bgl button', el).forEach(b => b.onclick = () => { bgLoc = Number(b.dataset.l); reload(); });
  if ($('#bgsave', el)) $('#bgsave', el).onclick = async () => { await api('POST', '/api/budget/save', { location_id: bgLoc, month: bgMonth }); toast(t('bg_saved_ok')); reload(); };
  if ($('#bgclose', el)) $('#bgclose', el).onclick = async () => { if (!confirm(t('bg_close_q', { m: bgMonth }))) return; await api('POST', '/api/months/close-with-budget', { location_id: bgLoc, month: bgMonth }); toast(t('saved')); reload(); };
  if ($('#bgreopen', el)) $('#bgreopen', el).onclick = async () => { if (!confirm(t('bg_reopen_q'))) return; await api('POST', '/api/budget/reopen', { location_id: bgLoc, month: bgMonth }); reload(); };
  // сталі щомісячні позиції
  let rec = v.recurring.map(r => ({ ...r }));
  const recRender = () => {
    $('#recbox', el).innerHTML = rec.map((r, i) => `<div class="row bg-rec" data-i="${i}"><select class="rk"><option value="expense">${t('bg_expense_one')}</option><option value="income" ${r.kind === 'income' ? 'selected' : ''}>${t('bg_income_one')}</option></select>
      <input class="rc grow" list="bgcats-${r.kind}" value="${esc(r.category)}" placeholder="${t('bg_category')}"><input class="ra" type="number" step="0.01" min="0" value="${r.amount}" style="width:110px"> zł
      <label class="small"><input type="checkbox" class="ron" ${r.active ? 'checked' : ''}> ${t('bg_active')}</label><button class="sm danger rdel">✕</button></div>`).join('') || `<p class="mute small">${t('no_data')}</p>`;
    $$('.bg-rec', el).forEach(row => {
      const r = rec[Number(row.dataset.i)];
      $('.rk', row).onchange = e => { r.kind = e.target.value; }; $('.rc', row).oninput = e => { r.category = e.target.value; };
      $('.ra', row).oninput = e => { r.amount = e.target.value; }; $('.ron', row).onchange = e => { r.active = e.target.checked; };
      $('.rdel', row).onclick = () => { rec.splice(Number(row.dataset.i), 1); recRender(); };
    });
  };
  el.insertAdjacentHTML('beforeend', `<datalist id="bgcats-expense">${v.cats.expense.map(c => `<option value="${esc(c)}">`).join('')}</datalist><datalist id="bgcats-income">${v.cats.income.map(c => `<option value="${esc(c)}">`).join('')}</datalist>`);
  recRender();
  $('#recadd', el).onclick = () => { rec.push({ kind: 'expense', category: '', amount: '', active: true }); recRender(); };
  $('#recsave', el).onclick = async () => { try { await api('PUT', '/api/budget/recurring', { location_id: bgLoc, items: rec, incl_admins: $('#bginc', el).checked }); toast(t('bg_recurring_saved')); reload(); } catch (e) { toast(e.message); } };
}
/** Зміна порівняно з минулим місяцем: +2000 zł (+20%). goodUp — зростання це добре (надходження, дохід) чи погано (видатки). */
function chgHtml(cur, prev, goodUp, compact) {
  const d = Math.round((cur - prev) * 100) / 100;
  if (!prev && !cur) return '<span class="mute">—</span>';
  if (!d) return `<span class="mute">0 zł${compact ? '' : ' (0%)'}</span>`;
  const pct = prev ? Math.round(d / Math.abs(prev) * 100) : null;
  const good = goodUp ? d > 0 : d < 0;
  const big = pct == null || Math.abs(pct) >= 20;
  return `<span class="chg-v ${good ? 'up-good' : 'up-bad'} ${big ? 'big' : ''}" title="${t(good ? 'bg_chg_good' : 'bg_chg_bad')}">${d > 0 ? '▲ +' : '▼ −'}${zl(Math.abs(d))}${pct != null ? ` (${pct > 0 ? '+' : '−'}${Math.abs(pct)}%)` : ` (${t('bg_new')})`}</span>`;
}
function statsHtml(v) {
  const p = v.prev; if (!p) return '';
  const mm = m => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString(S.lang === 'pl' ? 'pl-PL' : 'uk-UA', { month: 'long', year: 'numeric', timeZone: 'UTC' }); };
  const row = (label, cur, prev, goodUp, bold) => `<tr class="${bold ? 'bold' : ''}"><td>${label}</td><td class="n">${zl(cur)}</td><td class="n mute">${zl(prev)}</td><td class="n">${chgHtml(cur, prev, goodUp)}</td></tr>`;
  return `<div class="card"><h2 style="margin-top:0">📊 ${t('bg_stats', { m: mm(p.month) })}</h2>
    ${p.has ? '' : `<p class="small mute">${t('bg_no_prev')}</p>`}
    <div class="tbl-wrap"><table class="t bg-stats"><thead><tr><th></th><th>${mm(v.month)}</th><th>${mm(p.month)}</th><th>${t('bg_change')}</th></tr></thead><tbody>
      ${row(t('bg_wages'), v.wages.total, p.wages, false)}
      ${row(t('bg_other_exp'), v.other, p.other, false)}
      ${row(t('bg_expense_total'), v.expense, p.expense, false)}
      ${row(t('bg_income_total'), v.income, p.income, true)}
      ${row(t('bg_rest'), v.rest, p.rest, true, true)}
    </tbody></table></div><p class="small mute">${t('bg_stats_help')}</p></div>`;
}
/** Дохід адміністратора по місяцях: стовпчики + зміна до попереднього місяця. */
function adminChartHtml(hist, cur) {
  if (!hist || hist.length < 2) return '';
  const max = Math.max(...hist.map(h => Math.abs(h.rest)), 1);
  return `<div class="card"><h2 style="margin-top:0">📈 ${t('bg_admin_months')}</h2><div class="bg-bars">${hist.map((h, i) => {
    const prev = i ? hist[i - 1] : null;
    return `<div class="bg-bar ${h.month === cur ? 'cur' : ''}" data-gm="${h.month}" title="${h.month}"><div class="bv">${zl(h.rest)}</div>
      <div class="bcol"><div class="${h.rest < 0 ? 'neg' : ''}" style="height:${Math.max(3, Math.round(Math.abs(h.rest) / max * 120))}px"></div></div>
      <div class="bm">${h.month}${h.closed ? ' 🔒' : ''}</div><div class="bc">${prev ? chgHtml(h.rest, prev.rest, true, false) : ''}</div></div>`;
  }).join('')}</div></div>`;
}
// ---------------- НАВЧАННЯ В ГРАФІКУ ----------------
function trLines(day, sl, canDel) {
  return (day.training || []).filter(x => x.slot === sl).map(x => `<div class="tr-line ${x.user_id === S.me.user.id ? 'me-x' : ''}">${t('tr_short')}: ${esc(x.name)} <span class="tm">${trTime(x)}</span> <span class="small mute">(${t('tr_short')})</span>${canDel && isAdmin() ? ` <button class="sm" type="button" data-trdel="${x.id}" title="${t('delete')}">✕</button>` : ''}</div>`).join('');
}
/** Час навчання для показу: для «Палети» — без годин. */
function trTime(x) { return x.slot === 'dl' ? t('tr_pal_lbl') : `${hm(x.start)}–${hm(x.end)}`; }
/** Вікно «Навчання»: що саме — 1-ша / 2-га зміна / докладка (уся зміна), палети (50% оплати за доставку) або вибрані години.
    pick = { locs: [{id, workers}], dates: [...] } — якщо треба ще вибрати локацію й день (кнопка «+ Навчання» над графіком). */
function trainingModal(locId, date, sl, workers, done, pick) {
  const locs = pick ? pick.locs : [{ id: locId, workers }];
  const locOf = id => S.me.locations.find(l => l.id === Number(id)) || {};
  const kinds = id => ['s1', 's2'].concat(locOf(id).has_restock ? ['rs'] : []).concat(['dl', 'cu']);
  const kindOpt = (k, dd) => { if (k === 'dl') return t('tr_k_dl'); if (k === 'cu') return t('tr_k_cu'); const [a, e] = DEF(dd, k); return k === 'rs' ? slotName(k) : `${slotName(k)} (${hm(a)}–${hm(e)})`; };
  const b = modal(`<h2>${t('tr_title')}</h2>
    ${pick && locs.length > 1 ? `<label class="f"><span>${t('c_location')}</span><select id="trl">${locs.map(l => `<option value="${l.id}">${esc(locOf(l.id).name || '')}</option>`).join('')}</select></label>` : ''}
    ${pick ? `<label class="f"><span>${t('date')}</span><select id="trd">${pick.dates.map(dd => `<option value="${dd}" ${dd === date ? 'selected' : ''}>${t('dow_full_' + dow(dd))} ${ddmm(dd)}</option>`).join('')}</select></label>`
      : `<p class="small mute">${esc(locOf(locId).name || '')} · ${t('dow_full_' + dow(date))} ${ddmm(date)}</p>`}
    <label class="f"><span>${t('worker')}</span><select id="tru"></select></label>
    <label class="f"><span>${t('tr_what')}</span><select id="trk"></select></label>
    <div id="trcu" class="row" style="display:none"><label class="f grow"><span>${t('start')}</span><input type="time" id="trs"></label><label class="f grow"><span>${t('end')}</span><input type="time" id="tre"></label></div>
    <p class="small mute" id="trnote"></p>
    <label class="f"><span>${t('comment_opt')}</span><input id="trc" maxlength="200" style="width:100%"></label><div id="trerr"></div>
    <div class="row end"><button onclick="closeModal()">${t('cancel')}</button><button class="pri" id="trok">${t('save')}</button></div>`);
  const curLoc = () => pick ? ($('#trl', b) ? Number($('#trl', b).value) : locs[0].id) : locId;
  const curDate = () => pick ? $('#trd', b).value : date;
  const kindChg = () => { const k = $('#trk', b).value; $('#trcu', b).style.display = k === 'cu' ? '' : 'none';
    $('#trnote', b).textContent = k === 'dl' ? t('tr_pal_note') : k === 'cu' ? t('tr_cu_note') : t('tr_whole_note'); };
  const fill = () => {
    const id = curLoc(), dd = curDate(), prev = $('#trk', b).value || sl || 's1', pu = $('#tru', b).value;
    $('#tru', b).innerHTML = ((locs.find(l => l.id === id) || {}).workers || []).map(u => `<option value="${u.id}" ${String(u.id) === pu ? 'selected' : ''}>${esc(u.name)}</option>`).join('');
    const ks = kinds(id), cur = ks.includes(prev) ? prev : 's1';
    $('#trk', b).innerHTML = ks.map(k => `<option value="${k}" ${k === cur ? 'selected' : ''}>${kindOpt(k, dd)}</option>`).join('');
    kindChg();
  };
  fill();
  $('#trk', b).onchange = kindChg;
  if ($('#trl', b)) $('#trl', b).onchange = fill;
  if ($('#trd', b)) $('#trd', b).onchange = fill;
  $('#trok', b).onclick = async () => {
    const id = curLoc(), dd = curDate(), k = $('#trk', b).value;
    let slot = k, start, end;
    if (k === 'dl') { start = '00:00'; end = '00:00'; }
    else if (k === 'cu') {
      start = $('#trs', b).value; end = $('#tre', b).value;
      if (!start || !end || start >= end) { $('#trerr', b).innerHTML = `<div class="err">${t('tr_err_time')}</div>`; return; }
      slot = start < '14:30' ? 's1' : 's2';
    } else { const [a, e] = DEF(dd, k); start = hm(a); end = hm(e); }
    try { await api('POST', '/api/training', { location_id: id, date: dd, slot, user_id: Number($('#tru', b).value), start, end, comment: $('#trc', b).value }); closeModal(); toast(t('saved')); done(id); }
    catch (e) { $('#trerr', b).innerHTML = errBox(e); }
  };
}
async function trainingDelete(id, done) {
  if (!confirm(t('tr_del_q'))) return;
  try { await api('DELETE', `/api/training/${id}`); toast(t('saved')); done(); } catch (e) { toast(e.message); }
}
/** Налаштування: особлива ставка за доставку під час зміни (картка на сторінці «Працівники»). */
async function rateRulesCard(box) {
  let rules = await api('GET', '/api/rate-rules');
  const locs = S.me.locations;
  const render = () => {
    box.innerHTML = `<div class="card"><h2 style="margin-top:0">💰 ${t('rr_title')}</h2><p class="small mute">${t('rr_help')}</p>
      ${rules.map((r, i) => `<div class="rr" data-i="${i}"><div class="row"><select class="rl">${locs.map(l => `<option value="${l.id}" ${l.id === r.location_id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
        <select class="rs">${['s1', 's2', 'rs'].map(s => `<option value="${s}" ${s === (r.slot || 's1') ? 'selected' : ''}>${t('slot_' + s)}</option>`).join('')}</select>
        <label>${t('c_rate')} <input class="rrate" type="number" step="0.1" min="0" value="${r.rate}" style="width:80px"> zł/${t('h')}</label><button class="sm danger rdel">✕</button></div>
        <div class="row small" style="margin-top:4px">${[0, 1, 2, 3, 4, 5, 6].map(d => `<label><input type="checkbox" class="rd" value="${d}" ${r.dows.includes(d) ? 'checked' : ''}> ${t('dow_' + d)}</label>`).join('')}</div>
        <label class="small"><input type="checkbox" class="rp" ${r.pallets ? 'checked' : ''}> ${t('rr_pallets')}</label></div>`).join('') || `<p class="mute small">${t('no_data')}</p>`}
      <div class="row"><button id="rradd">+ ${t('rr_add')}</button><span class="grow"></span><button class="pri" id="rrsave">${t('save')}</button></div></div>`;
    $$('.rr', box).forEach(row => {
      const r = rules[Number(row.dataset.i)];
      $('.rl', row).onchange = e => { r.location_id = Number(e.target.value); };
      $('.rrate', row).oninput = e => { r.rate = e.target.value; };
      $('.rs', row).onchange = e => { r.slot = e.target.value; };
      $$('.rd', row).forEach(c => c.onchange = () => { r.dows = $$('.rd', row).filter(x => x.checked).map(x => Number(x.value)); });
      $('.rp', row).onchange = e => { r.pallets = e.target.checked; };
      $('.rdel', row).onclick = () => { rules.splice(Number(row.dataset.i), 1); render(); };
    });
    $('#rradd', box).onclick = () => { rules.push({ location_id: S.loc, dows: [0, 2, 4], slot: 's1', rate: 35, pallets: false }); render(); };
    $('#rrsave', box).onclick = async () => { try { await api('PUT', '/api/rate-rules', { rules }); toast(t('saved')); rules = await api('GET', '/api/rate-rules'); render(); } catch (e) { toast(e.message); } };
  };
  render();
}
function budgetModal(v, e, done) {
  const isNew = !e.id; const kind = e.kind || 'expense';
  const defDate = today().startsWith(v.month) ? today() : v.month + '-01';
  const b = modal(`<h2>${isNew ? (kind === 'income' ? t('bg_add_income') : t('bg_add_expense')) : t('edit')}</h2>
    <label class="f"><span>${t('kind')}</span><select id="bk"><option value="expense">${t('bg_expense_one')}</option><option value="income" ${kind === 'income' ? 'selected' : ''}>${t('bg_income_one')}</option></select></label>
    <label class="f"><span>${t('bg_category')}</span><input id="bc" list="bgcats-${kind}" value="${esc(e.category || '')}" maxlength="80" placeholder="${kind === 'income' ? 'Wypłata pensji' : 'VAT, Хімія…'}"></label>
    <label class="f"><span>${t('bg_amount')}</span><input id="ba" type="number" step="0.01" min="0" value="${e.amount ?? ''}"></label>
    <label class="f"><span>${t('date')}</span><input id="bd" type="date" value="${e.date || defDate}" min="${v.month}-01" max="${v.month}-31"></label>
    <label class="f"><span>${t('comment_opt')}</span><input id="bcm" maxlength="300" value="${esc(e.comment || '')}" style="width:100%"></label><div id="berr"></div>
    <div class="row end"><button onclick="closeModal()">${t('cancel')}</button><button class="pri" id="bok">${t('save')}</button></div>`);
  $('#bk', b).onchange = x => $('#bc', b).setAttribute('list', 'bgcats-' + x.target.value);
  $('#bok', b).onclick = async () => {
    const body = { location_id: v.location_id, month: v.month, kind: $('#bk', b).value, category: $('#bc', b).value, amount: $('#ba', b).value, date: $('#bd', b).value, comment: $('#bcm', b).value };
    try { await api(isNew ? 'POST' : 'PUT', isNew ? '/api/budget/entries' : `/api/budget/entries/${e.id}`, body); closeModal(); toast(t('saved')); done(); }
    catch (er) { $('#berr', b).innerHTML = errBox(er); }
  };
}

window.closeModal = closeModal;
boot();
