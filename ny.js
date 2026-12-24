// Новый 2027 год: в 00:00 по МСК все, кто в сети, получают 30 000 звёзд (один раз на аккаунт).
const AT = Date.parse('2027-01-01T00:00:00+03:00'), SUM = 30000, WINDOW = 60000; // минута на переподключение
module.exports = ({ db, io, wallet }) => {
  db.exec('CREATE TABLE IF NOT EXISTS ny_2027(user_id INTEGER PRIMARY KEY)');
  const tick = () => {
    const now = Date.now();
    if (now >= AT + WINDOW) return clearInterval(timer);
    if (now < AT) return;
    for (const s of io.sockets.sockets.values()) {
      const uid = s.user && s.user.id;
      if (!uid) continue;
      db.transaction(() => {
        if (!db.prepare('INSERT OR IGNORE INTO ny_2027(user_id) VALUES(?)').run(uid).changes) return;
        db.prepare('UPDATE users SET coins = coins + ? WHERE id = ?').run(SUM, uid);
        wallet.log(uid, 'stars', SUM, 'topup', 'С Новым 2027 годом!');
        io.to('user:' + uid).emit('newyear', { stars: SUM });
      })();
    }
  };
  const timer = setInterval(tick, 500);
  timer.unref();
  return tick;
};
