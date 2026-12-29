// Generates the screenshots in assets/screenshots/ from demo/index.html.
// Opens headless Edge or Chrome and drives it over the DevTools protocol (CDP), with real waits.
// No dependencies: uses the WebSocket built into Node 22 or later.
// Usage: node tools/build-demo.mjs && node tools/screenshots.mjs [path-to-browser]
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BROWSER = process.argv[2] || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(existsSync);
if (!BROWSER) throw new Error('Edge or Chrome not found: pass the browser path as an argument.');
if (typeof WebSocket !== 'function') throw new Error('Node 22 or later is required (native WebSocket).');

const DIR = 'management@brisahomes.example', OFI = 'ribera.manager@brisahomes.example', AGE = 'noa.ferrer@brisahomes.example';
// file, user, screen, questions in order, size, open the chat without asking, interface language,
// go: press the answer's "Go to" button so the screen behind shows the same figure and period
const SHOTS = [
  { f: '00-og', u: DIR, tab: 'summary', q: ['how much did we bill last month'], w: 1200, h: 630 },   // link preview (og:image)
  { f: '01-dashboard', u: DIR, tab: 'summary', q: [] },
  { f: '02-welcome', u: DIR, tab: 'summary', q: [], open: true },
  { f: '03-figure', u: DIR, tab: 'summary', q: ['how much did we bill last month'] },
  { f: '04-ranking', u: DIR, tab: 'ranking', q: ['who got the most listings last month'], go: true },
  { f: '05-comparison-with-typos', u: DIR, tab: 'ranking', q: ['lucia vs hugo in vistis this year'] },
  { f: '06-glued-words', u: DIR, tab: 'summary', q: ['howmany visits did lucia do in march?'] },
  { f: '07-follow-up', u: DIR, tab: 'summary', q: ['visits by lucia this year', 'and hugo?'] },
  { f: '08-trend', u: DIR, tab: 'trend', q: ['closings trend last year'], go: true },
  { f: '09-knowledge', u: DIR, tab: 'summary', q: ['what is the listing rate'] },
  { f: '10-escalation', u: DIR, tab: 'summary', q: ['I need to change the office logo on the website'] },
  { f: '11-office-manager', u: OFI, tab: 'ranking', q: ['who has done the most visits this year'], go: true },
  { f: '12-agent-denied', u: AGE, tab: 'summary', q: ['who got the most listings last month'] },
  { f: '13-mobile', u: DIR, tab: 'summary', q: ['how many deals did we close last month'], w: 390, h: 844, mobile: true },
  { f: '14-spanish', u: DIR, tab: 'ranking', q: ['quien ha captado mas el mes pasado'], lang: 'es' },
  { f: '15-overview', u: DIR, tab: 'summary', q: ['how is the ribera office doing'] },
  { f: '16-periods', u: DIR, tab: 'summary', q: ['2025 vs 2024'] },
];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const tmp = mkdtempSync(join(tmpdir(), 'brisi-shots-'));
const PORT = 9300 + Math.floor(Math.random() * 500);
const proc = spawn(BROWSER, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=' + PORT, '--user-data-dir=' + join(tmp, 'profile'), 'about:blank'], { stdio: 'ignore' });

async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const pages = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
      const page = pages.find(p => p.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch (e) { /* still starting */ }
    await sleep(200);
  }
  throw new Error('The browser does not respond (debugging port ' + PORT + ')');
}

function client(url) {
  const ws = new WebSocket(url), wait = new Map(); let id = 0;
  ws.onmessage = msg => { const m = JSON.parse(msg.data); if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); } };
  const ready = new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  const send = (method, params) => new Promise((ok, no) => { const i = ++id; wait.set(i, { ok, no }); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  return { ready, send, close: () => ws.close() };
}

try {
  const cdp = client(await connect());
  await cdp.ready;
  await cdp.send('Page.enable');
  const run = js => cdp.send('Runtime.evaluate', { expression: js, awaitPromise: true });
  const html = readFileSync(join(root, 'demo/index.html'), 'utf8');
  const page = join(tmp, 'demo.html');
  writeFileSync(page, html);
  for (const s of SHOTS) {
    const w = s.w || 1200, h = s.h || 800;
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!s.mobile });
    await cdp.send('Page.navigate', { url: pathToFileURL(page).href });
    await sleep(800);
    await run('localStorage.setItem("brisi_demo_user", ' + JSON.stringify(s.u) + '); localStorage.setItem("brisi_lang", ' + JSON.stringify(s.lang || "en") + ')');   // read on load
    await cdp.send('Page.reload');
    await sleep(4500);                                                                   // page loads, the mascot draws itself and waves
    await run('App.go(' + JSON.stringify(s.tab) + ')');
    await sleep(900);
    if (s.open) { await run('Brisi.open()'); await sleep(1200); }
    for (const q of s.q) { await run('Brisi.ask(' + JSON.stringify(q) + ')'); await sleep(2200); }
    if (s.go) { await run('(() => { const b = document.querySelectorAll(".hb-log .hb-go"); b[b.length - 1].click(); })()'); await sleep(1500); }
    if (s.q.length) {
      // Scroll the chat to the last question so its whole answer is visible
      await run('(() => { const l = document.querySelector(".hb-log"), u = l.querySelectorAll(".hb-msg.hb-user"), q = u[u.length - 1]; l.scrollTop = q.offsetTop - l.offsetTop - 12; })()');
      await sleep(400);
    }
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(root, 'assets/screenshots', s.f + '.png'), Buffer.from(shot.data, 'base64'));
    console.log('OK assets/screenshots/' + s.f + '.png');
  }
  cdp.close();
} finally {
  proc.kill();
  await sleep(500);
  try { rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* the browser is still releasing the profile */ }
}
