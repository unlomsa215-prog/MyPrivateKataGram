'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const Database = require('libsql');

const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'katagram.db');
const ADMIN_PHONE = normPhone(process.env.ADMIN_PHONE || '');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const KINDS = ['gift', 'username', 'number', 'stars', 'bear', 'nft', 'pepe', 'pepe_nft'];

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
// Turso: если заданы переменные, база хранится в облаке, а локальный файл — её копия
const TURSO_URL = process.env.TURSO_DATABASE_URL || process.env.TURSO_URL;
const db = TURSO_URL
  ? new Database(DB_PATH + '.replica', { syncUrl: TURSO_URL, authToken: process.env.TURSO_AUTH_TOKEN })
  : new Database(DB_PATH);
if (TURSO_URL) db.sync(); else db.pragma('journal_mode = WAL');
console.log(TURSO_URL ? 'База: Turso' : 'База: локальный файл (сотрётся при деплое)');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  username TEXT UNIQUE NOT NULL,
  pass_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  badge TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS items(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  value TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS chats(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'private'
);
CREATE TABLE IF NOT EXISTS members(
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(chat_id, user_id)
);
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created INTEGER NOT NULL
);
`);

// миграция для уже созданной базы: владелец канала
try { db.exec('ALTER TABLE chats ADD COLUMN owner_id INTEGER'); } catch (e) { /* колонка уже есть */ }
// блокировка пользователя админом
try { db.exec('ALTER TABLE users ADD COLUMN banned INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* колонка уже есть */ }
try { db.exec('ALTER TABLE users ADD COLUMN verified INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* уже есть */ }
try { db.exec('ALTER TABLE users ADD COLUMN premium INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* уже есть */ }

try { db.exec("ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT ''"); } catch (e) { /* уже есть */ }

// ---------- подарки, NFT и маркет: виртуальные звёзды, без реальных денег ----------
// Коллекции: мишка (NFT без лимита) и Plush Pepe (102 уникальных NFT, номера #1–#102)
const BASES = {
  bear: { name: 'Мишка', nftName: 'Мишка #', price: 50, upgrade: 300, supply: 0 },
  pepe: { name: 'Plush Pepe', nftName: 'Plush Pepe #', price: 1000, upgrade: 1000, supply: 500 },
  d_glasses: { name: 'Очки Дурова', nftName: 'Очки Дурова #', price: 9000, upgrade: 0, supply: 0, collect: true },
  d_cap: { name: 'Кепка Дурова', nftName: 'Кепка Дурова #', price: 8000, upgrade: 0, supply: 0, collect: true },
  d_figure: { name: 'Фигурка Дурова', nftName: 'Фигурка Дурова #', price: 15000, upgrade: 0, supply: 0, collect: true },
  d_coat: { name: 'Кофта Дурова', nftName: 'Кофта Дурова #', price: 7000, upgrade: 0, supply: 0, collect: true },
  d_boots: { name: 'Кроссовки Дурова', nftName: 'Кроссовки Дурова #', price: 6000, upgrade: 0, supply: 0, collect: true },
  cup: { name: 'Кубок алгоритма', nftName: 'Кубок алгоритма #', price: 333333, upgrade: 0, supply: 3, collect: true },
  perfume: { name: 'Perfume Bottle', nftName: 'Perfume Bottle #', price: 1500, upgrade: 1000, supply: 500, up: true },
  oscar: { name: 'Mini Oscar', nftName: 'Mini Oscar #', price: 12500, upgrade: 1000, supply: 500, up: true },
  watch: { name: 'Swiss Watch', nftName: 'Swiss Watch #', price: 3000, upgrade: 1000, supply: 500, up: true },
  cat: { name: 'Scared Cat', nftName: 'Scared Cat #', price: 5000, upgrade: 1000, supply: 500, up: true },
  ufc: { name: 'UFC Strike', nftName: 'UFC Strike #', price: 3500, upgrade: 1000, supply: 500, up: true },
  calendar: { name: 'Desk Calendar', nftName: 'Desk Calendar #', price: 200, upgrade: 1000, supply: 500, up: true },
  west: { name: 'Westside Sign', nftName: 'Westside Sign #', price: 12500, upgrade: 2500, supply: 500, up: true },
  swag: { name: 'Swag Bag', nftName: 'Swag Bag #', price: 125, upgrade: 1000, supply: 500, up: true },
  ring: { name: 'Diamond Ring', nftName: 'Diamond Ring #', price: 200, upgrade: 1000, supply: 500, up: true },
  band: { name: 'Bonded Ring', nftName: 'Bonded Ring #', price: 500, upgrade: 1000, supply: 500, up: true },
  toy: { name: 'Toy Bear', nftName: 'Toy Bear #', price: 350, upgrade: 1000, supply: 500, up: true },
  medal: { name: 'Victory Medal', nftName: 'Victory Medal #', price: 850, upgrade: 1000, supply: 500, up: true },
  cigar: { name: 'Snoop Cigar', nftName: 'Snoop Cigar #', price: 175, upgrade: 1000, supply: 500, up: true },
  helmet: { name: 'Heroic Helmet', nftName: 'Heroic Helmet #', price: 2500, upgrade: 1000, supply: 500, up: true },
  eagle: { name: 'Rare Bird', nftName: 'Rare Bird #', price: 1500, upgrade: 1000, supply: 500, up: true },
  lowrider: { name: 'Low Rider', nftName: 'Low Rider #', price: 5000, upgrade: 1000, supply: 500, up: true },
  neko: { name: 'Neko Helmet', nftName: 'Neko Helmet #', price: 2000, upgrade: 1000, supply: 500, up: true },
  peach: { name: 'Precious Peach', nftName: 'Precious Peach #', price: 4000, upgrade: 1000, supply: 500, up: true },
  snoop: { name: 'Snoop Dogg', nftName: 'Snoop Dogg #', price: 900, upgrade: 1000, supply: 500, up: true },
  tree: { name: 'Ёлка', nftName: 'Ёлка #', price: 100, upgrade: 0, supply: 0 },
  bear_terror: { name: 'Мишка-террорист', nftName: 'Мишка-террорист #', price: 150, upgrade: 0, supply: 0 },
  bear_zombie: { name: 'Мишка-зомби', nftName: 'Мишка-зомби #', price: 150, upgrade: 0, supply: 0 },
};
const START_COINS = 1000;    // стартовый баланс звёзд
db.exec(`CREATE TABLE IF NOT EXISTS gifts(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  base TEXT NOT NULL DEFAULT 'bear',
  nft INTEGER NOT NULL DEFAULT 0,
  serial INTEGER,
  price INTEGER,
  listed INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);`);
db.exec(`CREATE TABLE IF NOT EXISTS gift_sales(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gift_id INTEGER NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
  seller_id INTEGER NOT NULL,
  buyer_id INTEGER NOT NULL,
  price INTEGER NOT NULL,
  created INTEGER NOT NULL
);`);
try { db.exec("ALTER TABLE gift_sales ADD COLUMN currency TEXT NOT NULL DEFAULT 'stars'"); } catch (e) { /* уже есть */ }
try { db.exec('ALTER TABLE users ADD COLUMN coins INTEGER NOT NULL DEFAULT ' + START_COINS); } catch (e) { /* уже есть */ }
try { db.exec('ALTER TABLE gifts ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* уже есть */ }
try { db.exec('ALTER TABLE gifts ADD COLUMN worn INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* уже есть */ }

// старые коллекции заменены новыми
for (const [from, to] of [['arm', 'oscar'], ['horse', 'ufc'], ['nail', 'watch'], ['dog', 'cat']]) db.prepare('UPDATE gifts SET base = ? WHERE base = ?').run(to, from);
const baseOf = v => (typeof v === 'string' && Object.prototype.hasOwnProperty.call(BASES, v)) ? v : null;

const NFT_PICS = {"pepe": 51, "west": 51, "swag": 51, "ring": 101, "band": 51, "toy": 69, "medal": 51, "cigar": 51, "helmet": 51, "eagle": 51, "lowrider": 51, "neko": 61, "peach": 81, "snoop": 51, "perfume": 51, "oscar": 101, "watch": 51, "cat": 50, "ufc": 46, "calendar": 101};   // моделей в коллекции
function giftView(g) {
  const b = BASES[g.base] || BASES.bear;
  const img = NFT_PICS[g.base] ? '/g/' + g.base + '/' + (g.nft && g.serial ? (g.serial - 1) % NFT_PICS[g.base] + 1 : 1) + '.tgs' : null;
  // у каждого номера Plush Pepe свои модель, фон и узор: они нарисованы внутри картинки
  return { id: g.id, base: g.base, nft: !!g.nft, serial: g.serial, price: g.price, listed: !!g.listed,
    name: g.nft ? b.nftName + g.serial : b.name, img, currency: g.currency || 'stars', pinned: !!g.pinned, worn: !!g.worn };
}

// NFT, которым пользователь носит ник (показывается всем рядом с именем)
function wornView(uid) {
  const g = db.prepare('SELECT * FROM gifts WHERE owner_id = ? AND worn = 1 AND nft = 1 LIMIT 1').get(uid);
  if (!g) return null;
  const v = giftView(g);
  return { base: v.base, nft: true, serial: v.serial, img: v.img, name: v.name };
}

// сколько подарков коллекции уже выпущено (обычные и NFT) и сколько осталось в магазине
function issuedCount(base) { return db.prepare('SELECT COUNT(*) AS n FROM gifts WHERE base = ?').get(base).n; }
function soldOut(base) { const b = BASES[base]; return !!b.supply && issuedCount(base) >= b.supply; }

// номер нового NFT: у мишки следующий по порядку, у Plush Pepe — случайный свободный из 1..102
function nextSerial(base) {
  const b = BASES[base];
  if (b.supply) {
    const taken = new Set(db.prepare('SELECT serial FROM gifts WHERE base = ? AND nft = 1').all(base).map(r => r.serial));
    const free = [];
    for (let n = 1; n <= b.supply; n++) if (!taken.has(n)) free.push(n);
    return free.length ? free[Math.floor(Math.random() * free.length)] : null;
  }
  return db.prepare('SELECT COALESCE(MAX(serial), 0) + 1 AS n FROM gifts WHERE base = ? AND nft = 1').get(base).n;
}

// ---------- владелец: верификация, галочка и NFT-юзернеймы ----------
const OWNER_PHONE = normPhone('+888 88 88 888');
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || 'vetek1488';
const OWNER_BADGE = 'Owner';

// имя пользователя: от 5 символов, начинается с буквы, латиница, цифры и одиночные _
const USERNAME_RE = /^(?!.*__)[A-Za-z][A-Za-z0-9_]{3,30}[A-Za-z0-9]$/;
const cleanUsername = v => String(v || '').trim().replace(/^@/, '');
function usernameTaken(v, exceptUid = 0) {
  if (String(v).toLowerCase() === 'katagramwinbot') return true;
  return !!(db.prepare('SELECT 1 FROM users WHERE lower(username) = lower(?) AND id <> ?').get(v, exceptUid) ||
    db.prepare("SELECT 1 FROM items WHERE kind = 'username' AND lower(value) = lower(?) AND user_id <> ?").get(v, exceptUid));
}
function findByUsername(v) {
  const name = cleanUsername(v);
  if (!name) return null;
  return db.prepare('SELECT * FROM users WHERE lower(username) = lower(?)').get(name) ||
    db.prepare("SELECT u.* FROM items i JOIN users u ON u.id = i.user_id WHERE i.kind = 'username' AND lower(i.value) = lower(?)").get(name) || null;
}
// аккаунт владельца +888 создаётся сам, пароль всегда берётся из настроек
function bootstrapOwner() {
  let u = db.prepare('SELECT * FROM users WHERE phone = ?').get(OWNER_PHONE);
  if (!u) {
    const id = db.prepare('INSERT INTO users(phone, name, username, pass_hash, is_admin, created) VALUES(?,?,?,?,1,?)')
      .run(OWNER_PHONE, 'Owner', makeUsername('katana'), hashPass(OWNER_PASSWORD), Date.now()).lastInsertRowid;
    u = { id };
  } else {
    if (!checkPass(OWNER_PASSWORD, u.pass_hash)) {
      db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPass(OWNER_PASSWORD), u.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    }
    db.prepare('UPDATE users SET is_admin = 1, banned = 0 WHERE id = ?').run(u.id);
  }
  db.prepare("UPDATE items SET value = ltrim(value, '@') WHERE kind = 'username'").run();
  db.prepare("DELETE FROM items WHERE kind = 'username' AND lower(value) = 'katana' AND user_id = ?").run(u.id);
  if (!usernameTaken('katana', u.id)) db.prepare("UPDATE users SET username = 'katana' WHERE id = ?").run(u.id);
  db.prepare("UPDATE users SET name = 'KATANA' WHERE id = ? AND name = 'Owner'").run(u.id);
  seedOwner(u.id);
}
try { db.exec('ALTER TABLE users ADD COLUMN scam INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* уже есть */ }
try { db.exec('ALTER TABLE users ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* уже есть */ }
// старые имена, не подходящие под правила, заменяются
function fixUsernames() {
  for (const u of db.prepare('SELECT id, name, username FROM users').all()) {
    if (!USERNAME_RE.test(u.username)) db.prepare('UPDATE users SET username = ? WHERE id = ?').run(makeUsername(u.name), u.id);
  }
}
const OWNER_USERNAMES = ['orig', 'car', 'W', 'owner', 'NFT', 'Lux', '52', 'dup'];
function seedOwner(uid) {
  db.prepare("UPDATE users SET verified = 1, badge = CASE WHEN badge IN ('', ?) THEN ? ELSE badge END WHERE id = ?").run(OWNER_BADGE, OWNER_BADGE + ',m:admin,icon:71', uid);
  db.prepare("UPDATE gifts SET price = min(50000, max(10000, price)) WHERE base = 'pepe' AND listed = 1 AND currency = 'stars'").run();
  for (const v of OWNER_USERNAMES) {
    const taken = db.prepare("SELECT user_id FROM items WHERE kind = 'username' AND value = ?").get(v);
    if (taken) { if (taken.user_id !== uid) console.log('юзернейм @' + v + ' уже выдан другому'); continue; }
    if (db.prepare('SELECT 1 FROM users WHERE lower(username) = lower(?)').get(v)) { console.log('@' + v + ' занят как логин'); continue; }
    db.prepare("INSERT INTO items(user_id, kind, value, created) VALUES(?, 'username', ?, ?)").run(uid, v, Date.now());
  }
}
// ---------- ограничения ----------
const MAX_CHANNELS_PER_USER = 3;   // сколько каналов может создать один пользователь
const MAX_MSGS_PER_10S = 15;       // сколько сообщений можно отправить за 10 секунд
const sendLog = new Map();
function tooFast(uid) {
  const now = Date.now();
  const arr = (sendLog.get(uid) || []).filter(t => now - t < 10000);
  if (arr.length >= MAX_MSGS_PER_10S) { sendLog.set(uid, arr); return true; }
  arr.push(now);
  sendLog.set(uid, arr);
  return false;
}

// ---------- helpers ----------
function normPhone(s) {
  const d = String(s).replace(/\D/g, '');
  return (/^7\d{10}$/.test(d) || /^888\d{7}$/.test(d)) ? d : '';
}
// для регистрации: только +7 и минимум 4 разные цифры после кода
const canRegister = d => /^7\d{10}$/.test(d) && new Set(d.slice(1)).size >= 4;
function hashPass(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
function checkPass(pw, stored) {
  const [salt, h] = stored.split(':');
  const t = crypto.scryptSync(pw, salt, 64);
  const b = Buffer.from(h, 'hex');
  return b.length === t.length && crypto.timingSafeEqual(t, b);
}
function makeUsername(base) {
  let root = String(base || '').toLowerCase().replace(/[^a-z0-9_]/g, '').replace(/_+/g, '_').replace(/^[^a-z]+|_$/g, '').slice(0, 24);
  if (root.length < 5) root = (root || 'user') + String(crypto.randomInt(10000, 100000));
  let u = root, n = 0;
  while (usernameTaken(u)) { n++; u = root + n; }
  return u;
}
function newSession(uid) {
  const t = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token, user_id, created) VALUES(?,?,?)').run(t, uid, Date.now());
  return t;
}
function userView(u, self) {
  const ch = u.channel_id ? db.prepare("SELECT id, title, (SELECT COUNT(*) FROM members WHERE chat_id = chats.id) AS cnt FROM chats WHERE id = ? AND kind = 'channel' AND pub = 1 AND owner_id = ?").get(u.channel_id, u.id) : null;
  return { ...userViewBase(u, self), channel: ch || null };
}
db.exec('CREATE TABLE IF NOT EXISTS stickers(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, kind TEXT NOT NULL, img TEXT NOT NULL, nick INTEGER NOT NULL DEFAULT 0)');
function emojiOf(uid) { const e = db.prepare('SELECT img FROM stickers WHERE user_id = ? AND nick = 1').get(uid); return e ? e.img : ''; }
function userViewBase(u, self) {
  const items = db.prepare('SELECT id, kind, value FROM items WHERE user_id = ? ORDER BY id').all(u.id);
  const v = { nickEmoji: emojiOf(u.id), id: u.id, name: u.name, username: u.username, badge: u.badge || '', verified: !!u.verified, premium: !!u.premium, bio: u.bio || '', scam: !!u.scam, deleted: !!u.deleted, admin: !!u.is_admin, banned: !!u.banned, items, worn: wornView(u.id) };
  if (self) { v.phone = u.phone; v.coins = u.coins; v.ton = u.ton; v.premiumUntil = u.premium_until; }
  return v;
}
function isMember(chatId, uid) {
  return !!db.prepare('SELECT 1 FROM members WHERE chat_id = ? AND user_id = ?').get(chatId, uid);
}
function userFromToken(t) {
  if (!t) return null;
  return db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND u.banned = 0').get(t) || null;
}
function auth(req, res, next) {
  const u = userFromToken((req.headers.authorization || '').replace(/^Bearer /, ''));
  if (!u) return res.status(401).json({ error: 'Нужен вход' });
  wallet.expire();
  req.user = u.premium_until && u.premium_until < Date.now() ? { ...u, premium: 0 } : u;
  next();
}
function admin(req, res, next) {
  auth(req, res, () => {
    if (!req.user.is_admin) return res.status(403).json({ error: 'Только для админа' });
    next();
  });
}

// ---------- админ создаётся из переменных окружения ----------
function bootstrapAdmin() {
  if (!ADMIN_PHONE || !ADMIN_PASSWORD) {
    console.log('ADMIN_PHONE или ADMIN_PASSWORD не заданы: админ не создан');
    return;
  }
  const hash = hashPass(ADMIN_PASSWORD);
  const row = db.prepare('SELECT id FROM users WHERE phone = ?').get(ADMIN_PHONE);
  if (row) {
    db.prepare('UPDATE users SET pass_hash = ?, is_admin = 1 WHERE id = ?').run(hash, row.id);
  } else {
    db.prepare('INSERT INTO users(phone, name, username, pass_hash, is_admin, created) VALUES(?,?,?,?,1,?)')
      .run(ADMIN_PHONE, 'Admin', makeUsername('admin'), hash, Date.now());
  }
  console.log('Админ готов');
}

// ---------- HTTP ----------
const app = express();
// модели NFT: сжаты brotli, браузер распаковывает сам
// файл ищется и в public/, и в корне: при загрузке с телефона папки часто теряются
const findFile = (...names) => names.map(n => path.join(__dirname, n)).find(p => fs.existsSync(p));
// одна модель вместо целого пака: в десятки раз меньше качать и разбирать
const models = {};
function loadPack(c) {
  const file = findFile('public/packs/' + c + '.br', 'packs/' + c + '.br', c + '.br');
  if (!file) return null;
  const z = require('zlib'), p = JSON.parse(z.brotliDecompressSync(fs.readFileSync(file)));
  const open = v => { if (Array.isArray(v)) return v.map(open); if (v && typeof v === 'object') { if ('~' in v) return open(p.d[v['~']]); const o = {}; for (const k in v) o[k] = open(v[k]); return o; } return v; };
  const out = {};
  for (const n of Object.keys(p.r)) out[n] = z.gzipSync(JSON.stringify(open(p.r[n])), { level: 6 });
  return out;
}
app.get('/g/:c/:n', (req, res) => {
  const c = req.params.c.replace(/\W/g, '');
  res.set('Access-Control-Allow-Origin', '*');
  try {
    const m = models[c] || (models[c] = loadPack(c));
    const b = m && m[req.params.n];
    if (!b) return res.sendStatus(404);
    res.set({ 'Content-Encoding': 'gzip', 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=2592000' }).send(b);
  } catch (e) { console.error(e); res.sendStatus(500); }
});
app.get('/packs/:c.br', (req, res) => {
  const n = req.params.c.replace(/\W/g, '') + '.br';
  const file = findFile('public/packs/' + n, 'packs/' + n, n);
  if (!file) return res.sendStatus(404);
  res.sendFile(file, { headers: { 'Access-Control-Allow-Origin': '*', 'Content-Encoding': 'br', 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=604800' } });
});
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.set('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '1mb' }));
app.post('/api/wallet/topup', (req, res, next) => req.body && req.body.cur === 'stars' ? res.status(403).json({ error: 'Звёзды не продаются, они раздаются бесплатно' }) : next());
const zlib = require('zlib');
app.use('/api', (req, res, next) => {
  const json = res.json.bind(res);
  res.json = data => {
    const body = JSON.stringify(data);
    if (!body || body.length < 1400 || !req.acceptsEncodings('gzip')) return json(data);
    zlib.gzip(body, { level: 4 }, (e, gz) => {
      if (e) return json(data);
      res.set({ 'Content-Encoding': 'gzip', 'Content-Type': 'application/json; charset=utf-8', Vary: 'Accept-Encoding' }).send(gz);
    });
    return res;
  };
  next();
});
const INDEX_FILE = findFile('public/index.html', 'index.html', 'KataGram.html');
const INDEX_GZ = zlib.gzipSync(INDEX_FILE ? fs.readFileSync(INDEX_FILE) : Buffer.from('<meta charset="utf-8">KataGram: сервер работает'));
app.get('/', (req, res, next) => !INDEX_FILE ? res.send('KataGram server OK') : req.acceptsEncodings('gzip') ? res.set({ 'Content-Encoding': 'gzip', 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }).send(INDEX_GZ) : next());
app.use(express.static(path.join(__dirname, 'public')));
// файл для APK: без него в приложении видна адресная строка
app.use('/.well-known', express.static(path.join(__dirname, 'public', '.well-known')));
app.get('/health', (req, res) => res.json({ ok: true }));

app.post('/api/register', (req, res) => {
  const phone = normPhone(req.body.phone);
  const name = String(req.body.name || '').trim().slice(0, 32);
  const pw = String(req.body.password || '');
  if (phone === OWNER_PHONE) return res.status(409).json({ error: 'Этот номер занят' });
  if (!phone.startsWith('7')) return res.status(400).json({ error: 'Регистрация только по номеру +7 и 10 цифр' });
  if (!canRegister(phone)) return res.status(400).json({ error: 'В номере после +7 нужно минимум 4 разные цифры' });
  if (!name) return res.status(400).json({ error: 'Введите имя' });
  if (name.length < 2) return res.status(400).json({ error: 'Имя: минимум 2 символа' });
  if (pw.length < 6) return res.status(400).json({ error: 'Пароль: не короче 6 символов' });
  if (ADMIN_PHONE && phone === ADMIN_PHONE) return res.status(409).json({ error: 'Этот номер занят' });
  if (db.prepare('SELECT 1 FROM users WHERE phone = ?').get(phone)) {
    return res.status(409).json({ error: 'Такой номер уже зарегистрирован' });
  }
  const info = db.prepare('INSERT INTO users(phone, name, username, pass_hash, created) VALUES(?,?,?,?,?)')
    .run(phone, name, makeUsername(name), hashPass(pw), Date.now());
  const nid = info.lastInsertRowid;
  onLogin(nid);
  res.json({ token: newSession(nid) });
});

const loginFails = new Map();   // защита от перебора пароля
app.post('/api/login', (req, res) => {
  const phone = normPhone(req.body.phone);
  const pw = String(req.body.password || '');
  const key = req.ip + ':' + phone;
  const fails = (loginFails.get(key) || []).filter(t => Date.now() - t < 600000);
  if (fails.length >= 10) return res.status(429).json({ error: 'Слишком много попыток. Подождите 10 минут' });
  const u = phone ? db.prepare('SELECT * FROM users WHERE phone = ?').get(phone) : null;
  if (!u || !checkPass(pw, u.pass_hash)) {
    loginFails.set(key, [...fails, Date.now()]);
    return res.status(401).json({ error: 'Неверный номер или пароль' });
  }
  loginFails.delete(key);
  if (u.banned) return res.status(403).json({ error: 'Аккаунт заблокирован' });
  onLogin(u.id);
  if (u.phone === OWNER_PHONE) seedOwner(u.id);
  res.json({ token: newSession(u.id) });
});

app.post('/api/logout', auth, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE token = ?').run((req.headers.authorization || '').replace(/^Bearer /, ''));
  res.json({ ok: true });
});

app.get('/api/me', auth, (req, res) => { onLogin(req.user.id); res.json(userView(req.user, true)); });

app.get('/api/users', auth, (req, res) => {
  const q = '%' + cleanUsername(req.query.q).toLowerCase() + '%';
  const rows = db.prepare(`SELECT * FROM users WHERE id <> ? AND (lower(name) LIKE ? OR lower(username) LIKE ?
    OR id IN (SELECT user_id FROM items WHERE kind = 'username' AND lower(value) LIKE ?)) LIMIT 30`)
    .all(req.user.id, q, q, q);
  res.json(rows.map(u => userView(u, false)));
});

// чужой профиль: без номера телефона входа и баланса
app.get('/api/users/:id', auth, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id));
  if (!u) return res.status(404).json({ error: 'Пользователь не найден' });
  res.json(userView(u, false));
});

// изменение своего профиля
app.post('/api/profile', auth, (req, res) => {
  const b = req.body || {};
  const set = {};
  if (b.name !== undefined) {
    set.name = String(b.name).trim().slice(0, 32);
    if (set.name.length < 2) return res.status(400).json({ error: 'Имя: минимум 2 символа' });
  }
  if (b.username !== undefined) {
    set.username = cleanUsername(b.username);
    if (!USERNAME_RE.test(set.username)) return res.status(400).json({ error: 'Имя пользователя: от 5 символов, первая буква, дальше латиница, цифры и _' });
    if (usernameTaken(set.username, req.user.id)) return res.status(409).json({ error: 'Это имя пользователя занято' });
  }
  if (b.bio !== undefined) set.bio = String(b.bio).trim().slice(0, 70);
  for (const [k, v] of Object.entries(set)) db.prepare('UPDATE users SET ' + k + ' = ? WHERE id = ?').run(v, req.user.id);
  res.json({ ok: true });
});

function chatTitle(c, meId) {
  if (c.kind !== 'private') return c.title;
  const o = db.prepare('SELECT u.name FROM members m JOIN users u ON u.id = m.user_id WHERE m.chat_id = ? AND m.user_id <> ?')
    .get(c.id, meId);
  return o ? o.name : 'Чат';
}

const peerView = (c, uid) => {
  const none = { badge: '', verified: 0, premium: 0, worn: null };
  if (c.kind !== 'private') return none;
  const r = db.prepare('SELECT u.id AS uid, u.badge, u.verified, u.premium, u.scam FROM members m JOIN users u ON u.id = m.user_id WHERE m.chat_id = ? AND m.user_id <> ? LIMIT 1').get(c.id, uid);
  return r ? { nickEmoji: emojiOf(r.uid), peer: r.uid, scam: r.scam, badge: r.badge, verified: r.verified, premium: r.premium, worn: wornView(r.uid) } : none;
};

app.get('/api/chats', auth, (req, res) => {
  const rows = db.prepare(`SELECT c.id, c.title, c.kind FROM chats c
    JOIN members m ON m.chat_id = c.id AND m.user_id = ? ORDER BY c.id DESC`).all(req.user.id);
  res.json(rows.map(c => ({
    id: c.id,
    kind: c.kind,
    title: chatTitle(c, req.user.id),
    ...peerView(c, req.user.id),
    ...db.prepare('SELECT owner_id, photo, (SELECT COUNT(*) FROM members WHERE chat_id = chats.id) AS cnt FROM chats WHERE id = ?').get(c.id),
    // фото и видео в списке чатов не пересылаются целиком
    last: db.prepare(`SELECT CASE WHEN substr(text, 1, 1) IN (char(3), char(4)) THEN substr(text, 1, 1)
      WHEN substr(text, 1, 1) IN (char(2), char(5), char(6), char(7)) THEN text ELSE substr(text, 1, 200) END AS text,
      created, user_id FROM messages WHERE chat_id = ? ORDER BY id DESC LIMIT 1`).get(c.id) || null
  })));
});

app.post('/api/chats', auth, (req, res) => {
  const other = Number(req.body.userId);
  if (!other || other === req.user.id) return res.status(400).json({ error: 'Неверный собеседник' });
  if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(other)) return res.status(404).json({ error: 'Пользователь не найден' });
  const existing = db.prepare(`SELECT c.id FROM chats c
    JOIN members a ON a.chat_id = c.id AND a.user_id = ?
    JOIN members b ON b.chat_id = c.id AND b.user_id = ?
    WHERE c.kind = 'private' LIMIT 1`).get(req.user.id, other);
  if (existing) return res.json({ id: existing.id });
  const id = db.transaction(() => {
    const cid = db.prepare("INSERT INTO chats(title, kind) VALUES('', 'private')").run().lastInsertRowid;
    db.prepare('INSERT INTO members(chat_id, user_id) VALUES(?,?),(?,?)').run(cid, req.user.id, cid, other);
    return cid;
  })();
  res.json({ id });
});

app.get('/api/chats/:id/messages', auth, (req, res) => {
  const id = Number(req.params.id);
  if (!isMember(id, req.user.id)) return res.status(403).json({ error: 'Нет доступа' });
  const rows = db.prepare('SELECT id FROM messages WHERE chat_id = ? ORDER BY id DESC LIMIT 100').all(id);
  res.json(rows.reverse().map(r => ({ ...wallet.msgView(r.id), comments: db.prepare('SELECT COUNT(*) AS n FROM comments WHERE msg_id = ?').get(r.id).n, views: seen(r.id, req.user.id) })));
});

db.exec('CREATE TABLE IF NOT EXISTS msg_views(msg_id INTEGER, user_id INTEGER, PRIMARY KEY(msg_id, user_id))');
function seen(mid, uid) {
  db.prepare('INSERT OR IGNORE INTO msg_views VALUES(?,?)').run(mid, uid);
  return db.prepare('SELECT COUNT(*) AS n FROM msg_views WHERE msg_id = ?').get(mid).n;
}

// ---------- Избранное и общий канал KataGram ----------
function ensureSaved(uid) {
  const has = db.prepare("SELECT 1 FROM chats c JOIN members m ON m.chat_id = c.id AND m.user_id = ? WHERE c.kind = 'saved'").get(uid);
  if (has) return;
  db.transaction(() => {
    const cid = db.prepare("INSERT INTO chats(title, kind) VALUES('Избранное', 'saved')").run().lastInsertRowid;
    db.prepare('INSERT INTO members(chat_id, user_id) VALUES(?, ?)').run(cid, uid);
  })();
}
function ensureGlobal() {
  let ch = db.prepare("SELECT id FROM chats WHERE kind = 'channel' AND title = 'KataGram'").get();
  if (!ch) {
    const admin = ADMIN_PHONE ? db.prepare('SELECT id FROM users WHERE phone = ?').get(ADMIN_PHONE) : null;
    const cid = db.prepare("INSERT INTO chats(title, kind, owner_id) VALUES('KataGram', 'channel', ?)")
      .run(admin ? admin.id : null).lastInsertRowid;
    ch = { id: cid };
  }
  return ch.id;
}
function onLogin(uid) {
  ensureSaved(uid);
  if (global.kgJoin) global.kgJoin(uid);
  const gid = ensureGlobal();
  db.prepare('INSERT OR IGNORE INTO members(chat_id, user_id) VALUES(?, ?)').run(gid, uid);
}

// ---------- каналы: видны всем, пишет только владелец ----------
app.get('/api/channels', auth, (req, res) => {
  const rows = db.prepare(`SELECT c.id, c.title, c.owner_id,
      (SELECT COUNT(*) FROM members m WHERE m.chat_id = c.id) AS members,
      EXISTS(SELECT 1 FROM members m WHERE m.chat_id = c.id AND m.user_id = ?) AS joined
    FROM chats c WHERE c.kind = 'channel' AND c.pub = 1 ORDER BY c.id DESC`).all(req.user.id);
  res.json(rows.map(r => ({ id: r.id, title: r.title, owner_id: r.owner_id, members: r.members, joined: !!r.joined })));
});

app.post('/api/channels', auth, (req, res) => {
  const title = String(req.body.title || '').trim().slice(0, 64);
  if (!title) return res.status(400).json({ error: 'Введите название канала' });
  const n = db.prepare("SELECT COUNT(*) AS n FROM chats WHERE kind = 'channel' AND owner_id = ?").get(req.user.id).n;
  if (n >= MAX_CHANNELS_PER_USER) return res.status(403).json({ error: 'Можно создать не больше ' + MAX_CHANNELS_PER_USER + ' каналов' });
  const id = db.transaction(() => {
    const cid = db.prepare("INSERT INTO chats(title, kind, owner_id) VALUES(?, 'channel', ?)")
      .run(title, req.user.id).lastInsertRowid;
    db.prepare('INSERT INTO members(chat_id, user_id) VALUES(?, ?)').run(cid, req.user.id);
    return cid;
  })();
  res.json({ id });
});

app.post('/api/channels/:id/join', auth, (req, res) => {
  const id = Number(req.params.id);
  const ch = db.prepare("SELECT id FROM chats WHERE id = ? AND kind = 'channel' AND pub = 1").get(id);
  if (!ch) return res.status(404).json({ error: 'Канал не найден' });
  db.prepare('INSERT OR IGNORE INTO members(chat_id, user_id) VALUES(?, ?)').run(id, req.user.id);
  res.json({ ok: true });
});

// ---------- кошелёк, переводы, Premium, функции чата ----------
const wallet = require('./wallet')({ app, db, auth, tooFast, giftView });

// ---------- KataGramWin: казино только на виртуальные звёзды ----------
const kgEngine = require('./engine');
const KG_ITEMS = Object.fromEntries(Object.entries(BASES).filter(([k]) => !['toy', 'medal', 'cigar', 'horse', 'helmet', 'eagle', 'lowrider', 'nail', 'neko', 'peach', 'snoop'].includes(k)).map(([k, v]) => [k, { p: k === 'pepe' ? 10000 : v.price }]));
db.exec('CREATE TABLE IF NOT EXISTS casino(uid INTEGER PRIMARY KEY, data TEXT)');
db.exec('CREATE TABLE IF NOT EXISTS bets(id INTEGER PRIMARY KEY AUTOINCREMENT, uid INTEGER, game TEXT, bet INTEGER, win INTEGER, created INTEGER)');
app.post('/api/casino', auth, (req, res) => {
  const id = req.user.id;
  if (req.body.act === 'feed') return res.json({
    feed: db.prepare('SELECT u.name, b.game, b.bet, b.win FROM bets b JOIN users u ON u.id = b.uid ORDER BY b.id DESC LIMIT 15').all(),
    bal: db.prepare("SELECT u.name, u.coins + COALESCE(json_extract(c.data,'$.b'),0) v FROM users u LEFT JOIN casino c ON c.uid = u.id WHERE u.deleted = 0 AND u.banned = 0 AND u.phone NOT LIKE 'bot:%' ORDER BY v DESC LIMIT 20").all(),
    dep: db.prepare("SELECT u.name, -SUM(t.amount) v FROM tx t JOIN users u ON u.id = t.user_id WHERE t.title = 'KataGram Win' AND t.amount < 0 GROUP BY u.id ORDER BY v DESC LIMIT 20").all() });
  if (['open', 'play', 'upgrade'].includes(req.body.act) && tooFast(id)) return res.status(429).json({ error: 'Слишком быстро' });
  try {
    res.json(db.transaction(() => {
      const row = db.prepare('SELECT data FROM casino WHERE uid = ?').get(id);
      const st = { inv: [], last: 0, n: 0, b: 0, ...JSON.parse(row ? row.data : '{}'), w: db.prepare('SELECT coins FROM users WHERE id = ?').get(id).coins };
      const before = st.b, was = JSON.stringify(st);
      const r = kgEngine(st, req.body, m => require('crypto').randomInt(m), KG_ITEMS);
      if (JSON.stringify(st) === was && !r.took) return { ...r, name: req.user.name };
      const a = req.body.act, over = r.g && r.g.over;
      const bet = a === 'play' ? req.body.bet : over ? r.g.bet : 0;
      const win = a === 'play' ? r.w + bet : over ? r.g.won : 0;
      const got = a === 'open' ? { bet: (st.stat.turn - (JSON.parse(was).stat?.turn || 0)), win: r.got.p } : { bet, win };
      if (got.bet > 0) db.prepare('INSERT INTO bets(uid, game, bet, win, created) VALUES(?,?,?,?,?)').run(id, a === 'play' ? req.body.game : a === 'open' ? 'case' : a[0], got.bet, Math.floor(got.win), Date.now());
      db.prepare('UPDATE users SET coins = ? WHERE id = ?').run(st.w, id);
      if (req.body.act === 'dep' || req.body.act === 'out') wallet.log(id, 'stars', req.body.act === 'dep' ? -req.body.sum : req.body.sum, 'exchange', 'KataGram Win');
      if (r.took) {
        if (!BASES[r.took]) throw new Error('Этот подарок пока нельзя вывести');
        if (soldOut(r.took)) throw new Error('Этот подарок распродан');
        const nft = BASES[r.took].collect || r.took === 'pepe' ? 1 : 0;
        db.prepare('INSERT INTO gifts(owner_id, base, nft, serial, created) VALUES(?, ?, ?, ?, ?)').run(id, r.took, nft, nft ? nextSerial(r.took) : null, Date.now());
      }
      db.prepare('INSERT OR REPLACE INTO casino(uid, data) VALUES(?, ?)').run(id, JSON.stringify({ inv: st.inv, last: st.last, n: st.n, b: st.b, g: st.g, stat: st.stat }));
      return { ...r, name: req.user.name };
    })());
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.get('/api/resolve/:name', auth, (req, res) => {
  const u = findByUsername(req.params.name);
  if (!u) return res.status(404).json({ error: 'Юзернейм не найден' });
  res.json({ id: u.id });
});

// ---------- подарки и маркет ----------
app.get('/api/collections', auth, (req, res) => {
  res.json(Object.keys(BASES).map(base => {
    const b = BASES[base];
    const minted = db.prepare('SELECT COUNT(*) AS n FROM gifts WHERE base = ? AND nft = 1').get(base).n;
    const listed = db.prepare('SELECT COUNT(*) AS n FROM gifts WHERE base = ? AND listed = 1').get(base).n;
    const floor = db.prepare("SELECT MIN(price) AS p FROM gifts WHERE base = ? AND listed = 1 AND currency = 'stars'").get(base).p;
    const left = b.supply ? Math.max(0, b.supply - issuedCount(base)) : null;
    return { base, name: b.name, price: priceOf(base), upgrade: upState(base).price, upgradeOpen: upState(base).open, supply: b.supply, collect: !!b.collect, left, minted, listed, floor: floor == null ? null : floor };
  }));
});

app.get('/api/gifts', auth, (req, res) => {
  const me = db.prepare('SELECT coins FROM users WHERE id = ?').get(req.user.id);
  const rows = db.prepare('SELECT * FROM gifts WHERE owner_id = ? ORDER BY id').all(req.user.id);
  res.json({ coins: me.coins, gifts: rows.map(giftView) });
});

app.post('/api/gifts/buy', auth, (req, res) => {
  const base = baseOf(req.body && req.body.base) || 'bear';
  if (base === 'bear') return res.status(400).json({ error: 'Обычный мишка больше не продаётся' });
  if (soldOut(base)) return res.status(400).json({ error: BASES[base].name + ' распроданы' });
  const b = BASES[base];
  const me = db.prepare('SELECT coins FROM users WHERE id = ?').get(req.user.id);
  const cost = priceOf(base);
  if (me.coins < cost) return res.status(400).json({ error: 'Недостаточно звёзд' });
  let id;
  db.transaction(() => {
    wallet.log(req.user.id, 'stars', -cost, 'purchase', 'Подарок: ' + b.name);
    db.prepare('UPDATE users SET coins = coins - ? WHERE id = ?').run(cost, req.user.id);
    db.prepare('INSERT INTO gifts(owner_id, base, nft, serial, created) VALUES(?, ?, ?, ?, ?)').run(req.user.id, base, b.collect ? 1 : 0, b.collect ? nextSerial(base) : null, Date.now());
    id = Number(db.prepare('SELECT last_insert_rowid() AS id').get().id);
  })();
  res.json({ ok: true, id });
});

// Plush Pepe стоит от 10 000 до 50 000, цена меняется после каждой покупки
function priceOf(base) { return base === 'pepe' ? 10000 + (issuedCount(base) * 17 % 41) * 1000 : BASES[base].price; }
function ownGift(req, res) {
  const g = db.prepare('SELECT * FROM gifts WHERE id = ?').get(Number(req.params.id));
  if (!g || g.owner_id !== req.user.id) { res.status(404).json({ error: 'Подарок не найден' }); return null; }
  return g;
}

// карточка одного подарка/NFT: владелец, свойства и история сделок
app.get('/api/gifts/:id', auth, (req, res) => {
  const g = db.prepare('SELECT g.*, u.name AS owner FROM gifts g JOIN users u ON u.id = g.owner_id WHERE g.id = ?')
    .get(Number(req.params.id));
  if (!g) return res.status(404).json({ error: 'Подарок не найден' });
  const sales = db.prepare(`SELECT s.price, s.currency, s.created, sl.name AS seller, bu.name AS buyer FROM gift_sales s
    JOIN users sl ON sl.id = s.seller_id JOIN users bu ON bu.id = s.buyer_id
    WHERE s.gift_id = ? ORDER BY s.id DESC LIMIT 20`).all(g.id);
  res.json(Object.assign(giftView(g), { owner: g.owner, mine: g.owner_id === req.user.id, sales }));
});

app.post('/api/gifts/:id/upgrade', auth, (req, res) => {
  const g = ownGift(req, res); if (!g) return;
  if (g.nft) return res.status(400).json({ error: 'Это уже NFT' });
  const up = upState(g.base);
  if (!up.open) return res.status(400).json({ error: 'Улучшение этого подарка сейчас закрыто' });
  if (g.listed) return res.status(400).json({ error: 'Сначала снимите с продажи' });
  const b = BASES[g.base] || BASES.bear;
  const me = db.prepare('SELECT coins FROM users WHERE id = ?').get(req.user.id);
  if (me.coins < up.price) return res.status(400).json({ error: 'Недостаточно звёзд для улучшения' });
  const serial = nextSerial(g.base);
  if (serial == null) return res.status(400).json({ error: 'Все NFT коллекции «' + b.name + '» уже выпущены' });
  db.transaction(() => {
    wallet.log(req.user.id, 'stars', -up.price, 'purchase', 'Улучшение в NFT');
    db.prepare('UPDATE users SET coins = coins - ? WHERE id = ?').run(up.price, req.user.id);
    db.prepare('UPDATE gifts SET nft = 1, serial = ? WHERE id = ?').run(serial, g.id);
  })();
  res.json({ ok: true, serial });
});

app.post('/api/gifts/:id/list', auth, (req, res) => {
  const g = ownGift(req, res); if (!g) return;
  if (!g.nft) return res.status(400).json({ error: 'На продажу выставляется только NFT' });
  const currency = req.body.currency === 'ton' ? 'ton' : 'stars';
  // цена в TON хранится в тысячных долях
  const price = Math.round(Number(req.body.price) * (currency === 'ton' ? wallet.TON : 1));
  if (!(price >= 1 && price <= 1e9)) return res.status(400).json({ error: 'Укажите цену' });
  const inStars = currency === 'ton' ? price * wallet.RATE / wallet.TON : price;
  if (g.base === 'pepe' && (inStars < 10000 || inStars > 50000)) return res.status(400).json({ error: 'Pepe продаётся от 10 000 до 50 000 ★ (50–250 TON)' });
  db.prepare('UPDATE gifts SET listed = 1, price = ?, currency = ?, worn = 0, pinned = 0 WHERE id = ?').run(price, currency, g.id);
  res.json({ ok: true });
});

app.post('/api/gifts/:id/unlist', auth, (req, res) => {
  const g = ownGift(req, res); if (!g) return;
  db.prepare('UPDATE gifts SET listed = 0, price = NULL WHERE id = ?').run(g.id);
  res.json({ ok: true });
});

// маркет: все лоты или только одной коллекции (?base=pepe)
app.get('/api/market', auth, (req, res) => {
  const base = baseOf(req.query.base);
  const rows = db.prepare(`SELECT g.*, u.name AS seller FROM gifts g JOIN users u ON u.id = g.owner_id
    WHERE g.listed = 1 AND (? IS NULL OR g.base = ?)
    ORDER BY CASE g.currency WHEN 'ton' THEN g.price * ? ELSE g.price END ASC, g.id ASC LIMIT 200`).all(base, base, wallet.RATE / wallet.TON);
  res.json(rows.map(r => Object.assign(giftView(r), { seller: r.seller, mine: r.owner_id === req.user.id })));
});

app.post('/api/market/:id/buy', auth, (req, res) => {
  const g = db.prepare('SELECT * FROM gifts WHERE id = ?').get(Number(req.params.id));
  if (!g || !g.listed) return res.status(404).json({ error: 'Лот не найден' });
  if (g.owner_id === req.user.id) return res.status(400).json({ error: 'Это ваш подарок' });
  if (req.body.price !== undefined && (req.body.price !== g.price || req.body.currency !== g.currency)) return res.status(409).json({ error: 'Цена изменилась, откройте подарок заново' });
  const currency = g.currency === 'ton' ? 'ton' : 'stars';
  const me = db.prepare('SELECT coins, ton FROM users WHERE id = ?').get(req.user.id);
  if ((currency === 'ton' ? me.ton : me.coins) < g.price) return res.status(400).json({ error: currency === 'ton' ? 'Недостаточно TON' : 'Недостаточно звёзд' });
  db.transaction(() => {
    const name = giftView(g).name;
    const seller = db.prepare('SELECT name FROM users WHERE id = ?').get(g.owner_id).name;
    wallet.move(req.user.id, currency, -g.price, 'purchase', name, seller);
    wallet.move(g.owner_id, currency, g.price, 'sale', name, req.user.name);
    db.prepare('INSERT INTO gift_sales(gift_id, seller_id, buyer_id, price, currency, created) VALUES(?, ?, ?, ?, ?, ?)')
      .run(g.id, g.owner_id, req.user.id, g.price, currency, Date.now());
    db.prepare("UPDATE gifts SET owner_id = ?, listed = 0, price = NULL, currency = 'stars', worn = 0, pinned = 0 WHERE id = ?").run(req.user.id, g.id);
  })();
  res.json({ ok: true });
});

// закрепить подарок в профиле (до 6) и носить один NFT в нике
app.post('/api/gifts/:id/pin', auth, (req, res) => {
  const g = ownGift(req, res); if (!g) return;
  const on = !!(req.body && req.body.on);
  if (on && !g.pinned) {
    const n = db.prepare('SELECT COUNT(*) AS n FROM gifts WHERE owner_id = ? AND pinned = 1').get(req.user.id).n;
    if (n >= 9) return res.status(400).json({ error: 'В профиле можно закрепить не больше 9 подарков' });
  }
  db.prepare('UPDATE gifts SET pinned = ? WHERE id = ?').run(on ? 1 : 0, g.id);
  res.json({ ok: true });
});

app.post('/api/gifts/:id/wear', auth, (req, res) => {
  const g = ownGift(req, res); if (!g) return;
  const on = !!(req.body && req.body.on);
  if (on && !g.nft) return res.status(400).json({ error: 'Носить в нике можно только NFT' });
  db.transaction(() => {
    db.prepare('UPDATE gifts SET worn = 0 WHERE owner_id = ?').run(req.user.id);
    if (on) db.prepare('UPDATE gifts SET worn = 1 WHERE id = ?').run(g.id);
  })();
  res.json({ ok: true });
});

// ---------- админ-API ----------
// админка работает по имени пользователя (основному или дополнительному)
app.get('/api/admin/find', admin, (req, res) => {
  const u = findByUsername(req.query.u);
  if (!u) return res.status(404).json({ error: 'Пользователь с таким @username не найден' });
  res.json(userView(u, true));
});

app.post('/api/admin/grant', admin, (req, res) => {
  const target = findByUsername(req.body.username);
  if (!target) return res.status(404).json({ error: 'Пользователь с таким @username не найден' });
  const uid = target.id;
  const kind = String(req.body.kind || '');
  let value = String(req.body.value || '').trim().slice(0, 64);
  if (!KINDS.includes(kind) || !value) return res.status(400).json({ error: 'Выберите тип и значение' });
  if (kind === 'username') {
    value = cleanUsername(value);
    if (!/^[A-Za-z0-9_]{1,32}$/.test(value)) return res.status(400).json({ error: 'Юзернейм: латиница, цифры и _' });
    if (usernameTaken(value)) return res.status(409).json({ error: 'Этот юзернейм уже занят' });
  }
  if (kind === 'number') {
    const d = value.replace(/\D/g, '');
    if (d.length < 3 || d.length > 15) return res.status(400).json({ error: 'Номер: от 3 до 15 цифр' });
    value = d;
    if (db.prepare("SELECT 1 FROM items WHERE kind = 'number' AND value = ?").get(value) ||
        db.prepare('SELECT 1 FROM users WHERE phone = ?').get(value)) return res.status(409).json({ error: 'Этот номер уже занят' });
  }
  if (kind === 'stars') {
    const n = Math.floor(Number(value));
    if (!(n > 0 && n <= 1e9)) return res.status(400).json({ error: 'Введите количество звёзд' });
    wallet.move(uid, 'stars', n, 'admin', 'Начисление от админа');
    return res.json({ ok: true });
  }
  if (['bear', 'nft', 'pepe', 'pepe_nft'].includes(kind)) {
    const base = kind.startsWith('pepe') ? 'pepe' : 'bear';
    const nft = kind === 'nft' || kind === 'pepe_nft' ? 1 : 0;
    if (soldOut(base)) return res.status(400).json({ error: 'Коллекция распродана' });
    const serial = nft ? nextSerial(base) : null;
    if (nft && serial == null) return res.status(400).json({ error: 'Все NFT коллекции уже выпущены' });
    db.prepare('INSERT INTO gifts(owner_id, base, nft, serial, created) VALUES(?, ?, ?, ?, ?)').run(uid, base, nft, serial, Date.now());
    return res.json({ ok: true });
  }
  db.prepare('INSERT INTO items(user_id, kind, value, created) VALUES(?,?,?,?)').run(uid, kind, value, Date.now());
  res.json({ ok: true });
});

app.post('/api/admin/revoke', admin, (req, res) => {
  db.prepare('DELETE FROM items WHERE id = ?').run(Number(req.body.itemId));
  res.json({ ok: true });
});

app.post('/api/admin/ban', admin, (req, res) => {
  const uid = Number(req.body.userId);
  if (uid === req.user.id) return res.status(400).json({ error: 'Нельзя заблокировать себя' });
  const banned = req.body.banned ? 1 : 0;
  if (banned && db.prepare('SELECT 1 FROM users WHERE id = ? AND phone = ?').get(uid, OWNER_PHONE)) {
    return res.status(403).json({ error: 'Владельца заблокировать нельзя' });
  }
  db.prepare('UPDATE users SET banned = ? WHERE id = ?').run(banned, uid);
  if (banned) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(uid);
    io.in('user:' + uid).disconnectSockets(true);
  }
  res.json({ ok: true });
});

function deleteAccount(uid) {
  db.transaction(() => {
    db.prepare('DELETE FROM items WHERE user_id = ?').run(uid);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(uid);
    db.prepare('DELETE FROM posts WHERE user_id = ?').run(uid);
    db.prepare('UPDATE gifts SET listed = 0, price = NULL, worn = 0, pinned = 0 WHERE owner_id = ?').run(uid);
    db.prepare(`UPDATE users SET name = 'Удалённый аккаунт', username = ?, phone = ?, pass_hash = 'x:00', bio = '', badge = '',
      verified = 0, premium = 0, premium_until = 0, coins = 0, ton = 0, scam = 1, deleted = 1 WHERE id = ?`).run('deleted' + uid, 'del' + uid, uid);
  })();
  io.in('user:' + uid).disconnectSockets(true);
}
const isOwner = uid => !!db.prepare('SELECT 1 FROM users WHERE id = ? AND phone = ?').get(uid, OWNER_PHONE);
app.get('/api/admin/users', admin, (req, res) => res.json(db.prepare('SELECT * FROM users ORDER BY id').all().map(u => userView(u, true))));
app.post('/api/admin/starsall', admin, (req, res) => {
  const n = Math.floor(Number(req.body.amount));
  if (!(n > 0 && n <= 10000000)) return res.status(400).json({ error: 'От 1 до 10 000 000' });
  db.transaction(() => db.prepare('SELECT id FROM users WHERE deleted = 0').all().forEach(u => wallet.move(u.id, 'stars', n, 'admin', 'Начисление всем')))();
  res.json({ ok: true });
});
app.post('/api/admin/scam', admin, (req, res) => {
  db.prepare('UPDATE users SET scam = ? WHERE id = ?').run(req.body.on ? 1 : 0, Number(req.body.userId));
  res.json({ ok: true });
});
app.post('/api/admin/delete', admin, (req, res) => {
  const uid = Number(req.body.userId);
  if (isOwner(uid)) return res.status(403).json({ error: 'Владельца удалить нельзя' });
  deleteAccount(uid);
  res.json({ ok: true });
});
app.post('/api/account/delete', auth, (req, res) => {
  if (isOwner(req.user.id)) return res.status(403).json({ error: 'Владельца удалить нельзя' });
  deleteAccount(req.user.id);
  res.json({ ok: true });
});

app.post('/api/admin/status', admin, (req, res) => {
  const uid = Number(req.body.userId);
  if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(uid)) return res.status(404).json({ error: 'Нет пользователя' });
  db.prepare('UPDATE users SET verified = ?, premium = ?, premium_until = CASE WHEN ? = premium THEN premium_until ELSE 0 END WHERE id = ?')
    .run(req.body.verified ? 1 : 0, req.body.premium ? 1 : 0, req.body.premium ? 1 : 0, uid);
  res.json({ ok: true });
});

app.post('/api/admin/badge', admin, (req, res) => {
  db.prepare('UPDATE users SET badge = ? WHERE id = ?')
    .run(String(req.body.badge || '').slice(0, 300), Number(req.body.userId));
  res.json({ ok: true });
});

// ---------- публикации, группы и каналы ----------
db.exec('CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, img TEXT NOT NULL, caption TEXT NOT NULL, created INTEGER NOT NULL)');
for (const c of ["about TEXT NOT NULL DEFAULT ''", "photo TEXT NOT NULL DEFAULT ''", "link TEXT NOT NULL DEFAULT ''", 'pub INTEGER NOT NULL DEFAULT 1']) {
  try { db.exec('ALTER TABLE chats ADD COLUMN ' + c); } catch (e) { /* уже есть */ }
}
const PIC_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/;
app.get('/api/posts', auth, (req, res) => res.json(db.prepare('SELECT id, img, caption FROM posts WHERE user_id = ? ORDER BY id DESC').all(Number(req.query.user) || req.user.id)));
app.post('/api/posts', auth, (req, res) => {
  if (!PIC_RE.test(req.body.img)) return res.status(400).json({ error: 'Нужно фото' });
  db.prepare('INSERT INTO posts(user_id, img, caption, created) VALUES(?,?,?,?)').run(req.user.id, req.body.img, String(req.body.caption || '').slice(0, 200), Date.now());
  res.json({ ok: true });
});
app.post('/api/posts/delete', auth, (req, res) => {
  db.prepare('DELETE FROM posts WHERE id = ? AND user_id = ?').run(Number(req.body.id), req.user.id);
  res.json({ ok: true });
});
const addMembers = (cid, ids) => (Array.isArray(ids) ? ids.slice(0, 200) : []).forEach(id =>
  db.prepare('INSERT OR IGNORE INTO members(chat_id, user_id) SELECT ?, id FROM users WHERE id = ? AND deleted = 0').run(cid, Number(id)));
function saveRoom(req, res, room) {
  const b = req.body || {};
  const title = String(b.title ?? room.title).trim().slice(0, 64);
  const pub = (b.pub ?? room.pub) ? 1 : 0;
  const link = pub ? String(b.link ?? room.link) : '';
  if (!title) return res.status(400).json({ error: 'Введите название' });
  if (link && !USERNAME_RE.test(link)) return res.status(400).json({ error: 'Ссылка: от 5 символов, латиница, цифры и _' });
  if (link && (usernameTaken(link) || db.prepare('SELECT 1 FROM chats WHERE lower(link) = lower(?) AND id <> ?').get(link, room.id || 0))) return res.status(409).json({ error: 'Ссылка занята' });
  const photo = PIC_RE.test(b.photo) ? b.photo : room.photo;
  let id = room.id;
  if (!id) {
    if (room.kind === 'channel' && !req.user.is_admin && db.prepare("SELECT COUNT(*) AS n FROM chats WHERE kind = 'channel' AND owner_id = ?").get(req.user.id).n >= MAX_CHANNELS_PER_USER) return res.status(403).json({ error: 'Лимит каналов: ' + MAX_CHANNELS_PER_USER });
    id = db.prepare('INSERT INTO chats(title, kind, owner_id) VALUES(?,?,?)').run(title, room.kind, req.user.id).lastInsertRowid;
    addMembers(id, [req.user.id, ...(b.members || [])]);
    db.prepare('INSERT INTO messages(chat_id, user_id, text, created) VALUES(?,?,?,?)').run(id, req.user.id, '\u0001' + (room.kind === 'channel' ? 'Канал создан' : 'Группа создана'), Date.now());
  }
  db.prepare('UPDATE chats SET title = ?, about = ?, photo = ?, pub = ?, link = ? WHERE id = ?').run(title, String(b.about ?? room.about).slice(0, 255), photo, pub, link, id);
  addMembers(id, b.add);
  res.json({ id });
}
const roomById = id => db.prepare("SELECT * FROM chats WHERE id = ? AND kind IN ('group','channel')").get(Number(id));
app.post('/api/rooms', auth, (req, res) => saveRoom(req, res, { kind: req.body.kind === 'channel' ? 'channel' : 'group', title: '', about: '', photo: '', link: '', pub: 0 }));
app.get('/api/rooms/:id', auth, (req, res) => {
  const r = roomById(req.params.id);
  if (!r || !isMember(r.id, req.user.id)) return res.status(404).json({ error: 'Не найдено' });
  const members = db.prepare('SELECT u.* FROM members m JOIN users u ON u.id = m.user_id WHERE m.chat_id = ? ORDER BY u.id <> ?, u.id LIMIT 200').all(r.id, r.owner_id || 0);
  const owner = r.owner_id === req.user.id;
  res.json({ title: r.title, about: r.about, photo: r.photo, pub: r.pub, link: r.link, owner, members: (r.kind === 'channel' && !owner ? [] : members).map(u => userView(u, false)) });
});
app.post('/api/rooms/:id', auth, (req, res) => {
  const r = roomById(req.params.id);
  if (!r || r.owner_id !== req.user.id) return res.status(403).json({ error: 'Только для владельца' });
  saveRoom(req, res, r);
});
app.post('/api/rooms/:id/leave', auth, (req, res) => {
  const r = roomById(req.params.id);
  if (!r) return res.status(404).json({ error: 'Не найдено' });
  if (global.kgPublicChat === r.id) return res.status(400).json({ error: 'Это общий чат KataGram, из него нельзя выйти' });
  if (r.owner_id === req.user.id) db.prepare('DELETE FROM chats WHERE id = ?').run(r.id);
  else db.prepare('DELETE FROM members WHERE chat_id = ? AND user_id = ?').run(r.id, req.user.id);
  res.json({ ok: true });
});

// ---------- комментарии в каналах и канал в профиле ----------
db.exec('CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY AUTOINCREMENT, msg_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, text TEXT NOT NULL, created INTEGER NOT NULL)');
try { db.exec('ALTER TABLE users ADD COLUMN channel_id INTEGER'); } catch (e) { /* уже есть */ }
function channelPost(req, res) {
  const m = db.prepare("SELECT m.id, m.chat_id FROM messages m JOIN chats c ON c.id = m.chat_id WHERE m.id = ? AND c.kind = 'channel'").get(Number(req.params.id));
  if (!m || !isMember(m.chat_id, req.user.id)) { res.status(404).json({ error: 'Пост не найден' }); return null; }
  return m;
}
const commentList = id => db.prepare('SELECT c.text, c.created, c.user_id, u.name FROM comments c JOIN users u ON u.id = c.user_id WHERE c.msg_id = ? ORDER BY c.id').all(id);
// ---------- партнерская программа: видео за звёзды, проверяет админ ----------
db.exec("CREATE TABLE IF NOT EXISTS partner_videos(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, url TEXT NOT NULL, views INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', stars INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL)");
db.exec('CREATE TABLE IF NOT EXISTS partner_weeks(week TEXT PRIMARY KEY, winners TEXT NOT NULL)');
for (const sql of ["ALTER TABLE partner_videos ADD COLUMN gained INTEGER NOT NULL DEFAULT 0", "ALTER TABLE partner_videos ADD COLUMN week TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE users ADD COLUMN pr_seen INTEGER', "ALTER TABLE users ADD COLUMN pr_hide TEXT NOT NULL DEFAULT ''"]) {
  try { db.exec(sql); } catch (e) { /* уже есть */ }
}
const PARTNER_TIERS = [[100, 1000], [500, 7500], [1000, 12500], [5000, 27500], [10000, 45000], [100000, 100000]];
const PARTNER_REASONS = { low: 'Мало просмотров', wrong: 'Видео не про KataGram', fake: 'Накрутка просмотров', link: 'Ссылка не открывается' };
const PARTNER_PRIZES = ['toy', 'cigar', 'tree'];   // подарки за 1, 2 и 3 место недели

// уведомления приходят обычным сообщением от «KataGram Партнер»
function partnerBot() {
  const u = db.prepare("SELECT id FROM users WHERE phone = 'partnerbot'").get();
  if (u) return u.id;
  return Number(db.prepare("INSERT INTO users(phone, name, username, pass_hash, created) VALUES('partnerbot', 'KataGram Партнер', ?, '-', ?)")
    .run(makeUsername('partner'), Date.now()).lastInsertRowid);
}
function partnerNote(uid, text) {
  try {
    const bot = partnerBot();
    let chat = db.prepare("SELECT c.id FROM chats c JOIN members a ON a.chat_id = c.id AND a.user_id = ? JOIN members b ON b.chat_id = c.id AND b.user_id = ? WHERE c.kind = 'private' LIMIT 1").get(bot, uid);
    if (!chat) {
      chat = { id: Number(db.prepare("INSERT INTO chats(title, kind) VALUES('', 'private')").run().lastInsertRowid) };
      db.prepare('INSERT INTO members(chat_id, user_id) VALUES(?,?),(?,?)').run(chat.id, bot, chat.id, uid);
    }
    const id = db.prepare('INSERT INTO messages(chat_id, user_id, text, created) VALUES(?,?,?,?)').run(chat.id, bot, text, Date.now()).lastInsertRowid;
    io.to('user:' + uid).emit('message', wallet.msgView(Number(id)));
  } catch (e) { console.error('partner note:', e.message); }
}

// одна и та же ссылка с разными метками считается одним видео
function partnerUrl(v) {
  try {
    const u = new URL(String(v || '').trim());
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null;
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|si$|feature$|igsh|_r$|_t$|is_from_webapp|sender_device)/i.test(k)) u.searchParams.delete(k);
    u.protocol = 'https:'; u.hash = ''; u.hostname = u.hostname.replace(/^(www|m)\./, '');
    if (u.hostname === 'youtu.be') return 'https://youtube.com/watch?v=' + u.pathname.slice(1).replace(/\/$/, '');
    const s = u.toString().replace(/\/$/, '');
    return s.length <= 400 ? s : null;
  } catch (e) { return null; }
}
// сколько за это видео уже выплачено и какая ступень подтверждена
function partnerPaid(url) {
  const stars = db.prepare("SELECT COALESCE(SUM(stars), 0) AS n FROM partner_videos WHERE url = ? AND status = 'approved'").get(url).n;
  const top = PARTNER_TIERS.filter(t => t[1] <= stars).pop();
  return { stars, views: top ? top[0] : 0 };
}

// неделя начинается в понедельник по Москве
function weekOf(t) {
  const d = new Date(t + 3 * 3600e3);
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
  return d.toISOString().slice(0, 10);
}
function partnerTop(week, limit) {
  return db.prepare(`SELECT u.id, u.name, u.username, SUM(p.gained) AS views, SUM(p.stars) AS stars FROM partner_videos p JOIN users u ON u.id = p.user_id
    WHERE p.status = 'approved' AND p.week = ? AND u.is_admin = 0 AND u.banned = 0 GROUP BY u.id ORDER BY views DESC, stars DESC, u.id LIMIT ?`).all(week, limit);
}
// за прошедшие недели первые три получают по подарку, один раз
function partnerAward() {
  const weeks = db.prepare("SELECT DISTINCT week FROM partner_videos WHERE status = 'approved' AND week != '' AND week < ? AND week NOT IN (SELECT week FROM partner_weeks) ORDER BY week").all(weekOf(Date.now()));
  for (const { week } of weeks) {
    const winners = partnerTop(week, 3).map((w, i) => ({ id: w.id, name: w.name, base: soldOut(PARTNER_PRIZES[i]) ? 'tree' : PARTNER_PRIZES[i] }));
    db.transaction(() => {
      db.prepare('INSERT INTO partner_weeks(week, winners) VALUES(?, ?)').run(week, JSON.stringify(winners));
      for (const w of winners) db.prepare('INSERT INTO gifts(owner_id, base, nft, serial, created) VALUES(?, ?, 0, NULL, ?)').run(w.id, w.base, Date.now());
    })();
    winners.forEach((w, i) => partnerNote(w.id, '🏆 Вы заняли ' + (i + 1) + ' место в топе партнеров за неделю. Подарок «' + BASES[w.base].name + '» уже в вашем профиле.'));
  }
}
const partnerAwardSafe = () => { try { partnerAward(); } catch (e) { console.error('partner award:', e.message); } };
setTimeout(partnerAwardSafe, 10000);
setInterval(partnerAwardSafe, 3600e3).unref();

app.get('/api/partner', auth, (req, res) => res.json(db.prepare('SELECT * FROM partner_videos WHERE user_id = ? ORDER BY id DESC LIMIT 30').all(req.user.id)));
app.post('/api/partner', auth, (req, res) => {
  const url = partnerUrl(req.body && req.body.url), views = Math.floor(Number(req.body && req.body.views));
  if (!url) return res.status(400).json({ error: 'Укажите ссылку на видео' });
  if (!(views >= PARTNER_TIERS[0][0] && views <= 1e10)) return res.status(400).json({ error: 'Нужно минимум 100 просмотров' });
  if (db.prepare("SELECT 1 FROM partner_videos WHERE url = ? AND status != 'rejected' AND user_id != ?").get(url, req.user.id)) return res.status(409).json({ error: 'Это видео уже отправлял другой человек' });
  if (db.prepare("SELECT 1 FROM partner_videos WHERE url = ? AND status = 'pending'").get(url)) return res.status(409).json({ error: 'Это видео уже на проверке' });
  const paid = partnerPaid(url);
  const next = PARTNER_TIERS.find(t => t[1] > paid.stars);
  if (paid.stars && !(next && views >= next[0])) return res.status(409).json({ error: next ? 'Доплата будет от ' + next[0] + ' просмотров' : 'За это видео уже получена максимальная награда' });
  if (db.prepare("SELECT COUNT(*) AS n FROM partner_videos WHERE user_id = ? AND status = 'pending'").get(req.user.id).n >= 5) return res.status(429).json({ error: 'У вас уже 5 заявок на проверке' });
  db.prepare('INSERT INTO partner_videos(user_id, url, views, created) VALUES(?, ?, ?, ?)').run(req.user.id, url, views, Date.now());
  for (const a of db.prepare('SELECT id FROM users WHERE is_admin = 1 AND deleted = 0').all())
    partnerNote(a.id, '📥 Новая заявка партнера от ' + req.user.name + ': ' + url + ' (' + views + ' просмотров). Проверьте в админ-панели.');
  res.json({ ok: true });
});
app.get('/api/partner/top', auth, (req, res) => {
  partnerAwardSafe();
  const last = db.prepare('SELECT winners FROM partner_weeks ORDER BY week DESC LIMIT 1').get();
  res.json({ top: partnerTop(weekOf(Date.now()), 10), last: last ? JSON.parse(last.winners) : [], prizes: PARTNER_PRIZES.map(b => BASES[b].name) });
});
app.get('/api/admin/partner', admin, (req, res) => res.json(db.prepare("SELECT p.*, u.name, u.username FROM partner_videos p JOIN users u ON u.id = p.user_id WHERE p.status = 'pending' ORDER BY p.id LIMIT 100").all()
  .map(r => Object.assign(r, { paid: partnerPaid(r.url).stars }))));
app.post('/api/admin/partner/review', admin, (req, res) => {
  const b = req.body || {}, row = db.prepare('SELECT * FROM partner_videos WHERE id = ?').get(Number(b.id));
  if (!row || row.status !== 'pending') return res.status(409).json({ error: 'Заявка уже обработана' });
  if (b.reject) {
    const note = PARTNER_REASONS[b.reject];
    if (!note) return res.status(400).json({ error: 'Выберите причину' });
    db.prepare("UPDATE partner_videos SET status = 'rejected', note = ? WHERE id = ? AND status = 'pending'").run(note, row.id);
    partnerNote(row.user_id, '❌ Видео ' + row.url + ' отклонено. Причина: ' + note + '.');
    return res.json({ ok: true });
  }
  const tier = PARTNER_TIERS[b.tier], paid = partnerPaid(row.url);
  if (!tier || tier[1] <= paid.stars) return res.status(400).json({ error: 'Эта ступень уже оплачена' });
  const stars = tier[1] - paid.stars;
  db.transaction(() => {
    const r = db.prepare("UPDATE partner_videos SET status = 'approved', stars = ?, gained = ?, week = ? WHERE id = ? AND status = 'pending'")
      .run(stars, tier[0] - paid.views, weekOf(Date.now()), row.id);
    if (r.changes) wallet.move(row.user_id, 'stars', stars, 'admin', 'Партнерская программа');
  })();
  partnerNote(row.user_id, '✅ Видео ' + row.url + ' одобрено. Начислено ' + stars + ' звёзд.');
  res.json({ ok: true });
});

// настоящий статус «в сети» / «был(а) в …» с учётом настройки «Был(а) в сети»
app.post('/api/presence', auth, (req, res) => {
  const b = req.body || {};
  const mode = b.mode === 'Никто' ? 'all' : b.mode === 'Контакты' ? 'contacts' : '';
  db.prepare('UPDATE users SET pr_hide = ?, pr_seen = ? WHERE id = ?').run(mode, Date.now(), req.user.id);
  const out = {};
  for (const id of (Array.isArray(b.ids) ? b.ids.slice(0, 200) : []).map(Number)) {
    const u = db.prepare('SELECT pr_seen, pr_hide FROM users WHERE id = ?').get(id);
    if (!u || u.pr_hide === 'all') continue;
    if (u.pr_hide === 'contacts' && !db.prepare("SELECT 1 FROM chats c JOIN members a ON a.chat_id = c.id AND a.user_id = ? JOIN members m ON m.chat_id = c.id AND m.user_id = ? WHERE c.kind = 'private'").get(id, req.user.id)) continue;
    out[id] = { online: io.sockets.adapter.rooms.has('user:' + id), lastSeen: u.pr_seen || null };
  }
  res.json(out);
});
function partnerSeen(socket) {
  const touch = () => { try { db.prepare('UPDATE users SET pr_seen = ? WHERE id = ?').run(Date.now(), socket.user.id); } catch (e) { console.error(e.message); } };
  touch();
  socket.on('disconnect', touch);
}

// ---------- реферальные коды: награда за время в приложении ----------
const REF_CODES = { missed: 'VIP', ilia: 'ilia' };   // код -> @юзернейм автора
const REF_USER = 1111, REF_AUTHOR = 2000, REF_HOURLY = 500;
db.exec('CREATE TABLE IF NOT EXISTS ref_uses(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, code TEXT NOT NULL, owner_id INTEGER NOT NULL, seconds INTEGER NOT NULL DEFAULT 0, hours INTEGER NOT NULL DEFAULT 0, ping INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)');
function refState(uid) {
  const mine = db.prepare('SELECT code, seconds, hours FROM ref_uses WHERE user_id = ?').get(uid) || null;
  const a = db.prepare('SELECT COUNT(*) AS users, COALESCE(SUM(hours), 0) AS hours, COALESCE(SUM(CASE WHEN hours > 0 THEN ? + (hours - 1) * ? ELSE 0 END), 0) AS stars FROM ref_uses WHERE owner_id = ?').get(REF_AUTHOR, REF_HOURLY, uid);
  return { mine, author: a.users ? a : null, user: REF_USER, first: REF_AUTHOR, hourly: REF_HOURLY };
}
app.get('/api/ref', auth, (req, res) => res.json(refState(req.user.id)));
app.post('/api/ref/code', auth, (req, res) => {
  const code = String((req.body && req.body.code) || '').trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(REF_CODES, code)) return res.status(404).json({ error: 'Такого кода нет' });
  if (db.prepare('SELECT 1 FROM ref_uses WHERE user_id = ?').get(req.user.id)) return res.status(409).json({ error: 'Вы уже вводили реферальный код' });
  const owner = findByUsername(REF_CODES[code]);
  if (!owner || owner.deleted || owner.banned) return res.status(400).json({ error: 'Автор кода @' + REF_CODES[code] + ' пока не найден' });
  if (owner.id === req.user.id) return res.status(400).json({ error: 'Свой код ввести нельзя' });
  db.prepare('INSERT INTO ref_uses(user_id, code, owner_id, ping, created) VALUES(?, ?, ?, ?, ?)').run(req.user.id, code, owner.id, Date.now(), Date.now());
  res.json(refState(req.user.id));
});
// приложение присылает сигнал, пока оно открыто на экране; время считает сервер
app.post('/api/ref/ping', auth, (req, res) => {
  const r = db.prepare('SELECT * FROM ref_uses WHERE user_id = ?').get(req.user.id);
  if (!r) return res.json({ paid: 0 });
  const now = Date.now(), gap = Math.floor((now - r.ping) / 1000);
  // пауза дольше 90 секунд значит, что приложение было закрыто: она не засчитывается
  const seconds = r.seconds + (gap > 0 && gap <= 90 ? gap : 0);
  const hours = Math.floor(seconds / 3600);
  let paid = 0;
  db.transaction(() => {
    db.prepare('UPDATE ref_uses SET seconds = ?, ping = ?, hours = ? WHERE user_id = ?').run(seconds, now, hours, req.user.id);
    for (let h = r.hours + 1; h <= hours; h++) {
      if (h === 1) {
        wallet.move(req.user.id, 'stars', REF_USER, 'admin', 'Реферальный код ' + r.code);
        paid = REF_USER;
      }
      wallet.move(r.owner_id, 'stars', h === 1 ? REF_AUTHOR : REF_HOURLY, 'admin', 'Реферал: ' + req.user.name);
    }
  })();
  if (r.hours === 0 && hours > 0) {
    partnerNote(req.user.id, '🎁 Вы провели в KataGram час. Начислено ' + REF_USER + ' звёзд по коду ' + r.code + '.');
    partnerNote(r.owner_id, '🎉 ' + req.user.name + ' провёл час с вашим кодом ' + r.code + '. Начислено ' + REF_AUTHOR + ' звёзд, дальше по ' + REF_HOURLY + ' за каждый час.');
  }
  res.json({ paid });
});

// сколько участников группы сейчас в сети (только число)
app.get('/api/rooms/:id/online', auth, (req, res) => {
  const id = Number(req.params.id);
  if (!isMember(id, req.user.id)) return res.status(403).json({ error: 'Нет доступа' });
  res.json({ online: db.prepare('SELECT user_id FROM members WHERE chat_id = ?').all(id).filter(m => io.sockets.adapter.rooms.has('user:' + m.user_id)).length });
});

// ---------- видео в чатах ----------
const MEDIA_DIR = path.join(path.dirname(DB_PATH), 'media');
require('fs').mkdirSync(MEDIA_DIR, { recursive: true });
app.use('/media', express.static(MEDIA_DIR, { setHeaders: r => r.set('X-Content-Type-Options', 'nosniff') }));
app.post('/api/video', auth, (req, res, next) => tooFast(req.user.id) ? res.status(429).json({ error: 'Слишком часто' }) : next(),
  express.raw({ type: () => true, limit: '20mb' }), (req, res) => {
  const b = req.body;
  const ext = !Buffer.isBuffer(b) || b.length < 12 ? null : b.toString('latin1', 4, 8) === 'ftyp' ? 'mp4' : b.readUInt32BE(0) === 0x1a45dfa3 ? 'webm' : null;
  if (!ext) return res.status(400).json({ error: 'Подходят только видео MP4, MOV или WebM' });
  const name = require('crypto').randomBytes(16).toString('hex') + '.' + ext;
  require('fs').writeFileSync(path.join(MEDIA_DIR, name), b);
  res.json({ url: '/media/' + name });
});

// ---------- свои стикеры и эмодзи ----------
const PNG_RE = /^data:image\/png;base64,[A-Za-z0-9+\/]+=*$/;
app.get('/api/stickers', auth, (req, res) => res.json(db.prepare('SELECT id, kind, img, nick FROM stickers WHERE user_id = ? ORDER BY id DESC').all(req.user.id)));
app.post('/api/stickers', auth, (req, res) => {
  const { img, kind } = req.body || {};
  if (!['sticker', 'emoji'].includes(kind) || typeof img !== 'string' || img.length > 400000 || !PNG_RE.test(img)) return res.status(400).json({ error: 'Не подходит картинка' });
  if (db.prepare('SELECT COUNT(*) AS n FROM stickers WHERE user_id = ?').get(req.user.id).n >= 40) return res.status(400).json({ error: 'Не больше 40 штук' });
  db.prepare('INSERT INTO stickers(user_id, kind, img) VALUES(?,?,?)').run(req.user.id, kind, img);
  res.json({ ok: true });
});
app.post('/api/stickers/:id/delete', auth, (req, res) => { db.prepare('DELETE FROM stickers WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id); res.json({ ok: true }); });
app.post('/api/profile/emoji', auth, (req, res) => {
  db.transaction(() => {
    db.prepare('UPDATE stickers SET nick = 0 WHERE user_id = ?').run(req.user.id);
    db.prepare("UPDATE stickers SET nick = 1 WHERE id = ? AND user_id = ? AND kind = 'emoji'").run(Number(req.body.id), req.user.id);
  })();
  res.json({ ok: true });
});

// ---------- платные реакции и звёзды канала (виртуальные) ----------
for (const c of ['stars INTEGER NOT NULL DEFAULT 0', 'paid INTEGER NOT NULL DEFAULT 1']) { try { db.exec('ALTER TABLE chats ADD COLUMN ' + c); } catch (e) { /* уже есть */ } }
db.exec('CREATE TABLE IF NOT EXISTS post_stars(msg_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, amount INTEGER NOT NULL)');
app.get('/api/rooms/:id/stars', auth, (req, res) => {
  const r = roomById(req.params.id);
  if (!r || !isMember(r.id, req.user.id)) return res.status(404).json({ error: 'Не найдено' });
  const posts = {};
  for (const x of db.prepare('SELECT s.msg_id AS id, SUM(s.amount) AS n FROM post_stars s JOIN messages m ON m.id = s.msg_id WHERE m.chat_id = ? GROUP BY s.msg_id').all(r.id)) posts[x.id] = x.n;
  res.json({ paid: !!r.paid, balance: r.owner_id === req.user.id ? r.stars : null, posts });
});
app.post('/api/posts/:id/star', auth, (req, res) => {
  const m = channelPost(req, res); if (!m) return;
  const n = Number(req.body.amount), r = roomById(m.chat_id);
  if (!r.paid) return res.status(400).json({ error: 'Платные реакции выключены' });
  if (!Number.isInteger(n) || n < 1 || n > 1000000) return res.status(400).json({ error: 'От 1 до 1 000 000 звёзд' });
  if (n > 499000 && !req.user.verified) return res.status(403).json({ error: 'Получите верификацию, чтобы ставить больше 499 000 ★. Напишите @owner' });
  try {
    db.transaction(() => {
      wallet.move(req.user.id, 'stars', -n, 'purchase', 'Платная реакция', r.title);
      db.prepare('UPDATE chats SET stars = stars + ? WHERE id = ?').run(n, r.id);
      db.prepare('INSERT INTO post_stars(msg_id, user_id, amount) VALUES(?,?,?)').run(m.id, req.user.id, n);
    })();
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/rooms/:id/paid', auth, (req, res) => {
  const r = roomById(req.params.id);
  if (!r || r.owner_id !== req.user.id) return res.status(403).json({ error: 'Только для владельца' });
  db.prepare('UPDATE chats SET paid = ? WHERE id = ?').run(req.body.on ? 1 : 0, r.id);
  res.json({ ok: true });
});
app.post('/api/rooms/:id/withdraw', auth, (req, res) => {
  const r = roomById(req.params.id);
  if (!r || r.owner_id !== req.user.id) return res.status(403).json({ error: 'Только для владельца' });
  if (r.stars < 1) return res.status(400).json({ error: 'На балансе канала нет звёзд' });
  db.transaction(() => {
    wallet.move(req.user.id, 'stars', r.stars, 'sale', 'Вывод с канала', r.title);
    db.prepare('UPDATE chats SET stars = 0 WHERE id = ?').run(r.id);
  })();
  res.json({ ok: true, stars: r.stars });
});

app.get('/api/posts/:id/comments', auth, (req, res) => {
  const m = channelPost(req, res); if (m) res.json(commentList(m.id));
});
app.post('/api/posts/:id/comments', auth, (req, res) => {
  const m = channelPost(req, res); if (!m) return;
  const text = String(req.body.text || '').trim().slice(0, 1000);
  if (!text) return res.status(400).json({ error: 'Пустой комментарий' });
  if (tooFast(req.user.id)) return res.status(429).json({ error: 'Слишком часто' });
  db.prepare('INSERT INTO comments(msg_id, user_id, text, created) VALUES(?,?,?,?)').run(m.id, req.user.id, text, Date.now());
  res.json(commentList(m.id));
});
app.post('/api/profile/channel', auth, (req, res) => {
  const id = Number(req.body.chatId) || null;
  if (id && !db.prepare("SELECT 1 FROM chats WHERE id = ? AND kind = 'channel' AND pub = 1 AND owner_id = ?").get(id, req.user.id)) return res.status(400).json({ error: 'Можно добавить только свой публичный канал' });
  db.prepare('UPDATE users SET channel_id = ? WHERE id = ?').run(id, req.user.id);
  res.json({ ok: true });
});

// ---------- набор DUROV и промокоды ----------
db.exec('CREATE TABLE IF NOT EXISTS promos(code TEXT PRIMARY KEY, stars INTEGER NOT NULL, uses INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0)');
db.exec('CREATE TABLE IF NOT EXISTS promo_uses(code TEXT NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY(code, user_id))');
const DUROV_SET = ['d_glasses', 'd_cap', 'd_figure', 'd_coat', 'd_boots'];
const DUROV_PRICE = 41000;
app.post('/api/sets/durov/buy', auth, (req, res) => {
  const me = db.prepare('SELECT coins FROM users WHERE id = ?').get(req.user.id);
  if (me.coins < DUROV_PRICE) return res.status(400).json({ error: 'Недостаточно звёзд' });
  db.transaction(() => {
    wallet.log(req.user.id, 'stars', -DUROV_PRICE, 'purchase', 'Набор DUROV');
    db.prepare('UPDATE users SET coins = coins - ? WHERE id = ?').run(DUROV_PRICE, req.user.id);
    for (const base of DUROV_SET) db.prepare('INSERT INTO gifts(owner_id, base, nft, serial, created) VALUES(?, ?, 1, ?, ?)').run(req.user.id, base, nextSerial(base), Date.now());
  })();
  res.json({ ok: true });
});
const promoCode = v => String(v || '').trim().toUpperCase().slice(0, 32);
app.post('/api/promo', auth, (req, res) => {
  if (tooFast(req.user.id)) return res.status(429).json({ error: 'Слишком часто' });
  const code = promoCode(req.body.code);
  const p = db.prepare('SELECT * FROM promos WHERE code = ?').get(code);
  if (!p) return res.status(404).json({ error: 'Такого промокода нет' });
  if (db.prepare('SELECT 1 FROM promo_uses WHERE code = ? AND user_id = ?').get(code, req.user.id)) return res.status(400).json({ error: 'Вы уже вводили этот промокод' });
  if (p.used >= p.uses) return res.status(400).json({ error: 'Промокод закончился' });
  db.transaction(() => {
    db.prepare('INSERT INTO promo_uses(code, user_id) VALUES(?,?)').run(code, req.user.id);
    db.prepare('UPDATE promos SET used = used + 1 WHERE code = ?').run(code);
    wallet.move(req.user.id, 'stars', p.stars, 'admin', 'Промокод ' + code);
  })();
  res.json({ stars: p.stars });
});
app.get('/api/admin/promos', admin, (req, res) => res.json(db.prepare('SELECT * FROM promos ORDER BY rowid DESC').all()));
app.post('/api/admin/promo', admin, (req, res) => {
  const code = promoCode(req.body.code), stars = Math.floor(Number(req.body.stars)), uses = Math.floor(Number(req.body.uses));
  if (!/^[A-ZА-ЯЁ0-9_-]{3,32}$/.test(code)) return res.status(400).json({ error: 'Код: от 3 символов, буквы и цифры' });
  if (!(stars > 0 && stars <= 1e9 && uses > 0 && uses <= 1e6)) return res.status(400).json({ error: 'Укажите звёзды и число активаций' });
  if (db.prepare('SELECT 1 FROM promos WHERE code = ?').get(code)) return res.status(409).json({ error: 'Такой код уже есть' });
  db.prepare('INSERT INTO promos(code, stars, uses) VALUES(?,?,?)').run(code, stars, uses);
  res.json({ ok: true });
});
app.post('/api/admin/promo/delete', admin, (req, res) => {
  const code = promoCode(req.body.code);
  db.prepare('DELETE FROM promos WHERE code = ?').run(code);
  db.prepare('DELETE FROM promo_uses WHERE code = ?').run(code);
  res.json({ ok: true });
});

// ---------- окно улучшения и адвент-календарь (даты по Омску, UTC+6) ----------
const localDay = () => new Date(Date.now() + 6 * 3600000).toISOString().slice(0, 10);
function dogWindow() { const d = localDay(); return d >= '2026-12-22' && d <= '2026-12-27'; }
const ADVENT = [[22, 100], [23, 150], [24, 200], [25, 250, 'arm'], [26, 200], [27, 250], [28, 300], [29, 350], [30, 400], [31, 1000, 'd_cap']]
  .map(([d, stars, nft]) => ({ day: '2026-12-' + d, stars, nft: nft || null }));
db.exec('CREATE TABLE IF NOT EXISTS advent_claims(user_id INTEGER NOT NULL, day TEXT NOT NULL, PRIMARY KEY(user_id, day))');
app.get('/api/advent', auth, (req, res) => {
  const claimed = db.prepare('SELECT day FROM advent_claims WHERE user_id = ?').all(req.user.id).map(r => r.day);
  res.json({ today: localDay(), premium: !!req.user.premium, claimed, days: ADVENT });
});
app.post('/api/advent/claim', auth, (req, res) => {
  const a = ADVENT.find(x => x.day === localDay());
  if (!a) return res.status(400).json({ error: 'Сегодня в календаре нет подарка' });
  if (db.prepare('SELECT 1 FROM advent_claims WHERE user_id = ? AND day = ?').get(req.user.id, a.day)) return res.status(400).json({ error: 'Сегодня вы уже открыли окошко' });
  const x = req.user.premium ? 2 : 1;
  db.transaction(() => {
    db.prepare('INSERT INTO advent_claims(user_id, day) VALUES(?,?)').run(req.user.id, a.day);
    wallet.move(req.user.id, 'stars', a.stars * x, 'admin', 'Адвент-календарь');
    for (let i = 0; a.nft && i < x && !soldOut(a.nft); i++) db.prepare('INSERT INTO gifts(owner_id, base, nft, serial, created) VALUES(?, ?, 1, ?, ?)').run(req.user.id, a.nft, nextSerial(a.nft), Date.now());
  })();
  res.json({ stars: a.stars * x, nft: a.nft ? BASES[a.nft].name : null, count: a.nft ? x : 0 });
});

// ---------- админ выпускает улучшения ----------
db.exec('CREATE TABLE IF NOT EXISTS upgrades(base TEXT PRIMARY KEY, open INTEGER NOT NULL, price INTEGER NOT NULL)');
function upState(base) {
  const b = BASES[base];
  if (!b || b.collect) return { open: false, price: 0 };
  const row = db.prepare('SELECT open, price FROM upgrades WHERE base = ?').get(base);
  if (row) return { open: !!row.open, price: b.upgrade };
  // пока админ не менял: Pepe открыт, Resistance Dog открыт 22–27 декабря, остальные закрыты
  return { open: base === 'pepe' || !!b.up || (base === 'dog' && dogWindow()), price: b.upgrade };
}
app.get('/api/admin/upgrades', admin, (req, res) => res.json(Object.keys(BASES).filter(k => !BASES[k].collect).map(base => ({ base, name: BASES[base].name, ...upState(base) }))));
app.post('/api/admin/upgrades', admin, (req, res) => {
  const base = baseOf(req.body.base), price = Math.floor(Number(req.body.price));
  if (!base || BASES[base].collect) return res.status(400).json({ error: 'Этот подарок нельзя улучшать' });
  if (!(price >= 0 && price <= 1e9)) return res.status(400).json({ error: 'Укажите цену' });
  db.prepare('INSERT OR REPLACE INTO upgrades(base, open, price) VALUES(?,?,?)').run(base, req.body.open ? 1 : 0, price);
  res.json({ ok: true });
});

// неизвестный адрес API и битый запрос: отвечаем JSON с понятным текстом, а не HTML-страницей
// коды из консоли Free: один любой код на аккаунт
db.exec('CREATE TABLE IF NOT EXISTS free_claims(user_id INTEGER PRIMARY KEY)');
try { db.exec('ALTER TABLE free_claims ADD COLUMN code TEXT'); } catch (e) { /* уже есть */ }
const FREE = [
  { code: 'Work:SnoopDog:free^gift', title: 'NFT Snoop Dogg', base: 'snoop' },
  { code: 'Work:500Stars', title: '500 ★', stars: 500 },
  { code: 'Work:snoopSigar:free-gift', title: 'NFT Snoop Cigar', base: 'cigar' },
  { code: 'plush:pepe:freeNFT', title: 'NFT Plush Pepe', base: 'pepe', limit: 10 }
];
const freeLeft = f => f.limit ? f.limit - db.prepare('SELECT COUNT(*) n FROM free_claims WHERE code = ?').get(f.code).n : null;
const freeUsed = uid => !!db.prepare('SELECT 1 FROM free_claims WHERE user_id = ?').get(uid);
app.get('/api/free', auth, (req, res) => res.json({ used: freeUsed(req.user.id), codes: FREE.map(f => ({ code: f.code, title: f.title, left: freeLeft(f) })) }));
app.post('/api/free', auth, (req, res) => {
  const cmd = String(req.body.cmd || '').trim().toLowerCase(), f = FREE.find(x => x.code.toLowerCase() === cmd);
  const fail = error => res.status(400).json({ error });
  if (!f) return fail('команда не найдена');
  if (freeUsed(req.user.id)) return fail('вы уже активировали код, доступен только один');
  if (f.limit && freeLeft(f) <= 0) return fail('активации этого кода закончились');
  const serial = f.base ? nextSerial(f.base) : null;
  if (f.base && serial == null) return fail('все NFT этой коллекции уже разобраны');
  db.transaction(() => {
    db.prepare('INSERT INTO free_claims(user_id, code) VALUES(?, ?)').run(req.user.id, f.code);
    if (f.base) db.prepare('INSERT INTO gifts(owner_id, base, nft, serial, created) VALUES(?, ?, 1, ?, ?)').run(req.user.id, f.base, serial, Date.now());
    else { db.prepare('UPDATE users SET coins = coins + ? WHERE id = ?').run(f.stars, req.user.id); wallet.log(req.user.id, 'stars', f.stars, 'topup', 'Код из Free'); }
  })();
  res.json({ text: f.base ? f.title + ' #' + serial : f.title });
});
const mrktRouter = express.Router();
app.use(mrktRouter);
// индексы: без них каждое открытие чата перебирает всю таблицу
for (const sql of ['messages(chat_id, id)', 'members(user_id)', 'comments(msg_id)', 'gifts(owner_id)', 'gifts(base, listed)']) {
  db.exec('CREATE INDEX IF NOT EXISTS ix_' + sql.replace(/\W+/g, '_') + ' ON ' + sql);
}
require('./offers')({ app, db, auth, wallet, giftView, tooFast });
// бесплатный Render засыпает без запросов: сервер сам себя будит раз в 10 минут
if (process.env.RENDER_EXTERNAL_URL) setInterval(() => fetch(process.env.RENDER_EXTERNAL_URL + '/manifest.json').catch(() => {}), 600000).unref();
require('./eggs')({ app, db, auth, BASES, nextSerial, soldOut, wallet });
require('./extra')({ app, db, auth, wallet, mediaDir: MEDIA_DIR });
require('./random')({ app, db, auth, wallet, taken: v => usernameTaken(v, 0) });
global.kgBot = require('./bots')(app, db, auth, u => usernameTaken(u, 0));
require('./ai')({ app, db, auth });
app.use('/api', (req, res) => res.status(404).json({ error: 'Такого адреса нет на сервере: ' + req.method + ' ' + req.path }));
app.use((err, req, res, next) => {
  const code = err.status || err.statusCode || 500;
  res.status(code).json({ error: code === 400 ? 'Сервер не смог прочитать запрос' : 'Ошибка сервера (' + code + ')' });
});

// сообщения
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

io.use((socket, next) => {
  const u = userFromToken(socket.handshake.auth && socket.handshake.auth.token);
  if (!u) return next(new Error('auth'));
  socket.user = u;
  next();
});

require('./ny')({ db, io, wallet });
io.on('connection', socket => {
  socket.join('user:' + socket.user.id);
  partnerSeen(socket);
  // сигналы голосовых звонков: сервер только пересылает их собеседнику
  socket.on('call', m => { if (m && Number(m.to) && ['offer', 'answer', 'ice', 'end'].includes(m.type)) io.to('user:' + Number(m.to)).emit('call', { from: socket.user.id, name: socket.user.name, type: m.type, data: m.data }); });
});
wallet.attach(io);
global.kgExtraAttach(io);

bootstrapAdmin();
fixUsernames();
bootstrapOwner();
const market = require('./market')({ app: mrktRouter, db, auth, wallet, taken: v => usernameTaken(v, 0), ownerPhone: OWNER_PHONE, BASES, priceOf, upState, nextSerial, soldOut, giftView });
const globalId = ensureGlobal();
db.prepare('UPDATE chats SET owner_id = (SELECT id FROM users WHERE phone = ?) WHERE id = ? AND owner_id IS NULL').run(OWNER_PHONE, globalId);
db.prepare('INSERT OR IGNORE INTO members(chat_id, user_id) SELECT ?, id FROM users WHERE phone = ?').run(globalId, OWNER_PHONE);
server.listen(PORT, () => console.log('KataGram сервер запущен на порту ' + PORT));
