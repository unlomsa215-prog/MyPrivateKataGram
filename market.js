'use strict';
// Общий чат KataGramChat (все пользователи) и маркет MRKT: NFT за виртуальные TON.
module.exports = function market({ app, db, auth, wallet, taken, ownerPhone, BASES, priceOf, upState, nextSerial, soldOut, giftView }) {
  const { route, Fail } = wallet;

  // ---------- общий чат ----------
  const owner = () => db.prepare('SELECT id FROM users WHERE phone = ?').get(ownerPhone)?.id || null;
  let chatId = Number(db.prepare("SELECT v FROM kv WHERE k = 'public_chat'").get()?.v || 0);
  if (!chatId || !db.prepare('SELECT 1 FROM chats WHERE id = ?').get(chatId)) {
    const link = taken('KataGramChat') || db.prepare("SELECT 1 FROM chats WHERE lower(link) = 'katagramchat'").get() ? '' : 'KataGramChat';
    chatId = Number(db.prepare("INSERT INTO chats(title, kind, owner_id) VALUES('KataGramChat', 'group', ?)").run(owner()).lastInsertRowid);
    db.prepare('UPDATE chats SET pub = 1, link = ?, about = ? WHERE id = ?').run(link, 'Общий чат всех пользователей KataGram', chatId);
    db.prepare("INSERT OR REPLACE INTO kv(k, v) VALUES('public_chat', ?)").run(String(chatId));
  }
  global.kgPublicChat = chatId;

  // ---------- бот маркета ----------
  let bot = db.prepare("SELECT id FROM users WHERE phone = 'bot:mrkt'").get();
  if (!bot) {
    let name = 'mrkt', n = 0;
    while (taken(name)) name = 'mrkt' + (++n) + 'bot';
    db.prepare("INSERT INTO users(phone, name, username, pass_hash, verified, created) VALUES('bot:mrkt', 'MRKT', ?, '00:00', 1, ?)").run(name, Date.now());
    bot = db.prepare("SELECT id FROM users WHERE phone = 'bot:mrkt'").get();
  }
  const BOT = bot.id;
  const say = (cid, text) => { const id = wallet.insertMsg(cid, BOT, text); wallet.toChat(cid, 'message', wallet.msgView(id)); };
  const botChat = uid => db.prepare(`SELECT c.id FROM chats c JOIN members a ON a.chat_id = c.id AND a.user_id = ? JOIN members b ON b.chat_id = c.id AND b.user_id = ? WHERE c.kind = 'private' LIMIT 1`).get(uid, BOT)?.id;

  // вступление в общий чат (пуши по умолчанию выключены, упоминания приходят) и чат с ботом
  function join(uid) {
    const u = db.prepare("SELECT phone FROM users WHERE id = ? AND deleted = 0").get(uid);
    if (!u || u.phone.startsWith('bot:')) return;
    if (db.prepare('INSERT OR IGNORE INTO members(chat_id, user_id) VALUES(?,?)').run(chatId, uid).changes)
      db.prepare('INSERT OR IGNORE INTO mutes(user_id, chat_id) VALUES(?,?)').run(uid, chatId);
    if (!botChat(uid)) {
      const id = db.prepare("INSERT INTO chats(title, kind) VALUES('', 'private')").run().lastInsertRowid;
      db.prepare('INSERT INTO members(chat_id, user_id) VALUES(?,?),(?,?)').run(id, uid, id, BOT);
      db.prepare('INSERT INTO messages(chat_id, user_id, text, created) VALUES(?,?,?,?)').run(id, BOT, 'MRKT — маркет NFT за TON.\nНажмите «Открыть маркет» над полем ввода.', Date.now());
    }
  }
  global.kgJoin = join;
  db.transaction(() => db.prepare('SELECT id FROM users WHERE deleted = 0').all().forEach(u => join(u.id)))();

  const prev = global.kgRandom;
  global.kgRandom = (cid, uid, text) => {
    if (prev) prev(cid, uid, text);
    if (uid !== BOT && text.charCodeAt(0) >= 8 && botChat(uid) === cid) say(cid, 'Маркет открывается кнопкой «Открыть маркет» над полем ввода.');
  };

  // ---------- маркет ----------
  const toTon = stars => Math.ceil(stars * wallet.TON / wallet.RATE);   // в тысячных долях TON
  // новые NFT из магазина: только коллекции с ограниченным выпуском
  const fresh = base => {
    const b = BASES[base];
    if (!b || !b.supply || !(b.collect || upState(base).open) || soldOut(base)) return null;
    return toTon(priceOf(base) + (b.collect ? 0 : upState(base).price));
  };
  const issued = base => db.prepare('SELECT COUNT(*) n FROM gifts WHERE base = ?').get(base).n;

  app.get('/api/mrkt/init', auth, (req, res) => {
    join(req.user.id);
    res.json({ chatId, botId: BOT, moderator: owner() === req.user.id });
  });
  app.get('/api/mrkt', auth, (req, res) => {
    const me = req.user.id;
    const view = r => Object.assign(giftView(r), { seller: r.seller, mine: r.owner_id === me });
    res.json({
      ton: db.prepare('SELECT ton FROM users WHERE id = ?').get(me).ton,
      lots: db.prepare("SELECT g.*, u.name seller FROM gifts g JOIN users u ON u.id = g.owner_id WHERE g.listed = 1 AND g.currency = 'ton' ORDER BY g.price, g.id LIMIT 500").all().map(view),
      mine: db.prepare('SELECT g.*, u.name seller FROM gifts g JOIN users u ON u.id = g.owner_id WHERE g.owner_id = ? AND g.nft = 1 ORDER BY g.id DESC').all(me).map(view),
      shop: Object.keys(BASES).map(base => {
        const price = fresh(base);
        if (price == null) return null;
        const b = BASES[base];
        return { base, name: b.name, price, left: b.supply - issued(base), supply: b.supply };
      }).filter(Boolean),
      sales: db.prepare(`SELECT s.price, s.created, g.* , s.price AS sold FROM gift_sales s JOIN gifts g ON g.id = s.gift_id WHERE s.currency = 'ton' ORDER BY s.id DESC LIMIT 40`).all()
        .map(r => ({ ...giftView(r), price: r.sold, currency: 'ton', created: r.created })),
    });
  });
  app.post('/api/mrkt/mint', auth, route(req => {
    const base = String(req.body.base || ''), price = Object.prototype.hasOwnProperty.call(BASES, base) ? fresh(base) : null;
    if (price == null) throw new Fail('Коллекция распродана или закрыта');
    if (req.body.price !== price) throw new Fail('Цена изменилась, обновите маркет');
    const serial = nextSerial(base);
    if (serial == null) throw new Fail('Все номера разобраны');
    wallet.move(req.user.id, 'ton', -price, 'purchase', BASES[base].nftName + serial);
    db.prepare('INSERT INTO gifts(owner_id, base, nft, serial, created) VALUES(?,?,1,?,?)').run(req.user.id, base, serial, Date.now());
    return { name: BASES[base].nftName + serial };
  }));
  return { chatId };
};
