'use strict';
/*
 * Фото палет під час підтвердження доставки (для перевірки кількості).
 * Бачать лише працівник, який зробив фото, і адміністратори.
 */
const { db, all, get, run } = require('./db');
const L = require('./logic');

db.exec(`CREATE TABLE IF NOT EXISTS delivery_photos (id INTEGER PRIMARY KEY, location_id INTEGER NOT NULL, date TEXT NOT NULL, user_id INTEGER,
  mime TEXT, data BLOB NOT NULL, created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS ix_dphotos ON delivery_photos(location_id, date);`);

const MAX = 5, MAX_BYTES = 3 * 1024 * 1024;
const count = list => (Array.isArray(list) ? list.filter(p => p && p.data).length : 0);
function save(locId, date, userId, photos, t) {
  const list = (Array.isArray(photos) ? photos : []).filter(p => p && p.data);
  if (get('SELECT count(*) c FROM delivery_photos WHERE location_id=? AND date=?', locId, date).c + list.length > MAX * 2) throw Object.assign(new Error(t('err_photo_count', { n: MAX })), { status: 400 });
  if (list.length > MAX) throw Object.assign(new Error(t('err_photo_count', { n: MAX })), { status: 400 });
  const ids = [];
  for (const p of list) {
    const buf = Buffer.from(String(p.data).replace(/^data:[^,]+,/, ''), 'base64');
    if (!buf.length) continue;
    if (buf.length > MAX_BYTES) throw Object.assign(new Error(t('err_photo_big')), { status: 400 });
    const mime = /^image\/(jpeg|png|webp)$/.test(p.mime) ? p.mime : 'image/jpeg';
    ids.push(Number(run('INSERT INTO delivery_photos(location_id,date,user_id,mime,data) VALUES(?,?,?,?,?)', locId, date, userId, mime, buf).lastInsertRowid));
  }
  return ids;
}
/** Які фото доставки бачить користувач: адміністратор — усі, працівник — лише свої. */
function visible(locId, date, user) {
  const rows = all('SELECT id, user_id, created_at FROM delivery_photos WHERE location_id=? AND date=? ORDER BY id', locId, date);
  return L.isAdmin(user, locId) ? rows : rows.filter(r => r.user_id === user.id);
}
/** Надіслати фото палет адміністраторам у Telegram. */
function sendToAdmins(locId, ids, caption, exceptId) {
  const tg = require('./telegram');
  const admins = require('./notify').adminRecipients(locId); admins.delete(exceptId);
  for (const uid of admins) {
    const u = get('SELECT * FROM users WHERE id=? AND active=1', uid); if (!u || !u.tg_chat_id) continue;
    ids.forEach((id, i) => { const ph = get('SELECT * FROM delivery_photos WHERE id=?', id); if (ph) tg.sendPhoto(u.tg_chat_id, ph.data, ph.mime, i === 0 ? caption : ''); });
  }
}
function register(app, h) {
  const { wrap, bad, forbid } = h;
  app.get('/api/deliveries/photo/:id', wrap((req, res) => {
    const ph = get('SELECT * FROM delivery_photos WHERE id=?', Number(req.params.id)); if (!ph) bad('not found');
    if (!L.isAdmin(req.user, ph.location_id) && ph.user_id !== req.user.id) forbid(); // інші працівники не бачать
    res.setHeader('Content-Type', ph.mime || 'image/jpeg'); res.setHeader('Cache-Control', 'private, max-age=86400');
    res.end(Buffer.from(ph.data));
  }));
}
module.exports = { register, save, visible, count, sendToAdmins };
