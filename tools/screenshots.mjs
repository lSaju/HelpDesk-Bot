// Genera las capturas de assets/capturas/ a partir de demo/index.html.
// Abre Edge o Chrome sin interfaz y lo maneja por el protocolo de depuración (CDP), con esperas reales.
// Sin dependencias: usa el WebSocket que trae Node 22 o posterior.
// Uso: node tools/build-demo.mjs && node tools/screenshots.mjs [ruta-al-navegador]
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
if (!BROWSER) throw new Error('No encuentro Edge ni Chrome: pasa la ruta como argumento.');
if (typeof WebSocket !== 'function') throw new Error('Hace falta Node 22 o posterior (WebSocket nativo).');

const DIR = 'direccion@brisahomes.example', OFI = 'resp.ribera@brisahomes.example', AGE = 'noa.ferrer@brisahomes.example';
// archivo, usuario, pestaña, preguntas en orden, tamaño, abrir el chat sin preguntar
const SHOTS = [
  { f: '01-panel', u: DIR, tab: 'resumen', q: [] },
  { f: '02-bienvenida', u: DIR, tab: 'resumen', q: [], open: true },
  { f: '03-cifra', u: DIR, tab: 'resumen', q: ['cuanto hemos facturado este año'] },
  { f: '04-ranking', u: DIR, tab: 'ranking', q: ['quien ha captado mas en octubre'] },
  { f: '05-comparativa-con-faltas', u: DIR, tab: 'ranking', q: ['lucia vs hugo en bisitas este año'] },
  { f: '06-texto-pegado', u: DIR, tab: 'resumen', q: ['cuantasvisitas a echo lucia en marzo?'] },
  { f: '07-seguimiento', u: DIR, tab: 'resumen', q: ['visitas de lucia este año', '¿y de hugo?'] },
  { f: '08-evolucion', u: DIR, tab: 'evolucion', q: ['evolucion de los cierres'] },
  { f: '09-conocimiento', u: DIR, tab: 'resumen', q: ['que es la tasa de captacion'] },
  { f: '10-soporte', u: DIR, tab: 'resumen', q: ['necesito cambiar el logo de la oficina en la web'] },
  { f: '11-responsable-oficina', u: OFI, tab: 'ranking', q: ['quien ha hecho mas visitas este año'] },
  { f: '12-agente-sin-permiso', u: AGE, tab: 'resumen', q: ['quien ha captado mas en octubre'] },
  { f: '13-movil', u: DIR, tab: 'resumen', q: ['cuantas operaciones cerramos el mes pasado'], w: 390, h: 844, mobile: true },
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
    } catch (e) { /* aún arrancando */ }
    await sleep(200);
  }
  throw new Error('El navegador no responde (puerto de depuración ' + PORT + ")");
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
    await run('localStorage.setItem("brisi_demo_user", ' + JSON.stringify(s.u) + ')');   // la barra de la demo lee el usuario al cargar
    await cdp.send('Page.reload');
    await sleep(4500);                                                                   // carga y la mascota se dibuja y saluda
    await run('App.go(' + JSON.stringify(s.tab) + ')');
    await sleep(900);
    if (s.open) { await run('Brisi.open()'); await sleep(1200); }
    for (const q of s.q) { await run('Brisi.ask(' + JSON.stringify(q) + ')'); await sleep(2200); }
    if (s.q.length) {
      // El chat se coloca en la última pregunta para que se vea su respuesta entera
      await run('(() => { const l = document.querySelector(".hb-log"), u = l.querySelectorAll(".hb-msg.hb-user"), q = u[u.length - 1]; l.scrollTop = q.offsetTop - l.offsetTop - 12; })()');
      await sleep(400);
    }
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(root, 'assets/capturas', s.f + '.png'), Buffer.from(shot.data, 'base64'));
    console.log('OK assets/capturas/' + s.f + '.png');
  }
  cdp.close();
} finally {
  proc.kill();
  await sleep(500);
  try { rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* el navegador aún suelta el perfil */ }
}
