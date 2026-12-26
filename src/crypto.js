'use strict';
const crypto = require('node:crypto');
const b64u = (b) => Buffer.from(b).toString('base64url');
const unb64u = (s) => Buffer.from(String(s), 'base64url');
function newSecret() { return b64u(crypto.randomBytes(32)); }
function pairingCode() { return String(crypto.randomInt(0, 1000000)).padStart(6, '0'); }
function roomId() { return b64u(crypto.randomBytes(12)); }
function hash(s) { return crypto.createHash('sha256').update(String(s)).digest('hex'); }
function timingSafeEqualStr(a, b) {
  const x = Buffer.from(hash(a)), y = Buffer.from(hash(b));
  return crypto.timingSafeEqual(x, y);
}
// AES-256-GCM, wire format iv.ciphertext+tag (base64url). Browser WebCrypto uses same layout.
function encrypt(secretB64u, plaintext) {
  const key = unb64u(secretB64u);
  if (key.length !== 32) throw new Error('secret must be 32 bytes');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return `${b64u(iv)}.${b64u(ct)}`;
}
function decrypt(secretB64u, payload) {
  const key = unb64u(secretB64u);
  if (key.length !== 32) throw new Error('secret must be 32 bytes');
  const [ivS, ctS, ...rest] = String(payload).split('.');
  if (!ivS || !ctS || rest.length) throw new Error('bad payload');
  const iv = unb64u(ivS), ct = unb64u(ctS);
  if (iv.length !== 12 || ct.length < 16) throw new Error('bad payload');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(ct.subarray(ct.length - 16));
  return Buffer.concat([decipher.update(ct.subarray(0, ct.length - 16)), decipher.final()]).toString('utf8');
}
module.exports = { newSecret, pairingCode, roomId, hash, timingSafeEqualStr, encrypt, decrypt, b64u, unb64u };
