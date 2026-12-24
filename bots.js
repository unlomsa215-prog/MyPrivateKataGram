// Боты на Python. Код выполняется на сервере: одобряйте только проверенный.
const { execFile } = require('child_process'), os = require('os'), crypto = require('crypto');
const RUN = `import sys,json
d=json.load(sys.stdin); g={'__name__':'bot'}; out=sys.stdout; sys.stdout=sys.stderr
exec(d['code'],g); r=g['on_message'](d['text'],d['user']); out.write(str(r or '')[:2000])`;
module.exports = (app, db, auth, taken) => {
  db.exec('CREATE TABLE IF NOT EXISTS bots(user_id INTEGER PRIMARY KEY, owner_id INTEGER, code TEXT, ok INTEGER DEFAULT 0)');
  try { db.exec('ALTER TABLE bots ADD COLUMN off INTEGER DEFAULT 0'); } catch (e) { /* уже есть */ }
  // 350 звёзд за первого бота, один раз на аккаунт (удаление и повторное создание не считается)
  db.exec('CREATE TABLE IF NOT EXISTS bot_bonus(user_id INTEGER PRIMARY KEY)');
  const bonus = uid => {
    if (!db.prepare('INSERT OR IGNORE INTO bot_bonus(user_id) VALUES(?)').run(uid).changes) return 0;
    db.prepare('UPDATE users SET coins = coins + 350 WHERE id = ?').run(uid); return 350;
  };
  db.prepare('SELECT DISTINCT owner_id o FROM bots').all().forEach(r => bonus(r.o)); // тем, кто создал бота раньше
  const list = u => db.prepare('SELECT b.user_id id, b.ok, b.off, b.code, u.name, u.username FROM bots b JOIN users u ON u.id=b.user_id WHERE ? OR b.owner_id=?').all(u.is_admin ? 1 : 0, u.id);
  app.get('/api/bots', auth, (req, res) => res.json({ admin: !!req.user.is_admin, bots: list(req.user) }));
  app.post('/api/bots', auth, (req, res) => {
    const name = String(req.body.name || '').trim().slice(0, 40), un = String(req.body.username || '').replace('@', '').toLowerCase(), cmd = String(req.body.commands || '').slice(0, 4000), py = String(req.body.code || ''), code = cmd ? '#cmd\n' + cmd : py;
    const err = !name ? 'Введите имя' : !/^[a-z][a-z0-9_]{1,28}bot$/.test(un) ? 'Юзернейм: латиница, в конце bot' : taken(un) ? 'Юзернейм занят'
      : !cmd && (!py.includes('def on_message') || py.startsWith('#cmd') || py.length > 30000) ? 'Нужен .py до 30 КБ с функцией on_message' : list({ id: req.user.id }).length >= 3 ? 'Не больше 3 ботов' : '';
    if (err) return res.status(400).json({ error: err });
    const id = db.prepare('INSERT INTO users(phone,name,username,pass_hash,created) VALUES(?,?,?,?,?)').run('bot:' + crypto.randomUUID(), name, un, '00:00', Date.now()).lastInsertRowid;
    const ok = cmd || req.user.is_admin ? 1 : 0; // команды и боты владельца включаются сразу
    db.prepare('INSERT INTO bots(user_id,owner_id,code,ok) VALUES(?,?,?,?)').run(id, req.user.id, code, ok);
    res.json({ id: Number(id), ok, bonus: bonus(req.user.id) });
  });
  app.post('/api/bots/:id/approve', auth, (req, res) => {
    if (!req.user.is_admin) return res.status(403).json({ error: 'Только владелец' });
    db.prepare('UPDATE bots SET ok=1 WHERE user_id=?').run(Number(req.params.id)); res.json({ ok: true });
  });
  app.post('/api/bots/:id/delete', auth, (req, res) => {
    db.prepare('DELETE FROM bots WHERE user_id=? AND (? OR owner_id=?)').run(Number(req.params.id), req.user.is_admin ? 1 : 0, req.user.id); res.json({ ok: true });
  });
  app.post('/api/bots/:id/set', auth, (req, res) => {
    const id = Number(req.params.id), b = db.prepare('SELECT * FROM bots WHERE user_id=?').get(id), { off, name, commands, code } = req.body;
    if (!b || (!req.user.is_admin && b.owner_id !== req.user.id)) return res.status(403).json({ error: 'Это не ваш бот' });
    if (off !== undefined) db.prepare('UPDATE bots SET off=? WHERE user_id=?').run(off ? 1 : 0, id);
    if (String(name || '').trim()) db.prepare('UPDATE users SET name=? WHERE id=?').run(String(name).trim().slice(0, 40), id);
    if (commands) db.prepare('UPDATE bots SET code=?, ok=1 WHERE user_id=?').run('#cmd\n' + String(commands).slice(0, 4000), id);
    if (code) {
      const py = String(code);
      if (!py.includes('def on_message') || py.startsWith('#cmd') || py.length > 30000) return res.status(400).json({ error: 'Нужен .py до 30 КБ с функцией on_message' });
      db.prepare('UPDATE bots SET code=?, ok=? WHERE user_id=?').run(py, req.user.is_admin ? 1 : 0, id); // новый код проверяется заново
    }
    res.json({ ok: true });
  });
  const busy = new Set();
  return (chatId, uid, text, reply) => {
    if (/^[\u0000-\u0008]/.test(text)) return;
    const b = db.prepare("SELECT b.* FROM bots b JOIN members m ON m.user_id=b.user_id JOIN chats c ON c.id=m.chat_id WHERE c.id=? AND c.kind='private' AND b.ok=1 AND b.off=0 AND b.user_id<>?").get(chatId, uid);
    if (b && b.code.startsWith('#cmd\n')) {
      const c = text.trim().split(/\s+/)[0].toLowerCase();
      const hit = b.code.slice(5).split('\n').map(l => l.match(/^\s*(\/\w+)\s*-\s*(.+)$/)).find(m => m && m[1].toLowerCase() === c);
      return reply(b.user_id, hit ? hit[2] : 'Неизвестная команда. Напишите /help');
    }
    if (!b || busy.has(b.user_id) || busy.size >= 4) return;
    busy.add(b.user_id);
    const p = execFile('python3', ['-I', '-c', RUN], { timeout: 3000, maxBuffer: 65536, cwd: os.tmpdir(), env: { PATH: process.env.PATH, PYTHONIOENCODING: 'utf-8' } },
      (e, out) => { busy.delete(b.user_id); reply(b.user_id, e ? 'Ошибка в коде бота' : out || '…'); });
    p.stdin.on('error', () => {}); p.stdin.end(JSON.stringify({ code: b.code, text, user: uid }));
  };
};
