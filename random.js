'use strict';
// @RandomizeBot: розыгрыши в каналах и группах и случайные числа. Звёзды виртуальные.
const crypto = require('crypto');

module.exports = function random({ app, db, auth, wallet, taken }) {
  const { route, Fail } = wallet;
  db.exec(`CREATE TABLE IF NOT EXISTS giveaways(id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id INTEGER NOT NULL, chat_id INTEGER NOT NULL, msg_id INTEGER,
    title TEXT NOT NULL, winners INTEGER NOT NULL, stars INTEGER NOT NULL DEFAULT 0, ends INTEGER NOT NULL, conds TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'active', result TEXT NOT NULL DEFAULT '[]', created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS gw_entries(gw_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY(gw_id, user_id));`);

  // сам бот — обычный пользователь без возможности входа
  let bot = db.prepare("SELECT id FROM users WHERE phone = 'bot:randomizer'").get();
  if (!bot) {
    let name = 'RandomizeBot', n = 0;
    while (taken(name)) name = 'Randomize' + (++n) + 'Bot';
    db.prepare("INSERT INTO users(phone, name, username, pass_hash, verified, created) VALUES('bot:randomizer', 'Рандомайзер', ?, '00:00', 1, ?)").run(name, Date.now());
    bot = db.prepare("SELECT id FROM users WHERE phone = 'bot:randomizer'").get();
  }
  const BOT = bot.id;
  const send = (chatId, uid, text) => {
    const id = wallet.insertMsg(chatId, uid, text);
    wallet.toChat(chatId, 'message', wallet.msgView(id));
    return id;
  };
  function privateChat(uid) {
    const has = db.prepare(`SELECT c.id FROM chats c JOIN members a ON a.chat_id = c.id AND a.user_id = ? JOIN members b ON b.chat_id = c.id AND b.user_id = ? WHERE c.kind = 'private' LIMIT 1`).get(uid, BOT);
    if (has) return { id: has.id, fresh: false };
    const id = db.prepare("INSERT INTO chats(title, kind) VALUES('', 'private')").run().lastInsertRowid;
    db.prepare('INSERT INTO members(chat_id, user_id) VALUES(?,?),(?,?)').run(id, uid, id, BOT);
    return { id, fresh: true };
  }
  const HELP = '🎲 Я провожу розыгрыши и выбираю случайное.\n\nРозыгрыш: кнопка «Новый конкурс» над полем ввода.\n\n/random 1 100 — случайное число\n/coin — орёл или решка\n/dice — кубик\n/pick пицца, суши, бургер — выбрать одно\n\nКоманды работают здесь и в группах.';
  function answer(text) {
    const [cmd, ...rest] = text.trim().split(/\s+/), c = cmd.toLowerCase().split('@')[0], arg = rest.join(' ');
    if (c === '/random') {
      let [a, b] = arg.split(/[^\d-]+/).filter(Boolean).map(Number);
      if (a === undefined) { a = 1; b = 100; } else if (b === undefined) { b = a; a = 1; }
      if (![a, b].every(Number.isSafeInteger) || Math.abs(a) > 1e12 || Math.abs(b) > 1e12) return 'Пример: /random 1 100';
      if (a > b) [a, b] = [b, a];
      return '🎲 ' + crypto.randomInt(a, b + 1) + '  (от ' + a + ' до ' + b + ')';
    }
    if (c === '/coin') return crypto.randomInt(2) ? '🪙 Орёл' : '🪙 Решка';
    if (c === '/dice') return '🎲 Выпало ' + (crypto.randomInt(6) + 1);
    if (c === '/pick') {
      const l = arg.split(',').map(x => x.trim()).filter(Boolean);
      return l.length < 2 ? 'Напишите варианты через запятую: /pick чай, кофе' : '👉 ' + l[crypto.randomInt(l.length)];
    }
    return null;
  }
  global.kgRandom = (chatId, uid, text) => {
    try {
      if (uid === BOT || !text || text.charCodeAt(0) < 8) return;
      const chat = db.prepare('SELECT kind FROM chats WHERE id = ?').get(chatId);
      const withBot = chat && chat.kind === 'private' && db.prepare('SELECT 1 FROM members WHERE chat_id = ? AND user_id = ?').get(chatId, BOT);
      if (!withBot && !(chat && chat.kind === 'group' && text[0] === '/')) return;
      const out = answer(text) || (withBot ? HELP : null);
      if (out) send(chatId, BOT, out);
    } catch (e) { console.error('random', e.message); }
  };

  const get = id => db.prepare('SELECT * FROM giveaways WHERE id = ?').get(Number(id));
  const chatName = id => db.prepare('SELECT title, link FROM chats WHERE id = ?').get(id);
  function view(g) {
    return {
      id: g.id, title: g.title, winners: g.winners, stars: g.stars, ends: g.ends, status: g.status, chatId: g.chat_id,
      count: db.prepare('SELECT COUNT(*) n FROM gw_entries WHERE gw_id = ?').get(g.id).n,
      conds: JSON.parse(g.conds).map(id => { const c = chatName(id); return c ? { title: c.title, link: c.link } : null; }).filter(Boolean),
      result: JSON.parse(g.result).map(id => db.prepare('SELECT name, username FROM users WHERE id = ?').get(id)).filter(Boolean),
    };
  }
  global.kgGiveaway = text => {
    try { const g = get(JSON.parse(text.slice(1)).id); return g ? view(g) : null; } catch (e) { return null; }
  };
  const refresh = g => { if (g.msg_id) { const m = wallet.msgView(g.msg_id); if (m) wallet.toChat(g.chat_id, 'update', m); } };
  const member = (chatId, uid) => !!db.prepare('SELECT 1 FROM members WHERE chat_id = ? AND user_id = ?').get(chatId, uid);
  const eligible = (g, uid) => uid !== g.owner_id && uid !== BOT &&
    !!db.prepare('SELECT 1 FROM users WHERE id = ? AND banned = 0 AND deleted = 0').get(uid) &&
    [g.chat_id, ...JSON.parse(g.conds)].every(c => !chatName(c) || member(c, uid));

  function pick(pool, n) {
    const a = [...pool];
    for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a.slice(0, n);
  }
  const refund = (g, sum) => { if (sum > 0 && db.prepare('SELECT 1 FROM users WHERE id = ?').get(g.owner_id)) wallet.move(g.owner_id, 'stars', sum, 'transfer', 'Возврат за розыгрыш'); };

  // итоги: победители, выплата и остаток проводятся одной транзакцией
  function finish(id) {
    const done = db.transaction(() => {
      const g = get(id);
      if (!g || g.status !== 'active') return null;
      if (!chatName(g.chat_id)) {
        db.prepare("UPDATE giveaways SET status = 'cancelled' WHERE id = ?").run(id);
        refund(g, g.stars * g.winners);
        return null;
      }
      const pool = db.prepare('SELECT user_id FROM gw_entries WHERE gw_id = ?').all(id).map(r => r.user_id).filter(u => eligible(g, u));
      const won = pick(pool, g.winners);
      db.prepare("UPDATE giveaways SET status = 'done', result = ? WHERE id = ?").run(JSON.stringify(won), id);
      if (g.stars) {
        won.forEach(u => wallet.move(u, 'stars', g.stars, 'transfer', 'Выигрыш: ' + g.title.slice(0, 40)));
        refund(g, g.stars * (g.winners - won.length));
      }
      return { g: get(id), won };
    })();
    if (done) announce(done.g, done.won, 'Итоги розыгрыша');
  }
  function announce(g, won, head) {
    refresh(g);
    const names = won.map((u, i) => (i + 1) + '. @' + db.prepare('SELECT username FROM users WHERE id = ?').get(u).username);
    send(g.chat_id, g.owner_id, '🎉 ' + head + ' «' + g.title.slice(0, 60) + '»\n\n' + (won.length ? names.join('\n') + (g.stars ? '\n\nКаждому по ' + g.stars + ' ★' : '') : 'Участников не было.'));
    won.forEach(u => send(privateChat(u).id, BOT, '🏆 Вы выиграли в розыгрыше «' + g.title.slice(0, 60) + '»' + (g.stars ? '. Вам начислено ' + g.stars + ' ★' : '. Напишите организатору, чтобы получить приз.')));
  }
  setInterval(() => {
    try { db.prepare("SELECT id FROM giveaways WHERE status = 'active' AND ends <= ? LIMIT 20").all(Date.now()).forEach(g => finish(g.id)); }
    catch (e) { console.error('giveaway', e.message); }
  }, 3000).unref();

  app.post('/api/random/open', auth, route(req => {
    const c = privateChat(req.user.id);
    if (c.fresh) setImmediate(() => send(c.id, BOT, HELP));
    return { chatId: c.id, botId: BOT, fresh: c.fresh };
  }));
  app.post('/api/random/giveaways', auth, route(req => {
    const b = req.body || {}, chatId = Number(b.chatId), winners = Number(b.winners), stars = Number(b.stars || 0), ends = Number(b.ends);
    const title = String(b.title || '').replace(/[\u0000-\u0008]/g, '').trim().slice(0, 500);
    const room = db.prepare("SELECT owner_id FROM chats WHERE id = ? AND kind IN ('group','channel')").get(chatId);
    if (!room || room.owner_id !== req.user.id) throw new Fail('Конкурс можно провести только в своём канале или группе');
    if (!title) throw new Fail('Напишите, что разыгрываете');
    if (!Number.isInteger(winners) || winners < 1 || winners > 100) throw new Fail('Победителей: от 1 до 100');
    if (!Number.isInteger(stars) || stars < 0 || stars > 1000000) throw new Fail('Звёзд на победителя: от 0 до 1 000 000');
    if (!(ends > Date.now() + 30000 && ends < Date.now() + 90 * 86400000)) throw new Fail('Окончание: от 1 минуты до 90 дней');
    if (db.prepare("SELECT COUNT(*) n FROM giveaways WHERE owner_id = ? AND status = 'active'").get(req.user.id).n >= 10) throw new Fail('Не больше 10 активных конкурсов');
    const conds = [...new Set(String(b.subscribe || '').split(/[\s,]+/).filter(Boolean).slice(0, 5).map(x => {
      const link = x.replace(/^.*\//, '').replace(/^@/, '');
      const c = db.prepare("SELECT id FROM chats WHERE lower(link) = lower(?) AND link <> '' AND pub = 1").get(link);
      if (!c) throw new Fail('Не найден канал @' + link);
      return c.id;
    }))].filter(id => id !== chatId);
    if (stars) wallet.move(req.user.id, 'stars', -stars * winners, 'transfer', 'Призы розыгрыша');
    const id = db.prepare('INSERT INTO giveaways(owner_id, chat_id, title, winners, stars, ends, conds, created) VALUES(?,?,?,?,?,?,?,?)')
      .run(req.user.id, chatId, title, winners, stars, ends, JSON.stringify(conds), Date.now()).lastInsertRowid;
    const msg = wallet.insertMsg(chatId, req.user.id, '\u0007' + JSON.stringify({ id: Number(id) }));
    db.prepare('UPDATE giveaways SET msg_id = ? WHERE id = ?').run(msg, id);
    setImmediate(() => wallet.toChat(chatId, 'message', wallet.msgView(msg)));
    return { id: Number(id) };
  }));
  app.get('/api/random/joined', auth, (req, res) => res.json(db.prepare('SELECT gw_id FROM gw_entries WHERE user_id = ?').all(req.user.id).map(r => r.gw_id)));
  app.get('/api/random/mine', auth, (req, res) => res.json(db.prepare('SELECT * FROM giveaways WHERE owner_id = ? ORDER BY id DESC LIMIT 30').all(req.user.id).map(view)));
  app.post('/api/random/giveaways/:id/join', auth, route(req => {
    const g = get(req.params.id), uid = req.user.id;
    if (!g || g.status !== 'active' || g.ends <= Date.now()) throw new Fail('Розыгрыш уже завершён');
    if (g.owner_id === uid) throw new Fail('Организатор не участвует');
    const need = [g.chat_id, ...JSON.parse(g.conds)].filter(c => chatName(c) && !member(c, uid)).map(c => chatName(c));
    if (need.length) throw new Fail('Сначала подпишитесь: ' + need.map(c => c.link ? '@' + c.link : c.title).join(', '));
    if (db.prepare('INSERT OR IGNORE INTO gw_entries(gw_id, user_id) VALUES(?,?)').run(g.id, uid).changes) setImmediate(() => refresh(g));
  }));
  const mine = req => { const g = get(req.params.id); if (!g || g.owner_id !== req.user.id) throw new Fail('Только для организатора'); return g; };
  app.post('/api/random/giveaways/:id/draw', auth, (req, res, next) => {
    try {
      const g = get(req.params.id);
      if (!g || g.owner_id !== req.user.id || g.status !== 'active') return res.status(400).json({ error: 'Нельзя подвести итоги' });
      finish(g.id);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });
  app.post('/api/random/giveaways/:id/cancel', auth, route(req => {
    const g = mine(req);
    if (g.status !== 'active') throw new Fail('Уже завершён');
    db.prepare("UPDATE giveaways SET status = 'cancelled' WHERE id = ?").run(g.id);
    refund(g, g.stars * g.winners);
    setImmediate(() => refresh(g));
  }));
  // перевыбор только для призов без звёзд: выплаченные звёзды назад не забираются
  app.post('/api/random/giveaways/:id/reroll', auth, route(req => {
    const g = mine(req);
    if (g.status !== 'done' || g.stars) throw new Fail('Перевыбор доступен только для розыгрышей без звёзд');
    const old = JSON.parse(g.result);
    const pool = db.prepare('SELECT user_id FROM gw_entries WHERE gw_id = ?').all(g.id).map(r => r.user_id).filter(u => !old.includes(u) && eligible(g, u));
    if (!pool.length) throw new Fail('Других участников нет');
    const won = pick(pool, g.winners);
    db.prepare('UPDATE giveaways SET result = ? WHERE id = ?').run(JSON.stringify(won), g.id);
    setImmediate(() => announce(get(g.id), won, 'Новые победители'));
  }));
};
