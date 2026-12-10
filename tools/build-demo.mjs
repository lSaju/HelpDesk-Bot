// Builds demo/index.html: the Sales Dashboard + Brisi working WITHOUT Apps Script, in a single file.
// It runs the SAME server code (src/*.gs) in the browser with simulated Google services (tools/gas-shim.js)
// and the synthetic data. Good for GitHub Pages or for opening with a double click.
// Usage: node tools/build-demo.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(root, p), 'utf8');
const SERVER = ['config.example.js', 'src/Config.gs', 'src/Metrics.gs', 'src/Access.gs', 'src/Data.gs', 'src/Code.gs', 'src/BrisiMail.gs', 'src/SampleData.gs'];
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
    ['getBootstrap', 'getSummary', 'getRanking', 'getTrend', 'sendBrisiReport'].forEach(fn => {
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
      tip: 'Try Brisi: "how much have we billed this year", "who got the most listings in october", "lucia vs hugo in visits", "closings trend", "what is the listing rate", "howmany visits last week" · also in Spanish' },
    es: { intro: 'Empresa y datos ficticios · sin servidor · ver como:', levels: { ALL: 'Dirección', OFFICE: 'Responsable de oficina', AGENT: 'Agente' },
      tip: 'Prueba con Brisi: «cuanto hemos facturado este año», «quien ha captado mas en octubre», «lucia vs hugo en visitas», «evolucion de los cierres», «que es la tasa de captacion», «cuantasvisitas la semana pasada» · también en inglés' },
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
html = html.replace('<base target="_top">', '<base target="_top">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + appName(ctx.PUB.defaultLang) + ' · ' + ctx.PUB.companyName + ' · Brisi demo</title>');
html = html.replace('<script>window.PUBLIC_CONFIG', mock + '\n<script>window.PUBLIC_CONFIG');
if (/<\?/.test(html)) throw new Error('Unresolved Apps Script scriptlets left');
mkdirSync(join(root, 'demo'), { recursive: true });
writeFileSync(join(root, 'demo/index.html'), html);
console.log('OK demo/index.html (' + Math.round(html.length / 1024) + ' KB)');
