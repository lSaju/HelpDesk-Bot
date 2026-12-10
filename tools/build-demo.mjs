// Monta demo/index.html: el Panel Comercial + Brisi funcionando SIN Apps Script, en un solo archivo.
// Ejecuta en el navegador el MISMO código del servidor (src/*.gs) con los servicios de Google simulados (tools/gas-shim.js)
// y los datos sintéticos. Sirve para GitHub Pages o para abrirlo con doble clic.
// Uso: node tools/build-demo.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(root, p), 'utf8');
const SERVER = ['config.example.js', 'src/Config.gs', 'src/Metrics.gs', 'src/Access.gs', 'src/Data.gs', 'src/Code.gs', 'src/BrisiMail.gs', 'src/SampleData.gs'];
const safe = s => s.replace(/<\/script/gi, '<\\/script');

// Configuración pública: la misma que entrega doGet() (sin accesos ni IDs)
const vm = await import('node:vm');
const ctx = {}; vm.createContext(ctx);
vm.runInContext(read('config.example.js') + '\n' + read('src/Config.gs') + '\nthis.PUB = publicConfig_();', ctx);
const users = Object.keys(ctx.BRISI_CONFIG.ACCESS).map(email => Object.assign({ email }, ctx.BRISI_CONFIG.ACCESS[email]));

const mock = `<script>
${read('tools/gas-shim.js')}
</script>
<script>
/* ===== Servidor de Apps Script (src/*.gs), ejecutado en el navegador para la demo ===== */
${safe(SERVER.map(f => '// ---- ' + f + '\n' + read(f)).join('\n'))}
</script>
<script>
/* ===== google.script.run simulado: llama a las funciones de arriba con una pequeña espera, como el real ===== */
(function () {
  const USERS = ${JSON.stringify(users.map(u => ({ email: u.email, name: u.name, level: u.level })))};
  let who = null; try { who = localStorage.getItem('brisi_demo_user'); } catch (e) { /* sin almacenamiento */ }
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
  // Barra de la demo: cambiar de usuario para ver los permisos
  document.addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('div');
    bar.setAttribute('style', 'position:relative;z-index:800;display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:6px 20px;background:#24323a;color:#fff;font:13px/18px system-ui,sans-serif');
    bar.innerHTML = '<b>Demo</b><span>Empresa y datos ficticios · sin servidor · ver como:</span>';
    const sel = document.createElement('select');
    USERS.forEach(u => { const o = document.createElement('option'); o.value = u.email; o.textContent = u.name + ' (' + ({ ALL: 'Dirección', OFFICE: 'Responsable de oficina', AGENT: 'Agente' }[u.level] || u.level) + ')'; if (u.email === __SHIM.user) o.selected = true; sel.appendChild(o); });
    sel.addEventListener('change', () => { try { localStorage.setItem('brisi_demo_user', sel.value); } catch (e) { /* nada */ } location.reload(); });
    bar.appendChild(sel);
    const tip = document.createElement('span'); tip.style.opacity = '.75';
    tip.textContent = 'Prueba con Brisi: «cuanto hemos facturado este año», «quien ha captado mas en octubre», «lucia vs hugo en visitas», «evolucion de los cierres», «que es la tasa de captacion», «cuantasvisitas la semana pasada»';
    bar.appendChild(tip);
    document.body.insertBefore(bar, document.body.firstChild);
  });
})();
</script>`;

let html = read('src/Index.html');
html = html.replace('<?!= publicConfig ?>', JSON.stringify(ctx.PUB).replace(/</g, '\\u003c'));
html = html.replace(/<\?!= include_\('(\w+)'\); \?>/g, (m, f) => read('src/' + f + '.html'));
html = html.replace('<base target="_top">', '<base target="_top">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + ctx.PUB.appName + ' · ' + ctx.PUB.companyName + ' · demo de Brisi</title>');
html = html.replace('<script>window.PUBLIC_CONFIG', mock + '\n<script>window.PUBLIC_CONFIG');
if (/<\?/.test(html)) throw new Error('Quedan scriptlets de Apps Script sin resolver');
mkdirSync(join(root, 'demo'), { recursive: true });
writeFileSync(join(root, 'demo/index.html'), html);
console.log('OK demo/index.html (' + Math.round(html.length / 1024) + ' KB)');
