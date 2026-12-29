/*
 * Minimal simulation of the Apps Script services the server uses (Session, CacheService, PropertiesService,
 * LockService, MailApp, Utilities; and for the nightly-learning tests SpreadsheetApp, UrlFetchApp, ScriptApp). Lets the same .gs files run in the browser demo and in the Node tests.
 * None of this is uploaded to Apps Script.
 */
(function (G) {
  const mem = new Map();
  G.__SHIM = { user: '', owner: 'owner@brisahomes.example', sent: [] };
  G.Session = { getActiveUser: () => ({ getEmail: () => G.__SHIM.user }), getEffectiveUser: () => ({ getEmail: () => G.__SHIM.owner }) };
  const props = {};
  G.__SHIM.props = props;
  G.PropertiesService = { getScriptProperties: () => ({ getProperties: () => Object.assign({}, props), getProperty: k => (k in props ? props[k] : null),
    setProperty: (k, v) => { props[k] = String(v); } }) };
  G.CacheService = { getScriptCache: () => ({
    get: k => (mem.has(k) ? mem.get(k) : null), put: (k, v) => mem.set(k, String(v)),
    getAll: ks => ks.reduce((o, k) => { if (mem.has(k)) o[k] = mem.get(k); return o; }, {}),
    putAll: o => Object.keys(o).forEach(k => mem.set(k, String(o[k]))), removeAll: ks => ks.forEach(k => mem.delete(k)), remove: k => mem.delete(k),
  }) };
  G.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) };   // single thread: the lock is always acquired
  G.MailApp = { sendEmail: m => { G.__SHIM.sent.push(m); if (typeof document !== 'undefined') console.info('[demo] Email that would be sent:', m.subject, m); } };
  // Spreadsheets in memory: G.__SHIM.books[id][tab] = array of rows
  G.__SHIM.books = {};
  const sheet = rows => ({
    appendRow: r => rows.push(r.slice()),
    getDataRange: () => ({ getValues: () => rows.map(r => r.slice()) }),
    getRange: (r, c) => ({ setValue: v => { while (rows.length < r) rows.push([]); rows[r - 1][c - 1] = v; } }),
    deleteRow: r => rows.splice(r - 1, 1),
  });
  G.SpreadsheetApp = { openById: id => {
    const book = G.__SHIM.books[id] = G.__SHIM.books[id] || {};
    return { getSheetByName: n => (book[n] ? sheet(book[n]) : null), insertSheet: n => sheet(book[n] = []) };
  } };
  // HTTP: tests set G.__SHIM.fetch = (url, opts) => ({ code, body }) and read G.__SHIM.fetched
  G.__SHIM.fetched = [];
  G.UrlFetchApp = { fetch: (url, opts) => {
    G.__SHIM.fetched.push({ url, opts });
    const r = G.__SHIM.fetch ? G.__SHIM.fetch(url, opts) : { code: 599, body: '' };
    return { getResponseCode: () => r.code, getContentText: () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)) };
  } };
  let trigN = 1;
  const trig = (fn, id) => ({ fn, getHandlerFunction: () => fn, getUniqueId: () => id });
  G.__SHIM.triggers = [trig('nightlyLearn', 't1')];
  G.ScriptApp = { getProjectTriggers: () => G.__SHIM.triggers.slice(), deleteTrigger: t => { G.__SHIM.triggers = G.__SHIM.triggers.filter(x => x !== t); },
    newTrigger: fn => { const t = trig(fn, 't' + (++trigN)); const b = { timeBased: () => b, everyDays: () => b, atHour: h => { t.hour = h; return b; }, create: () => { G.__SHIM.triggers.push(t); return t; } }; return b; } };
  const p2 = n => String(n).padStart(2, '0');
  G.Utilities = {
    formatDate: (d, tz, f) => f.replace('yyyy', d.getFullYear()).replace('MM', p2(d.getMonth() + 1)).replace('dd', p2(d.getDate())).replace('HH', p2(d.getHours())).replace('mm', p2(d.getMinutes())),
    DigestAlgorithm: { SHA_256: 'SHA_256', MD5: 'MD5' },
    // Not a real hash: it only needs to be stable for the simulation's keys
    computeDigest: (alg, s) => Array.from(String(s)).map((c, i) => (c.charCodeAt(0) * 31 + i) & 255),
    sleep: () => {}, getUuid: () => 'uuid-' + Math.random().toString(36).slice(2),
    base64EncodeWebSafe: bytes => bytes.map(b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[b & 63]).join(''),
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
