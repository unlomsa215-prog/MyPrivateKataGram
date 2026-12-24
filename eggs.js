// Эвент «Яйца» и сдача NFT в казино. Все суммы считает только сервер.
const { randomInt } = require('crypto');
const EGGS = { common: ['Обычное', 100, 500], rare: ['Редкое', 200, 1000], legend: ['Легендарное', 10000, 15000] };
const END = Date.parse('2027-01-11T00:00:00Z'); // конец эвента
const PTS = { common: 10, rare: 30, legend: 100 };
const STEPS = [[50, 'common'], [150, 'rare'], [400, 'legend']]; // очки → бонусное яйцо
module.exports = ({ app, db, auth, BASES, nextSerial, soldOut, wallet }) => {
  db.exec('CREATE TABLE IF NOT EXISTS eggs(id INTEGER PRIMARY KEY, user_id INTEGER, kind TEXT, task TEXT, opened INTEGER DEFAULT 0, UNIQUE(user_id, task))');
  const count = (sql, ...a) => db.prepare(sql).get(...a).n;
  const tasks = uid => {
    const day = new Date().toISOString().slice(0, 10);
    return [
      { id: 'login', key: 'login:' + day, kind: 'common', title: 'Ежедневный подарок: зайдите в эвент', need: 1, have: 1 },
      { id: 'sell', key: 'sell', kind: 'rare', title: 'Выставьте NFT на маркет', need: 1, have: count('SELECT COUNT(*) n FROM gifts WHERE owner_id = ? AND listed = 1', uid) },
      { id: 'msg', key: 'msg:' + day, kind: 'common', title: 'Отправьте 5 сообщений сегодня', need: 5, have: count('SELECT COUNT(*) n FROM messages WHERE user_id = ? AND created >= ?', uid, Date.parse(day)) },
      { id: 'bot', key: 'bot', kind: 'rare', title: 'Создайте своего бота', need: 1, have: count('SELECT COUNT(*) n FROM bots WHERE owner_id = ?', uid) },
      { id: 'nft', key: 'nft', kind: 'legend', title: 'Соберите 10 NFT', need: 10, have: count('SELECT COUNT(*) n FROM gifts WHERE owner_id = ? AND nft = 1', uid) }
    ].map(t => ({ ...t, done: !!db.prepare('SELECT 1 FROM eggs WHERE user_id = ? AND task = ?').get(uid, t.key) }));
  };
  const addStars = (uid, n, why) => { db.prepare('UPDATE users SET coins = coins + ? WHERE id = ?').run(n, uid); wallet.log(uid, 'stars', n, 'topup', why); };
  const fail = (res, error) => res.status(400).json({ error });
  const PSQL = "SUM(CASE e.kind WHEN 'legend' THEN 100 WHEN 'rare' THEN 30 ELSE 10 END)";
  const points = uid => count(`SELECT COALESCE(${PSQL}, 0) n FROM eggs e WHERE user_id = ? AND opened = 1`, uid);
  const steps = uid => STEPS.map(([need, kind]) => ({ need, kind, done: !!db.prepare('SELECT 1 FROM eggs WHERE user_id = ? AND task = ?').get(uid, 'step' + need) }));
  app.get('/api/eggs', auth, (req, res) => res.json({ end: END, tasks: tasks(req.user.id), points: points(req.user.id), steps: steps(req.user.id),
    top: db.prepare(`SELECT u.name, ${PSQL} p FROM eggs e JOIN users u ON u.id = e.user_id WHERE e.opened = 1 GROUP BY e.user_id ORDER BY p DESC LIMIT 5`).all(),
    eggs: db.prepare('SELECT id, kind FROM eggs WHERE user_id = ? AND opened = 0').all(req.user.id) }));
  app.post('/api/eggs/step', auth, (req, res) => {
    const s = steps(req.user.id).find(x => x.need === req.body.need);
    if (Date.now() > END || !s || s.done || points(req.user.id) < s.need) return fail(res, 'Награда пока недоступна');
    db.prepare('INSERT INTO eggs(user_id, kind, task) VALUES(?, ?, ?)').run(req.user.id, s.kind, 'step' + s.need);
    res.json({ ok: true });
  });
  app.post('/api/eggs/claim', auth, (req, res) => {
    const t = tasks(req.user.id).find(x => x.id === req.body.task);
    if (Date.now() > END || !t || t.done || t.have < t.need) return fail(res, 'Задание ещё не выполнено или награда уже получена');
    db.prepare('INSERT INTO eggs(user_id, kind, task) VALUES(?, ?, ?)').run(req.user.id, t.kind, t.key);
    res.json({ ok: true });
  });
  app.post('/api/eggs/:id/open', auth, (req, res) => {
    const egg = db.prepare('SELECT * FROM eggs WHERE id = ? AND user_id = ? AND opened = 0').get(Number(req.params.id), req.user.id);
    if (!egg) return fail(res, 'Яйцо уже открыто');
    const [, min, max] = EGGS[egg.kind];
    // NFT выпадает в половине случаев, если в диапазоне цен есть свободные коллекции
    const pool = Object.keys(BASES).filter(k => (BASES[k].up || k === 'pepe') && BASES[k].price >= min && BASES[k].price <= max && !soldOut(k));
    const base = pool.length && randomInt(2) ? pool[randomInt(pool.length)] : null;
    const serial = base ? nextSerial(base) : null;
    db.prepare('UPDATE eggs SET opened = 1 WHERE id = ?').run(egg.id);
    if (serial != null) {
      const gift = db.prepare('INSERT INTO gifts(owner_id, base, nft, serial, created) VALUES(?, ?, 1, ?, ?)').run(req.user.id, base, serial, Date.now()).lastInsertRowid;
      return res.json({ gift: Number(gift), text: 'NFT ' + BASES[base].name + ' #' + serial });
    }
    const stars = randomInt(min, max + 1);
    addStars(req.user.id, stars, 'Яйцо');
    res.json({ stars, text: stars + ' ★' });
  });
  // Казино платит 80% рыночной цены: самый дешёвый чужой лот, но не дороже «покупка + улучшение», чтобы цену нельзя было накрутить
  const quote = (uid, id) => {
    const g = db.prepare('SELECT * FROM gifts WHERE id = ? AND owner_id = ? AND nft = 1').get(Number(id), uid);
    if (!g || !BASES[g.base]) return null;
    const full = (BASES[g.base].price || 0) + (BASES[g.base].upgrade || 0);
    const floor = db.prepare("SELECT MIN(price) n FROM gifts WHERE base = ? AND listed = 1 AND currency = 'stars' AND owner_id <> ?").get(g.base, uid).n;
    return { g, pay: Math.floor(Math.min(floor || full, full) * 0.8) };
  };
  app.get('/api/casino/quote/:id', auth, (req, res) => { const q = quote(req.user.id, req.params.id); q ? res.json({ pay: q.pay }) : fail(res, 'Это не ваш NFT'); });
  app.post('/api/casino/sell/:id', auth, (req, res) => {
    const q = quote(req.user.id, req.params.id);
    if (!q) return fail(res, 'Это не ваш NFT');
    if (req.body.pay !== q.pay) return fail(res, 'Цена изменилась, откройте подарок заново');
    db.prepare('DELETE FROM gifts WHERE id = ?').run(q.g.id);
    addStars(req.user.id, q.pay, 'NFT сдан в казино');
    res.json({ pay: q.pay });
  });
};
