/*
 * Minimal simulation of the Apps Script services the server uses (Session, CacheService, PropertiesService,
 * LockService, MailApp, Utilities). Lets the same .gs files run in the browser demo and in the Node tests.
 * None of this is uploaded to Apps Script.
 */
(function (G) {
  const mem = new Map();
  G.__SHIM = { user: '', owner: 'owner@brisahomes.example', sent: [] };
  G.Session = { getActiveUser: () => ({ getEmail: () => G.__SHIM.user }), getEffectiveUser: () => ({ getEmail: () => G.__SHIM.owner }) };
  G.PropertiesService = { getScriptProperties: () => ({ getProperties: () => ({}) }) };
  G.CacheService = { getScriptCache: () => ({
    get: k => (mem.has(k) ? mem.get(k) : null), put: (k, v) => mem.set(k, String(v)),
    getAll: ks => ks.reduce((o, k) => { if (mem.has(k)) o[k] = mem.get(k); return o; }, {}),
    putAll: o => Object.keys(o).forEach(k => mem.set(k, String(o[k]))), removeAll: ks => ks.forEach(k => mem.delete(k)),
  }) };
  G.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) };   // single thread: the lock is always acquired
  G.MailApp = { sendEmail: m => { G.__SHIM.sent.push(m); if (typeof document !== 'undefined') console.info('[demo] Email that would be sent:', m.subject, m); } };
  const p2 = n => String(n).padStart(2, '0');
  G.Utilities = {
    formatDate: (d, tz, f) => f.replace('yyyy', d.getFullYear()).replace('MM', p2(d.getMonth() + 1)).replace('dd', p2(d.getDate())).replace('HH', p2(d.getHours())).replace('mm', p2(d.getMinutes())),
    DigestAlgorithm: { SHA_256: 'SHA_256', MD5: 'MD5' },
    // Not a real hash: it only needs to be stable for the simulation's keys
    computeDigest: (alg, s) => Array.from(String(s)).map((c, i) => (c.charCodeAt(0) * 31 + i) & 255),
    base64EncodeWebSafe: bytes => bytes.map(b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[b & 63]).join(''),
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
