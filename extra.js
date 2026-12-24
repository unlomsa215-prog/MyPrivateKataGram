'use strict';
// Пуш-уведомления, «без звука», отложенные сообщения и истории.
const fs = require('fs');
const path = require('path');
const push = require('./push');
const DAY = 86400000;
const PHOTO_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+\/]+=*$/;
const VIDEO_RE = /^\/media\/[a-f0-9]{32}\.(mp4|webm)$/;

module.exports = function extra({ app, db, auth, wallet, mediaDir }) {
  const { route, Fail } = wallet;
  let io = null;
  db.exec(`CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS push_subs(endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS mutes(user_id INTEGER NOT NULL, chat_id INTEGER NOT NULL, PRIMARY KEY(user_id, chat_id));
    CREATE TABLE IF NOT EXISTS scheduled(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, chat_id INTEGER NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, silent INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS stories(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, kind TEXT NOT NULL, src TEXT NOT NULL, caption TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS story_views(story_id INTEGER NOT NULL, user_id INTEGER NOT NULL, reaction TEXT NOT NULL DEFAULT '', stars INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY(story_id, user_id));`);

  // ключи пушей создаются один раз и живут в базе
  let row = db.prepare("SELECT v FROM kv WHERE k = 'vapid'").get();
  if (!row) {
    db.prepare("INSERT OR IGNORE INTO kv(k, v) VALUES('vapid', ?)").run(JSON.stringify(push.newKeys()));
    row = db.prepare("SELECT v FROM kv WHERE k = 'vapid'").get();
  }
  const keys = JSON.parse(row.v);

  // ---------- пуши ----------
  app.get('/api/push/key', auth, (req, res) => res.json({ key: keys.pub }));
  app.post('/api/push/subscribe', auth, route(req => {
    const s = req.body || {}, k = s.keys || {};
    if (!push.allowed(s.endpoint) || Buffer.from(String(k.p256dh), 'base64url').length !== 65 || Buffer.from(String(k.auth), 'base64url').length !== 16) throw new Fail('Подписка не подходит');
    db.prepare('INSERT OR REPLACE INTO push_subs(endpoint, user_id, p256dh, auth) VALUES(?,?,?,?)').run(s.endpoint, req.user.id, k.p256dh, k.auth);
  }));
  app.post('/api/push/unsubscribe', auth, route(req => {
    db.prepare('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?').run(String(req.body.endpoint || ''), req.user.id);
  }));

  const isWatching = uid => !!io && [...io.sockets.sockets.values()].some(s => s.user && s.user.id === uid && s.kgVisible !== false);
  const preview = t => {
    if (t[0] === '\u0002') return 'Перевод или подарок';
    if (t[0] === '\u0003') return '📷 Фото';
    if (t[0] === '\u0004') return '🎬 Видео';
    if (t[0] === '\u0005') return '📊 Опрос';
    if (t[0] === '\u0006') return t.includes('"round"') ? '⭕ Видеосообщение' : '🎤 Голосовое сообщение';
    if (t[0] === '\u0007') return '🎁 Розыгрыш';
    return t.slice(0, 150);
  };
  function mentioned(text, username) {
    if (/^[\u0001-\u0006]/.test(text)) return false;
    return (text.toLowerCase().match(/@[a-z][a-z0-9_]*/g) || []).includes('@' + String(username).toLowerCase());
  }
  global.kgPush = (chatId, from, text, silent) => {
    try {
      const chat = db.prepare('SELECT kind, title FROM chats WHERE id = ?').get(chatId);
      const sender = db.prepare('SELECT name FROM users WHERE id = ?').get(from);
      if (!chat || !sender || chat.kind === 'saved') return;
      const subs = db.prepare(`SELECT s.*, u.username FROM members m JOIN push_subs s ON s.user_id = m.user_id
        JOIN users u ON u.id = m.user_id WHERE m.chat_id = ? AND m.user_id <> ? AND u.banned = 0`).all(chatId, from);
      for (const s of subs) {
        if (isWatching(s.user_id)) continue;
        const me = mentioned(text, s.username);
        if (!me && db.prepare('SELECT 1 FROM mutes WHERE user_id = ? AND chat_id = ?').get(s.user_id, chatId)) continue;
        const title = chat.kind === 'private' ? sender.name : chat.title;
        const body = (me ? 'Вас упомянули: ' : '') + (chat.kind === 'group' ? sender.name + ': ' : '') + preview(text);
        push.send(s, { title, body, chat: chatId, silent }, keys).then(code => {
          if (code === 404 || code === 410) db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(s.endpoint);
        }).catch(e => console.error('push', e.message));
      }
    } catch (e) { console.error('push', e.message); }
  };

  // ---------- без звука ----------
  app.get('/api/mutes', auth, (req, res) => res.json(db.prepare('SELECT chat_id FROM mutes WHERE user_id = ?').all(req.user.id).map(r => r.chat_id)));
  app.post('/api/mutes', auth, route(req => {
    const id = Number(req.body.chatId);
    if (req.body.on) db.prepare('INSERT OR IGNORE INTO mutes(user_id, chat_id) SELECT user_id, chat_id FROM members WHERE chat_id = ? AND user_id = ?').run(id, req.user.id);
    else db.prepare('DELETE FROM mutes WHERE user_id = ? AND chat_id = ?').run(req.user.id, id);
  }));

  // ---------- отложенные сообщения ----------
  app.get('/api/scheduled', auth, (req, res) => res.json(db.prepare('SELECT id, text, at, silent FROM scheduled WHERE user_id = ? AND chat_id = ? ORDER BY at').all(req.user.id, Number(req.query.chatId))));
  app.post('/api/scheduled', auth, route(req => {
    const chatId = Number(req.body.chatId), at = Number(req.body.at);
    const text = String(req.body.text || '').replace(/[\u0001-\u0007]/g, '').trim().slice(0, 4000);
    const no = wallet.canPost(chatId, req.user.id);
    if (no || !text) throw new Fail(no || 'Пустое сообщение');
    if (!(at > Date.now() + 5000 && at < Date.now() + 365 * DAY)) throw new Fail('Выберите время в будущем, не дальше года');
    if (db.prepare('SELECT COUNT(*) n FROM scheduled WHERE user_id = ?').get(req.user.id).n >= 50) throw new Fail('Не больше 50 отложенных');
    db.prepare('INSERT INTO scheduled(user_id, chat_id, text, at, silent) VALUES(?,?,?,?,?)').run(req.user.id, chatId, text, at, req.body.silent ? 1 : 0);
  }));
  app.post('/api/scheduled/:id/delete', auth, route(req => {
    db.prepare('DELETE FROM scheduled WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  }));
  setInterval(() => {
    try {
      for (const m of db.prepare('SELECT * FROM scheduled WHERE at <= ? ORDER BY at LIMIT 50').all(Date.now())) {
        db.prepare('DELETE FROM scheduled WHERE id = ?').run(m.id);
        if (db.prepare('SELECT 1 FROM users WHERE id = ? AND banned = 0 AND deleted = 0').get(m.user_id))
          wallet.sendMsg(m.user_id, { chatId: m.chat_id, text: m.text, silent: !!m.silent }, true);
      }
    } catch (e) { console.error('scheduled', e.message); }
  }, 3000).unref();

  // ---------- истории: видят те, с кем есть личный чат или общая группа ----------
  const CONTACTS = `SELECT b.user_id FROM members a JOIN members b ON b.chat_id = a.chat_id JOIN chats c ON c.id = a.chat_id
    WHERE a.user_id = ? AND c.kind IN ('private','group') AND c.id <> COALESCE((SELECT CAST(v AS INTEGER) FROM kv WHERE k = 'public_chat'), 0)`;
  const contacts = uid => [...new Set([uid, ...db.prepare(CONTACTS).all(uid).map(r => r.user_id)])];
  const announce = uid => io && contacts(uid).forEach(id => io.to('user:' + id).emit('story'));
  const visible = (id, uid) => {
    const s = db.prepare('SELECT * FROM stories WHERE id = ? AND created > ?').get(Number(id), Date.now() - DAY);
    if (!s || !contacts(uid).includes(s.user_id)) throw new Fail('История недоступна');
    return s;
  };
  app.get('/api/stories', auth, (req, res) => {
    const me = req.user.id, ids = contacts(me);
    const rows = db.prepare(`SELECT s.*, u.name, v.story_id AS seen, v.reaction,
        (SELECT COUNT(*) FROM story_views x WHERE x.story_id = s.id) AS views
      FROM stories s JOIN users u ON u.id = s.user_id LEFT JOIN story_views v ON v.story_id = s.id AND v.user_id = ?
      WHERE s.created > ? AND u.banned = 0 AND s.user_id IN (${ids.map(() => '?').join(',')}) ORDER BY s.id`).all(me, Date.now() - DAY, ...ids);
    const by = new Map();
    for (const r of rows) {
      if (!by.has(r.user_id)) by.set(r.user_id, { userId: r.user_id, name: r.name, mine: r.user_id === me, items: [] });
      by.get(r.user_id).items.push({ id: r.id, kind: r.kind, src: r.src, caption: r.caption, created: r.created, seen: !!r.seen, reaction: r.reaction || '', views: r.user_id === me ? r.views : 0 });
    }
    res.json([...by.values()]);
  });
  app.post('/api/stories', auth, route(req => {
    const b = req.body || {};
    const kind = b.video !== undefined ? 'video' : 'photo', src = kind === 'video' ? b.video : b.photo;
    if (typeof src !== 'string' || (kind === 'video' ? !VIDEO_RE.test(src) || !fs.existsSync(path.join(mediaDir, src.slice(7))) : src.length > 900000 || !PHOTO_RE.test(src))) throw new Fail('Файл не подходит');
    if (db.prepare('SELECT COUNT(*) n FROM stories WHERE user_id = ? AND created > ?').get(req.user.id, Date.now() - DAY).n >= 20) throw new Fail('Не больше 20 историй в сутки');
    db.prepare('INSERT INTO stories(user_id, kind, src, caption, created) VALUES(?,?,?,?,?)').run(req.user.id, kind, src, String(b.caption || '').trim().slice(0, 200), Date.now());
    setImmediate(() => announce(req.user.id));
  }));
  app.post('/api/stories/:id/view', auth, route(req => {
    const s = visible(req.params.id, req.user.id);
    if (s.user_id === req.user.id) return;
    db.prepare('INSERT OR IGNORE INTO story_views(story_id, user_id, at) VALUES(?,?,?)').run(s.id, req.user.id, Date.now());
    const r = req.body.reaction;
    if (['❤️', '🔥', '😂', '👍', '😮'].includes(r)) db.prepare('UPDATE story_views SET reaction = ? WHERE story_id = ? AND user_id = ?').run(r, s.id, req.user.id);
  }));
  app.post('/api/stories/:id/star', auth, route(req => {
    const s = visible(req.params.id, req.user.id), n = Number(req.body.stars);
    if (s.user_id === req.user.id) throw new Fail('Это ваша история');
    if (!Number.isInteger(n) || n < 1 || n > 10000) throw new Fail('От 1 до 10 000 ★');
    const to = db.prepare('SELECT name FROM users WHERE id = ?').get(s.user_id);
    wallet.move(req.user.id, 'stars', -n, 'transfer', 'Звёзды за историю', to.name);
    wallet.move(s.user_id, 'stars', n, 'transfer', 'Звёзды за историю', req.user.name);
    db.prepare('INSERT OR IGNORE INTO story_views(story_id, user_id, at) VALUES(?,?,?)').run(s.id, req.user.id, Date.now());
    db.prepare('UPDATE story_views SET stars = stars + ? WHERE story_id = ? AND user_id = ?').run(n, s.id, req.user.id);
  }));
  app.get('/api/stories/:id/viewers', auth, route(req => {
    const s = visible(req.params.id, req.user.id);
    if (s.user_id !== req.user.id) throw new Fail('Только для автора');
    return db.prepare('SELECT u.name, v.reaction, v.stars FROM story_views v JOIN users u ON u.id = v.user_id WHERE v.story_id = ? ORDER BY v.at DESC').all(s.id);
  }));
  function drop(s) {
    db.prepare('DELETE FROM story_views WHERE story_id = ?').run(s.id);
    db.prepare('DELETE FROM stories WHERE id = ?').run(s.id);
    if (s.kind === 'video' && VIDEO_RE.test(s.src) && !db.prepare('SELECT 1 FROM messages WHERE instr(text, ?) > 0').get(s.src) && !db.prepare('SELECT 1 FROM stories WHERE src = ?').get(s.src))
      fs.rmSync(path.join(mediaDir, s.src.slice(7)), { force: true });
  }
  app.post('/api/stories/:id/delete', auth, route(req => {
    const s = db.prepare('SELECT * FROM stories WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (s) drop(s);
    setImmediate(() => announce(req.user.id));
  }));
  setInterval(() => {
    try { db.prepare('SELECT * FROM stories WHERE created <= ?').all(Date.now() - DAY).forEach(drop); } catch (e) { console.error('stories', e.message); }
  }, 600000).unref();

  global.kgExtraAttach = server => {
    io = server;
    io.on('connection', socket => socket.on('visibility', d => { socket.kgVisible = !!(d && d.visible); }));
  };
};
