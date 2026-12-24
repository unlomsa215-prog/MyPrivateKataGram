'use strict';
// Кошелёк (TON и звёзды), переводы, Premium, передача подарков и функции чата.
// Всё виртуальное: реальных денег и блокчейна здесь нет.
const RATE = 200;                       // 1 TON = 200 ★
const TON = 1000;                       // TON хранится в тысячных долях
const DAY_LIMIT = { stars: 50000, ton: 100 * TON };
const PLANS = { 1: { stars: 350, ton: 1750 }, 3: { stars: 1000, ton: 5000 }, 12: { stars: 2800, ton: 14000 } };
const EMOJI_RE = /^(\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F|\u200D){1,8}$/u;
const IMG_RE = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+\/]+=*$/;

module.exports = function wallet({ app, db, auth, tooFast, giftView }) {
  let io = null;
  for (const c of ['users ADD COLUMN ton INTEGER NOT NULL DEFAULT 0', 'users ADD COLUMN premium_until INTEGER NOT NULL DEFAULT 0',
    'users ADD COLUMN last_seen INTEGER NOT NULL DEFAULT 0', "gifts ADD COLUMN currency TEXT NOT NULL DEFAULT 'stars'",
    'messages ADD COLUMN reply_to INTEGER', 'messages ADD COLUMN edited INTEGER NOT NULL DEFAULT 0',
    "messages ADD COLUMN reactions TEXT NOT NULL DEFAULT '{}'", 'chats ADD COLUMN pin_msg INTEGER', 'messages ADD COLUMN fwd INTEGER NOT NULL DEFAULT 0',
    'members ADD COLUMN last_read INTEGER NOT NULL DEFAULT 0',
    'messages ADD COLUMN silent INTEGER NOT NULL DEFAULT 0']) {
    try { db.exec('ALTER TABLE ' + c); } catch (e) { /* колонка уже есть */ }
  }
  db.exec(`CREATE TABLE IF NOT EXISTS tx(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, cur TEXT NOT NULL,
    amount INTEGER NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, peer TEXT NOT NULL DEFAULT '', comment TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS tx_user ON tx(user_id, id);`);

  const log = (uid, cur, amount, type, title, peer = '', comment = '') => db.prepare(
    'INSERT INTO tx(user_id, cur, amount, type, title, peer, comment, created) VALUES(?,?,?,?,?,?,?,?)')
    .run(uid, cur, amount, type, title, peer, comment, Date.now());
  const col = cur => (cur === 'ton' ? 'ton' : 'coins');
  const balanceOf = uid => db.prepare('SELECT coins AS stars, ton FROM users WHERE id = ?').get(uid);
  // изменить баланс и записать операцию; отрицательный остаток запрещён
  function move(uid, cur, amount, type, title, peer, comment) {
    const r = db.prepare(`UPDATE users SET ${col(cur)} = ${col(cur)} + ? WHERE id = ? AND ${col(cur)} + ? >= 0`).run(amount, uid, amount);
    if (!r.changes) throw new Fail(cur === 'ton' ? 'Недостаточно TON' : 'Недостаточно звёзд');
    log(uid, cur, amount, type, title, peer, comment);
  }
  class Fail extends Error {}
  // все изменения внутри одной транзакции: при ошибке не меняется ничего
  const route = fn => (req, res, next) => {
    try { res.json(db.transaction(() => fn(req))() || { ok: true }); }
    catch (e) { if (e instanceof Fail) return res.status(400).json({ error: e.message }); next(e); }
  };
  const curOf = v => { if (v !== 'stars' && v !== 'ton') throw new Fail('Неизвестная валюта'); return v; };
  // сумма из запроса -> целое число единиц хранения
  function units(v, cur) {
    const x = Number(v) * (cur === 'ton' ? TON : 1), n = Math.round(x);
    if (!Number.isFinite(x) || Math.abs(x - n) > 1e-6 || n < 1 || n > 1e9) {
      throw new Fail(cur === 'ton' ? 'TON: от 0.001, не больше 3 знаков после точки' : 'Звёзды: целое число от 1');
    }
    return n;
  }
  const human = (n, cur) => (cur === 'ton' ? n / TON + ' TON' : n + ' ★');
  function recipient(req) {
    const u = db.prepare('SELECT * FROM users WHERE id = ? AND deleted = 0 AND banned = 0').get(Number(req.body.userId));
    if (!u) throw new Fail('Получатель не найден');
    if (u.id === req.user.id) throw new Fail('Нельзя отправить себе');
    return u;
  }
  function privateChat(a, b) {
    const c = db.prepare(`SELECT c.id FROM chats c JOIN members x ON x.chat_id = c.id AND x.user_id = ?
      JOIN members y ON y.chat_id = c.id AND y.user_id = ? WHERE c.kind = 'private' LIMIT 1`).get(a, b);
    if (c) return c.id;
    const id = db.prepare("INSERT INTO chats(title, kind) VALUES('', 'private')").run().lastInsertRowid;
    db.prepare('INSERT INTO members(chat_id, user_id) VALUES(?,?),(?,?)').run(id, a, id, b);
    return id;
  }

  // ---------- сообщения ----------
  const members = chatId => db.prepare('SELECT user_id FROM members WHERE chat_id = ?').all(chatId).map(r => r.user_id);
  const toChat = (chatId, ev, data) => io && members(chatId).forEach(id => io.to('user:' + id).emit(ev, data));
  function msgView(id) {
    const m = db.prepare(`SELECT m.*, u.name, u.username, u.badge FROM messages m JOIN users u ON u.id = m.user_id WHERE m.id = ?`).get(id);
    if (!m) return null;
    return { gw: m.text[0] === '\u0007' && global.kgGiveaway ? global.kgGiveaway(m.text) : undefined, id: m.id, chat_id: m.chat_id, user_id: m.user_id, text: m.text, created: m.created, name: m.name, username: m.username,
      badge: m.badge, reply_to: m.reply_to, edited: !!m.edited, fwd: !!m.fwd, silent: !!m.silent, reactions: JSON.parse(m.reactions || '{}') };
  }
  function insertMsg(chatId, uid, text, replyTo = null, fwd = 0, silent = 0) {
    if (global.kgRandom) setImmediate(() => global.kgRandom(chatId, uid, String(text)));
    if (global.kgPush) setImmediate(() => global.kgPush(chatId, uid, String(text), !!silent));
    if (global.kgBot) setImmediate(() => global.kgBot(chatId, uid, String(text), (bot, t) => toChat(chatId, 'message', msgView(insertMsg(chatId, bot, t)))));
    return db.prepare('INSERT INTO messages(chat_id, user_id, text, created, reply_to, fwd, silent) VALUES(?,?,?,?,?,?,?)')
      .run(chatId, uid, text, Date.now(), replyTo, fwd ? 1 : 0, silent ? 1 : 0).lastInsertRowid;
  }
  // служебная карточка перевода: \u0002 пользователь сам отправить не может
  function moneyMsg(from, to, data) {
    const chatId = privateChat(from, to);
    const id = insertMsg(chatId, from, '\u0002' + JSON.stringify(data));
    setImmediate(() => toChat(chatId, 'message', msgView(id)));
    return chatId;
  }
  const memberOf = (chatId, uid) => !!db.prepare('SELECT 1 FROM members WHERE chat_id = ? AND user_id = ?').get(chatId, uid);

  // ---------- кошелёк ----------
  app.get('/api/wallet', auth, route(req => ({
    ...balanceOf(req.user.id), rate: RATE, plans: PLANS,
    premiumUntil: db.prepare('SELECT premium_until AS p FROM users WHERE id = ?').get(req.user.id).p,
    premium: !!req.user.premium,
    tx: db.prepare('SELECT * FROM tx WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(req.user.id)
  })));

  // тестовое пополнение с суточным лимитом
  app.post('/api/wallet/topup', auth, route(req => {
    const cur = curOf(req.body.cur), n = units(req.body.amount, cur);
    const got = db.prepare("SELECT COALESCE(SUM(amount),0) AS s FROM tx WHERE user_id = ? AND cur = ? AND type = 'topup' AND created > ?")
      .get(req.user.id, cur, Date.now() - 86400000).s;
    if (got + n > DAY_LIMIT[cur]) throw new Fail('Лимит тестового пополнения: ' + human(DAY_LIMIT[cur], cur) + ' в сутки');
    move(req.user.id, cur, n, 'topup', 'Пополнение (тест)');
  }));

  app.post('/api/wallet/send', auth, route(req => {
    const cur = curOf(req.body.cur), n = units(req.body.amount, cur), to = recipient(req);
    const comment = String(req.body.comment || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 100);
    if (tooFast(req.user.id)) throw new Fail('Слишком часто. Подождите несколько секунд');
    move(req.user.id, cur, -n, 'send', 'Перевод', to.name, comment);
    move(to.id, cur, n, 'receive', 'Перевод', req.user.name, comment);
    return { chatId: moneyMsg(req.user.id, to.id, { k: cur, a: n, c: comment }) };
  }));

  app.post('/api/wallet/exchange', auth, route(req => {
    const from = curOf(req.body.from);
    let stars, milli;
    if (from === 'stars') { stars = units(req.body.amount, 'stars'); milli = stars * TON / RATE; }
    else {
      stars = Math.floor(units(req.body.amount, 'ton') * RATE / TON);
      milli = stars * TON / RATE;
      if (!stars) throw new Fail('Минимум ' + 1 / RATE + ' TON');
    }
    if (from === 'stars') { move(req.user.id, 'stars', -stars, 'exchange', 'Обмен на TON'); move(req.user.id, 'ton', milli, 'exchange', 'Обмен звёзд'); }
    else { move(req.user.id, 'ton', -milli, 'exchange', 'Обмен на звёзды'); move(req.user.id, 'stars', stars, 'exchange', 'Обмен TON'); }
  }));

  // ---------- Premium: себе или в подарок ----------
  app.post('/api/premium', auth, route(req => {
    const months = Number(req.body.months), cur = curOf(req.body.cur), plan = PLANS[months];
    if (!plan) throw new Fail('Выберите срок');
    const to = req.body.userId ? recipient(req) : db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (to.premium && !to.premium_until) throw new Fail('Premium уже выдан навсегда');
    const title = 'Premium на ' + months + ' мес.';
    move(req.user.id, cur, -plan[cur], 'premium', title, to.id === req.user.id ? '' : to.name);
    const until = Math.max(Date.now(), to.premium_until) + months * 30 * 86400000;
    db.prepare('UPDATE users SET premium = 1, premium_until = ? WHERE id = ?').run(until, to.id);
    if (to.id !== req.user.id) moneyMsg(req.user.id, to.id, { k: 'premium', a: months });
  }));

  // ---------- подарки: передать другому или вернуть в магазин ----------
  function myGift(req) {
    const g = db.prepare('SELECT * FROM gifts WHERE id = ? AND owner_id = ?').get(Number(req.params.id), req.user.id);
    if (!g) throw new Fail('Подарок не найден');
    if (g.listed) throw new Fail('Сначала снимите с продажи');
    return g;
  }
  app.post('/api/gifts/:id/transfer', auth, route(req => {
    const g = myGift(req), to = recipient(req), v = giftView(g);
    db.prepare('UPDATE gifts SET owner_id = ?, worn = 0, pinned = 0 WHERE id = ?').run(to.id, g.id);
    log(req.user.id, 'stars', 0, 'gift', 'Отправлен: ' + v.name, to.name);
    log(to.id, 'stars', 0, 'gift', 'Получен: ' + v.name, req.user.name);
    return { chatId: moneyMsg(req.user.id, to.id, { k: 'gift', id: g.id, n: v.name, base: v.base, nft: v.nft, serial: v.serial }) };
  }));
  app.post('/api/gifts/:id/convert', auth, route(req => {
    const g = myGift(req);
    if (g.nft) throw new Fail('NFT можно только продать на маркете или подарить');
    // цена возврата фиксированная, чтобы нельзя было заработать на скачках цены
    const back = { pepe: 8000, dog: 2000, tree: 80, bear_terror: 120, bear_zombie: 120 }[g.base] || 40;
    db.prepare('DELETE FROM gifts WHERE id = ?').run(g.id);
    move(req.user.id, 'stars', back, 'sale', 'Возврат подарка');
    return { stars: back };
  }));

  // подарки в чужом профиле
  app.get('/api/users/:id/gifts', auth, route(req => db.prepare('SELECT * FROM gifts WHERE owner_id = ? ORDER BY id')
    .all(Number(req.params.id)).map(giftView)));

  // ---------- сокеты ----------
  const online = new Map();             // userId -> число подключений
  const presence = uid => ({ userId: uid, online: online.has(uid), lastSeen: db.prepare('SELECT last_seen AS t FROM users WHERE id = ?').get(uid)?.t || 0 });

  app.get('/api/chats/:id/state', auth, route(req => {
    const id = Number(req.params.id);
    if (!memberOf(id, req.user.id)) throw new Fail('Нет доступа');
    const chat = db.prepare('SELECT kind FROM chats WHERE id = ?').get(id);
    const others = db.prepare('SELECT user_id, last_read FROM members WHERE chat_id = ? AND user_id <> ?').all(id, req.user.id);
    return { read: Math.max(0, ...others.map(o => o.last_read)), peer: chat.kind === 'private' && others[0] ? presence(others[0].user_id) : null };
  }));
  app.get('/api/unread', auth, route(req => Object.fromEntries(db.prepare(`SELECT m.chat_id AS c, COUNT(*) AS n FROM messages m
    JOIN members mm ON mm.chat_id = m.chat_id AND mm.user_id = ? WHERE m.id > mm.last_read AND m.user_id <> ? GROUP BY m.chat_id`)
    .all(req.user.id, req.user.id).map(r => [r.c, r.n]))));

  function canPost(chatId, uid) {
    if (!memberOf(chatId, uid)) return 'Нельзя отправить';
    const chat = db.prepare('SELECT kind, owner_id FROM chats WHERE id = ?').get(chatId);
    if (chat.kind === 'channel' && chat.owner_id !== uid) return 'Писать в канал может только владелец';
    return '';
  }

  // общий путь отправки: из сокета и из отложенных сообщений
  function sendMsg(uid, d, planned = false) {
        const chatId = Number(d.chatId);
        let text = String(d.text || '').replace(/[\u0001-\u0007]/g, '').trim().slice(0, 4000);
        if (d.photo !== undefined) {
          if (typeof d.photo !== 'string' || d.photo.length > 700000 || !IMG_RE.test(d.photo)) return { error: 'Фото слишком большое' };
          text = '\u0003' + d.photo;
        }
        if (d.video !== undefined) {
          if (!/^\/media\/[a-f0-9]{32}\.(mp4|webm)$/.test(d.video)) return { error: 'Видео не загрузилось' };
          text = '\u0004' + d.video;
        }
        if (d.poll !== undefined) {
          const q = String(d.poll.q || '').trim().slice(0, 200), o = [].concat(d.poll.o || []).map(x => String(x).trim().slice(0, 100)).filter(Boolean).slice(0, 10);
          if (!q || o.length < 2) return { error: 'Нужен вопрос и минимум 2 варианта' };
          text = '\u0005' + JSON.stringify({ q, o });
        }
        if (d.media !== undefined) {
          const x = d.media || {}, sec = Math.round(Number(x.d));
          if (!['voice', 'round'].includes(x.k) || !/^\/media\/[a-f0-9]{32}\.(mp4|webm)$/.test(x.u) || !(sec >= 1 && sec <= (x.k === 'round' ? 61 : 301))) return { error: 'Запись не загрузилась' };
          const w = x.k === 'voice' ? [].concat(x.w || []).slice(0, 40).map(n => Math.max(0, Math.min(31, Math.round(Number(n)) || 0))) : undefined;
          text = '\u0006' + JSON.stringify({ k: x.k, u: x.u, d: sec, w });
        }
        const no = canPost(chatId, uid);
        if (no || !text) return { error: no || 'Пустое сообщение' };
        if (!planned && tooFast(uid)) return { error: 'Слишком часто. Подождите несколько секунд' };
        const re = d.replyTo && db.prepare('SELECT id FROM messages WHERE id = ? AND chat_id = ?').get(Number(d.replyTo), chatId);
        const id = insertMsg(chatId, uid, text, re ? re.id : null, 0, d.silent === true);
        toChat(chatId, 'message', msgView(id));
        return { ok: true, id };
      }

  function attach(server) {
    io = server;
    io.on('connection', socket => {
      const uid = socket.user.id;
      const announce = () => {
        const p = presence(uid);
        db.prepare(`SELECT DISTINCT b.user_id FROM members a JOIN members b ON b.chat_id = a.chat_id JOIN chats c ON c.id = a.chat_id
          WHERE a.user_id = ? AND b.user_id <> ? AND c.kind = 'private'`).all(uid, uid).forEach(r => io.to('user:' + r.user_id).emit('presence', p));
      };
      online.set(uid, (online.get(uid) || 0) + 1);
      if (online.get(uid) === 1) announce();
      socket.on('disconnect', () => {
        const n = (online.get(uid) || 1) - 1;
        if (n > 0) return online.set(uid, n);
        online.delete(uid);
        db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(Date.now(), uid);
        announce();
      });
      // любой неверный пакет не должен ронять сервер
      const on = (ev, fn) => socket.on(ev, (data, ack) => {
        const reply = typeof ack === 'function' ? ack : () => {};
        try { reply(fn(data || {}) || { ok: true }); } catch (e) { console.error(ev, e.message); reply({ error: 'Ошибка сервера' }); }
      });
      on('send', d => sendMsg(uid, d));
      const own = d => db.prepare('SELECT * FROM messages WHERE id = ? AND user_id = ?').get(Number(d.id), uid);
      on('edit', d => {
        const m = own(d), text = String(d.text || '').replace(/[\u0001-\u0007]/g, '').trim().slice(0, 4000);
        if (!m || !text || /^[\u0001-\u0007]/.test(m.text) || !memberOf(m.chat_id, uid)) return { error: 'Нельзя изменить' };
        db.prepare('UPDATE messages SET text = ?, edited = 1 WHERE id = ?').run(text, m.id);
        toChat(m.chat_id, 'update', msgView(m.id));
      });
      on('delete', d => {
        // владелец общего чата может удалять чужие сообщения (модерация)
        let m = own(d);
        if (!m && global.kgPublicChat) {
          const x = db.prepare('SELECT * FROM messages WHERE id = ? AND chat_id = ?').get(Number(d.id), global.kgPublicChat);
          if (x && db.prepare('SELECT 1 FROM chats WHERE id = ? AND owner_id = ?').get(x.chat_id, uid)) m = x;
        }
        if (!m || m.text[0] === '\u0002' || !memberOf(m.chat_id, uid)) return { error: 'Нельзя удалить' };
        db.prepare('DELETE FROM messages WHERE id = ?').run(m.id);
        toChat(m.chat_id, 'deleted', { id: m.id, chat_id: m.chat_id });
      });
      on('forward', d => {
        const m = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(d.id)), chatId = Number(d.chatId);
        if (!m || !memberOf(m.chat_id, uid) || /^[\u0001\u0002]/.test(m.text)) return { error: 'Нельзя переслать' };
        const no = canPost(chatId, uid);
        if (no) return { error: no };
        if (tooFast(uid)) return { error: 'Слишком часто. Подождите несколько секунд' };
        toChat(chatId, 'message', msgView(insertMsg(chatId, uid, m.text, null, 1)));
      });
      on('react', d => {
        const m = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(d.id));
        if (!m || !memberOf(m.chat_id, uid) || typeof d.emoji !== 'string' || !EMOJI_RE.test(d.emoji)) return { error: 'Нельзя' };
        const r = JSON.parse(m.reactions || '{}'), had = (r[d.emoji] || []).includes(uid);
        for (const k of Object.keys(r)) { if (k[0] === '\u0005') continue; r[k] = r[k].filter(x => x !== uid); if (!r[k].length) delete r[k]; }
        if (!had) r[d.emoji] = [...(r[d.emoji] || []), uid];
        db.prepare('UPDATE messages SET reactions = ? WHERE id = ?').run(JSON.stringify(r), m.id);
        toChat(m.chat_id, 'update', msgView(m.id));
      });
      on('vote', d => {
        const m = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(d.id)), n = Number(d.n);
        if (!m || m.text[0] !== '\u0005' || !memberOf(m.chat_id, uid) || !(n >= 0 && n < JSON.parse(m.text.slice(1)).o.length) || !Number.isInteger(n)) return { error: 'Нельзя' };
        const r = JSON.parse(m.reactions || '{}'), key = '\u0005' + n, had = (r[key] || []).includes(uid);
        for (const k of Object.keys(r)) if (k[0] === '\u0005') r[k] = r[k].filter(x => x !== uid);
        if (!had) r[key] = [...(r[key] || []), uid];
        db.prepare('UPDATE messages SET reactions = ? WHERE id = ?').run(JSON.stringify(r), m.id);
        toChat(m.chat_id, 'update', msgView(m.id));
      });
      const pinOf = chatId => db.prepare('SELECT m.id, m.text FROM chats c JOIN messages m ON m.id = c.pin_msg AND m.chat_id = c.id WHERE c.id = ?').get(chatId) || null;
      on('getpin', d => {
        if (!memberOf(Number(d.chatId), uid)) return { error: 'Нет доступа' };
        return { ok: true, pin: pinOf(Number(d.chatId)) };
      });
      on('pin', d => {
        const chatId = Number(d.chatId), c = db.prepare('SELECT owner_id FROM chats WHERE id = ?').get(chatId);
        if (!c || !memberOf(chatId, uid) || (c.owner_id && c.owner_id !== uid)) return { error: 'Закреплять может только владелец' };
        const m = d.id && db.prepare('SELECT id FROM messages WHERE id = ? AND chat_id = ?').get(Number(d.id), chatId);
        db.prepare('UPDATE chats SET pin_msg = ? WHERE id = ?').run(m ? m.id : null, chatId);
        toChat(chatId, 'pin', { chat_id: chatId, pin: pinOf(chatId) });
      });
      on('read', d => {
        const chatId = Number(d.chatId);
        if (!memberOf(chatId, uid)) return;
        const last = db.prepare('SELECT COALESCE(MAX(id),0) AS n FROM messages WHERE chat_id = ?').get(chatId).n;
        const r = db.prepare('UPDATE members SET last_read = ? WHERE chat_id = ? AND user_id = ? AND last_read < ?').run(last, chatId, uid, last);
        if (r.changes) toChat(chatId, 'read', { chat_id: chatId, user_id: uid, last });
      });
      on('typing', d => {
        const chatId = Number(d.chatId);
        if (canPost(chatId, uid)) return;
        members(chatId).filter(id => id !== uid).forEach(id => io.to('user:' + id).emit('typing', { chat_id: chatId, name: socket.user.name }));
      });
    });
  }

  const expire = () => db.prepare('UPDATE users SET premium = 0, premium_until = 0 WHERE premium_until > 0 AND premium_until < ?').run(Date.now());
  return { attach, insertMsg, toChat, msgView, sendMsg, canPost, Fail, route, move, log, expire, msgView, TON, RATE };
};
