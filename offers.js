'use strict';
// Предложения о покупке NFT. Деньги покупателя замораживаются до ответа владельца.
const DAYS = [1, 3, 7];

module.exports = function offers({ app, db, auth, wallet, giftView, tooFast }) {
  const { route, move, Fail, moneyMsg, TON } = wallet;
  db.exec(`CREATE TABLE IF NOT EXISTS offers(id INTEGER PRIMARY KEY AUTOINCREMENT, gift_id INTEGER NOT NULL,
    gift_created INTEGER NOT NULL, owner_id INTEGER NOT NULL, from_id INTEGER NOT NULL, currency TEXT NOT NULL,
    price INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS offers_gift ON offers(gift_id, status);`);

  const giftOf = o => db.prepare('SELECT * FROM gifts WHERE id = ? AND owner_id = ? AND created = ? AND nft = 1')
    .get(o.gift_id, o.owner_id, o.gift_created);
  // закрыть предложение и вернуть деньги (вызывать внутри транзакции)
  function refund(o, status) {
    const r = db.prepare("UPDATE offers SET status = ? WHERE id = ? AND status = 'pending'").run(status, o.id);
    if (r.changes) move(o.from_id, o.currency, o.price, 'receive', 'Возврат по предложению');
  }
  // истёкшие и те, где подарок уже ушёл к другому
  function sweep() {
    const bad = db.prepare("SELECT * FROM offers WHERE status = 'pending'").all()
      .filter(o => o.expires < Date.now() || !giftOf(o));
    if (bad.length) db.transaction(() => bad.forEach(o => refund(o, 'expired')))();
  }
  const safeSweep = () => { try { sweep(); } catch (e) { console.error('offers:', e.message); } };
  setInterval(safeSweep, 60000).unref();
  // после передачи, продажи или возврата подарка сразу возвращаем деньги
  app.use(['/api/gifts', '/api/market', '/api/casino'], (req, res, next) => {
    if (req.method === 'POST') res.on('finish', safeSweep);
    next();
  });
  const fresh = (req, res, next) => { safeSweep(); next(); };

  app.get('/api/gifts/:id/offers', auth, fresh, route(req => {
    const g = db.prepare('SELECT * FROM gifts WHERE id = ?').get(Number(req.params.id));
    if (!g) throw new Fail('Подарок не найден');
    const mine = g.owner_id === req.user.id;
    const list = db.prepare(`SELECT o.id, o.price, o.currency, o.expires, o.from_id, u.name FROM offers o
      JOIN users u ON u.id = o.from_id WHERE o.gift_id = ? AND o.status = 'pending' ORDER BY o.id DESC`).all(g.id)
      .filter(o => mine || o.from_id === req.user.id);
    return { mine, nft: !!g.nft, list };
  }));

  app.post('/api/gifts/:id/offers', auth, fresh, route(req => {
    const g = db.prepare('SELECT * FROM gifts WHERE id = ?').get(Number(req.params.id));
    if (!g || !g.nft) throw new Fail('Предложить цену можно только за NFT');
    if (g.owner_id === req.user.id) throw new Fail('Это ваш подарок');
    const currency = req.body.currency === 'ton' ? 'ton' : 'stars';
    const x = Number(req.body.price) * (currency === 'ton' ? TON : 1), price = Math.round(x);
    if (!(price >= 1 && price <= 1e9) || Math.abs(x - price) > 1e-6) throw new Fail('Укажите правильную цену');
    const days = Number(req.body.days);
    if (!DAYS.includes(days)) throw new Fail('Выберите срок');
    if (db.prepare("SELECT 1 FROM offers WHERE gift_id = ? AND from_id = ? AND status = 'pending'").get(g.id, req.user.id)) {
      throw new Fail('Вы уже сделали предложение. Сначала отмените его');
    }
    if (tooFast(req.user.id)) throw new Fail('Слишком часто. Подождите несколько секунд');
    const v = giftView(g);
    const info = { id: g.id, n: v.name, base: v.base, nft: v.nft, serial: v.serial, img: v.img };
    move(req.user.id, currency, -price, 'purchase', 'Предложение: ' + v.name);
    const oid = Number(db.prepare('INSERT INTO offers(gift_id, gift_created, owner_id, from_id, currency, price, created, expires) VALUES(?,?,?,?,?,?,?,?)')
      .run(g.id, g.created, g.owner_id, req.user.id, currency, price, Date.now(), Date.now() + days * 86400000).lastInsertRowid);
    moneyMsg(req.user.id, g.owner_id, { ...info, k: 'offer', oid, a: price, cur: currency });
  }));

  // все мои активные офферы: входящие и отправленные
  app.get('/api/offers', auth, fresh, route(req => db.prepare(`SELECT o.id, o.gift_id, o.price, o.currency, o.expires,
      o.owner_id, f.name AS from_name, t.name AS to_name FROM offers o
      JOIN users f ON f.id = o.from_id JOIN users t ON t.id = o.owner_id
      WHERE o.status = 'pending' AND (o.from_id = ? OR o.owner_id = ?) ORDER BY o.id DESC`)
    .all(req.user.id, req.user.id).map(o => {
      const g = db.prepare('SELECT * FROM gifts WHERE id = ?').get(o.gift_id);
      return { id: o.id, price: o.price, currency: o.currency, expires: o.expires, incoming: o.owner_id === req.user.id,
        user: o.owner_id === req.user.id ? o.from_name : o.to_name, gift: giftView(g) };
    })));

  app.get('/api/offers/:id', auth, fresh, route(req => {
    const o = db.prepare('SELECT * FROM offers WHERE id = ?').get(Number(req.params.id));
    if (!o || (o.from_id !== req.user.id && o.owner_id !== req.user.id)) throw new Fail('Предложение не найдено');
    return { status: o.status, expires: o.expires };
  }));
  // ответ приходит в тот же чат
  const reply = (from, to, o, status) => {
    const g = db.prepare('SELECT * FROM gifts WHERE id = ?').get(o.gift_id);
    moneyMsg(from, to, { k: 'offer_res', oid: o.id, id: o.gift_id, n: g ? giftView(g).name : 'NFT', a: o.price, cur: o.currency, status });
  };

  function pending(req) {
    const o = db.prepare("SELECT * FROM offers WHERE id = ? AND status = 'pending'").get(Number(req.params.id));
    if (!o) throw new Fail('Предложение уже закрыто');
    return o;
  }
  app.post('/api/offers/:id/cancel', auth, fresh, route(req => {
    const o = pending(req);
    if (o.from_id !== req.user.id) throw new Fail('Нет доступа');
    refund(o, 'cancelled');
    reply(o.from_id, o.owner_id, o, 'cancelled');
  }));
  app.post('/api/offers/:id/decline', auth, fresh, route(req => {
    const o = pending(req);
    if (o.owner_id !== req.user.id) throw new Fail('Нет доступа');
    refund(o, 'declined');
    reply(o.owner_id, o.from_id, o, 'declined');
  }));
  app.post('/api/offers/:id/accept', auth, fresh, (req, res, next) => { res.on('finish', safeSweep); next(); }, route(req => {
    const o = pending(req), g = giftOf(o);
    if (o.owner_id !== req.user.id || !g) throw new Fail('Нет доступа');
    const name = giftView(g).name;
    const buyer = db.prepare('SELECT name FROM users WHERE id = ? AND deleted = 0 AND banned = 0').get(o.from_id);
    if (!buyer) throw new Fail('Покупатель недоступен. Отклоните предложение');
    db.prepare("UPDATE offers SET status = 'accepted' WHERE id = ?").run(o.id);
    move(req.user.id, o.currency, o.price, 'sale', name, buyer.name);
    db.prepare('INSERT INTO gift_sales(gift_id, seller_id, buyer_id, price, currency, created) VALUES(?,?,?,?,?,?)')
      .run(g.id, req.user.id, o.from_id, o.price, o.currency, Date.now());
    db.prepare("UPDATE gifts SET owner_id = ?, listed = 0, price = NULL, currency = 'stars', worn = 0, pinned = 0 WHERE id = ?")
      .run(o.from_id, g.id);
    reply(o.owner_id, o.from_id, o, 'accepted');
  }));
};
