'use strict';
// Web Push без внешних библиотек: VAPID (RFC 8292) и шифрование aes128gcm (RFC 8291).
const crypto = require('crypto');
const b64 = b => Buffer.from(b).toString('base64url');
const hkdf = (salt, ikm, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, len));

function newKeys() {
  const e = crypto.createECDH('prime256v1');
  e.generateKeys();
  return { pub: b64(e.getPublicKey()), priv: b64(e.getPrivateKey()) };
}
function encrypt(sub, payload) {
  const ua = Buffer.from(sub.p256dh, 'base64url'), auth = Buffer.from(sub.auth, 'base64url');
  const e = crypto.createECDH('prime256v1');
  const as = e.generateKeys();
  const ikm = hkdf(auth, e.computeSecret(ua), Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32);
  const salt = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-128-gcm', hkdf(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), hkdf(salt, ikm, 'Content-Encoding: nonce\0', 12));
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const head = Buffer.alloc(5);
  head.writeUInt32BE(4096, 0);
  head[4] = as.length;
  return Buffer.concat([salt, head, as, body]);
}
function vapid(endpoint, keys, subject) {
  const pub = Buffer.from(keys.pub, 'base64url');
  const key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: keys.priv, x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) } });
  const data = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' +
    b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: subject }));
  const sig = crypto.sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${data}.${b64(sig)}, k=${keys.pub}`;
}
// принимаем адреса только настоящих push-служб, чтобы сервер нельзя было заставить ходить куда угодно
function allowed(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(u.hostname);
  } catch (e) { return false; }
}
async function send(sub, data, keys) {
  const r = await fetch(sub.endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { TTL: '86400', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: vapid(sub.endpoint, keys, 'mailto:admin@katagram.app') },
    body: encrypt(sub, JSON.stringify(data)),
  });
  return r.status;
}
module.exports = { newKeys, encrypt, vapid, allowed, send };
