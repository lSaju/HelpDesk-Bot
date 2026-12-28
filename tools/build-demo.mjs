// Builds demo/index.html: the Sales Dashboard + Brisi working WITHOUT Apps Script, in a single file.
// It runs the SAME server code (src/*.gs) in the browser with simulated Google services (tools/gas-shim.js)
// and the synthetic data. Good for GitHub Pages or for opening with a double click.
// Usage: node tools/build-demo.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(root, p), 'utf8');
const SERVER = ['config.example.js', 'src/Config.gs', 'src/Metrics.gs', 'src/Access.gs', 'src/Data.gs', 'src/Code.gs', 'src/BrisiMail.gs', 'src/BrisiLearn.gs', 'src/SampleData.gs'];
const safe = s => s.replace(/<\/script/gi, '<\\/script');

// Public configuration: the same one doGet() hands out (no access list, no IDs)
const vm = await import('node:vm');
const ctx = {}; vm.createContext(ctx);
vm.runInContext(read('config.example.js') + '\n' + read('src/Config.gs') + '\nthis.PUB = publicConfig_();', ctx);
const users = Object.keys(ctx.BRISI_CONFIG.ACCESS).map(email => Object.assign({ email }, ctx.BRISI_CONFIG.ACCESS[email]));
const appName = l => (typeof ctx.PUB.appName === 'object' ? ctx.PUB.appName[l] : ctx.PUB.appName);

const mock = `<script>
${read('tools/gas-shim.js')}
</script>
<script>
/* ===== Apps Script server (src/*.gs), run in the browser for the demo ===== */
${safe(SERVER.map(f => '// ---- ' + f + '\n' + read(f)).join('\n'))}
</script>
<script>
/* ===== Simulated google.script.run: calls the functions above after a short wait, like the real one ===== */
(function () {
  const USERS = ${JSON.stringify(users.map(u => ({ email: u.email, name: u.name, level: u.level })))};
  let who = null; try { who = localStorage.getItem('brisi_demo_user'); } catch (e) { /* no storage */ }
  __SHIM.user = USERS.some(u => u.email === who) ? who : USERS[0].email;
  function chain(ok, ko) {
    const o = { withSuccessHandler: f => chain(f, ko), withFailureHandler: f => chain(ok, f) };
    ['getBootstrap', 'getSummary', 'getRanking', 'getTrend', 'sendBrisiReport', 'logBrisiMiss'].forEach(fn => {
      o[fn] = (...a) => setTimeout(() => {
        try { const r = JSON.parse(JSON.stringify(window[fn](...JSON.parse(JSON.stringify(a))))); ok && ok(r); } catch (e) { ko && ko(e); }
      }, 250 + Math.random() * 250);
    });
    return o;
  }
  window.google = { script: { run: chain() } };
  // Demo bar: switch user to see the permissions. It follows the EN/ES switch of the app.
  const TX = {
    en: { intro: 'Fictitious company and data · no server · view as:', levels: { ALL: 'Management', OFFICE: 'Office manager', AGENT: 'Agent' },
      tip: 'Try Brisi: "how much did we bill last month", "who got the most listings last quarter", "lucia vs hugo", "how is Ribera doing", "closings trend last year", "what is the listing rate", "howmany visits last week" · also in Spanish' },
    es: { intro: 'Empresa y datos ficticios · sin servidor · ver como:', levels: { ALL: 'Dirección', OFFICE: 'Responsable de oficina', AGENT: 'Agente' },
      tip: 'Prueba con Brisi: «cuánto facturamos el mes pasado», «quién captó más el trimestre pasado», «lucia vs hugo», «qué tal va Ribera», «evolución de los cierres el año pasado», «qué es la tasa de captación», «cuantasvisitas la semana pasada» · también en inglés' },
  };
  document.addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('div');
    bar.setAttribute('style', 'position:relative;z-index:800;display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:6px 20px;background:#24323a;color:#fff;font:13px/18px system-ui,sans-serif');
    const intro = document.createElement('span'), sel = document.createElement('select'), tip = document.createElement('span');
    tip.style.opacity = '.75';
    const b = document.createElement('b'); b.textContent = 'Demo';
    bar.append(b, intro, sel, tip);
    sel.addEventListener('change', () => { try { localStorage.setItem('brisi_demo_user', sel.value); } catch (e) { /* nothing */ } location.reload(); });
    const paint = () => {
      const T = TX[(window.App && App.lang) || 'en'] || TX.en;
      intro.textContent = T.intro; tip.textContent = T.tip; sel.innerHTML = '';
      USERS.forEach(u => { const o = document.createElement('option'); o.value = u.email; o.textContent = u.name + ' (' + (T.levels[u.level] || u.level) + ')'; if (u.email === __SHIM.user) o.selected = true; sel.appendChild(o); });
    };
    paint();
    if (window.App && App.onLang) App.onLang(paint);
    document.body.insertBefore(bar, document.body.firstChild);
  });
})();
</script>`;

let html = read('src/Index.html');
html = html.replace('<?!= publicConfig ?>', JSON.stringify(ctx.PUB).replace(/</g, '\\u003c'));
html = html.replace(/<\?!= include_\('(\w+)'\); \?>/g, (m, f) => read('src/' + f + '.html'));
// Security of the static demo: nothing can be loaded from or sent to another site (no connect-src, no external scripts),
// no <base> or form hijacking, no referrer leaks. Only the page's own scripts run: each one is pinned by its SHA-256
// hash (computed below, once the page is complete), so an injected script would be blocked. Favicon inline (no 404).
const CSP = "default-src 'none'; script-src __SCRIPT_HASHES__; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
const ICON = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0e7c86"/><circle cx="11.5" cy="14" r="3" fill="#fff"/><circle cx="20.5" cy="14" r="3" fill="#fff"/><path d="M10 21q6 5 12 0" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>');
html = html.replace('<meta charset="utf-8">', '');
html = html.replace('<base target="_top">', '<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="' + CSP + '">\n<meta name="referrer" content="no-referrer">\n<link rel="icon" href="' + ICON + '">\n<base target="_top">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + appName(ctx.PUB.defaultLang) + ' · ' + ctx.PUB.companyName + ' · Brisi demo</title>');
html = html.replace('<script>window.PUBLIC_CONFIG', mock + '\n<script>window.PUBLIC_CONFIG');
if (/<\?/.test(html)) throw new Error('Unresolved Apps Script scriptlets left');
if (/<script[^>]*\ssrc=/i.test(html) || /\son[a-z]+="/i.test(html)) throw new Error('External scripts or inline handlers would be blocked by the CSP');
const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map(m => "'sha256-" + createHash('sha256').update(m[1], 'utf8').digest('base64') + "'");
html = html.replace('__SCRIPT_HASHES__', [...new Set(hashes)].join(' '));
mkdirSync(join(root, 'demo'), { recursive: true });
writeFileSync(join(root, 'demo/index.html'), html);
console.log('OK demo/index.html (' + Math.round(html.length / 1024) + ' KB)');
