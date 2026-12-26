// ИИ-помощник и мини-приложения. Ключ только в переменной окружения AI_KEY.
module.exports = ({ app, db, auth }) => {
  const URL_ = process.env.AI_URL || 'https://gen.pollinations.ai/v1/chat/completions';
  const MODEL = process.env.AI_MODEL || 'openai';
  db.exec('CREATE TABLE IF NOT EXISTS miniapps(bot_id INTEGER PRIMARY KEY, user_id INTEGER, name TEXT, username TEXT, html TEXT)');
  const SYS = `Ты помощник мессенджера KataGram. Отвечай на языке пользователя, коротко и по делу.
Ты умеешь отвечать на вопросы, создавать и обновлять ботов и делать мини-приложения для них.
Отвечай ТОЛЬКО JSON: {"reply":"текст","actions":[]}.
Действия (пользователь подтверждает каждое кнопкой):
{"type":"create_bot","name":"","username":"латиница_bot","commands":"/start - Привет\\n/help - ..."}
{"type":"update_bot","id":1,"name":"необязательно","commands":"полный новый список"}
{"type":"miniapp","username":"юзернейм бота","html":"один законченный HTML с CSS и JS под телефон, без внешних запросов и localStorage"}
Боты отвечают только на команды по строкам "/команда - ответ". Не обещай того, чего нет.`;
  const used = new Map();

  app.post('/api/ai/chat', auth, async (req, res) => {
    if (!process.env.AI_KEY) return res.status(503).json({ error: 'ИИ не настроен: добавьте AI_KEY на сервере' });
    const now = Date.now(), list = (used.get(req.user.id) || []).filter(t => now - t < 3600000);
    if (list.length >= 30) return res.status(429).json({ error: 'Лимит 30 запросов в час' });
    used.set(req.user.id, [...list, now]);
    const msgs = (Array.isArray(req.body.messages) ? req.body.messages : []).slice(-10)
      .map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content).slice(0, 20000) }));
    const bots = String(req.body.bots || '').slice(0, 6000);
    try {
      const r = await fetch(URL_, {
        method: 'POST', signal: AbortSignal.timeout(90000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.AI_KEY },
        body: JSON.stringify({ model: MODEL, messages: [{ role: 'system', content: SYS + '\nБоты пользователя: ' + bots }, ...msgs] })
      });
      if (!r.ok) throw new Error('ИИ-сервис ответил ' + r.status);
      const text = (await r.json()).choices[0].message.content;
      let out;
      try { out = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { out = { reply: text }; }
      res.json({ reply: String(out.reply || ''), actions: Array.isArray(out.actions) ? out.actions.slice(0, 3) : [] });
    } catch (e) { res.status(502).json({ error: e.message }); }
  });

  // Владельца проверяем через уже существующий список ботов пользователя
  app.post('/api/miniapps', auth, async (req, res) => {
    try {
      const port = req.socket.localPort;
      const r = await fetch(`http://127.0.0.1:${port}/api/bots`, { headers: { Authorization: req.headers.authorization } });
      const data = await r.json(), want = String(req.body.username || '').replace('@', '').toLowerCase();
      const bot = data.bots.find(b => b.username === want);
      const html = String(req.body.html || '');
      if (!bot) return res.status(403).json({ error: 'Это не ваш бот' });
      if (!html || html.length > 300000) return res.status(400).json({ error: 'Пустое или слишком большое приложение' });
      const old = db.prepare('SELECT user_id FROM miniapps WHERE bot_id = ?').get(bot.id);
      if (old && old.user_id !== req.user.id) return res.status(403).json({ error: 'Приложение принадлежит другому пользователю' });
      db.prepare('INSERT OR REPLACE INTO miniapps VALUES(?,?,?,?,?)').run(bot.id, req.user.id, bot.name, bot.username, html);
      res.json({ id: bot.id });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
  app.get('/api/miniapps', auth, (req, res) => res.json(db.prepare('SELECT bot_id AS id, name, username FROM miniapps').all()));

  // sandbox: чужой код не получает доступ к аккаунту
  app.get('/app/:id', (req, res) => {
    const a = db.prepare('SELECT html FROM miniapps WHERE bot_id = ?').get(Number(req.params.id));
    if (!a) return res.status(404).send('Нет приложения');
    res.set('Content-Security-Policy', 'sandbox allow-scripts allow-forms').type('html').send(a.html);
  });
};
