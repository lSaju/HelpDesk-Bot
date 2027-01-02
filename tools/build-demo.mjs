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
// Two agents of each office manager's own office, so the demo tip suggests a comparison that user is allowed to make
vm.runInContext(read('src/SampleData.gs'), ctx);
const pairOf = office => ctx.SAMPLE_AGENTS_.filter(a => a[2] === office).slice(0, 2).map(a => a[1].split(' ')[0].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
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
  const USERS = ${JSON.stringify(users.map(u => ({ email: u.email, name: u.name, level: u.level, pair: u.level === 'OFFICE' ? pairOf(u.office) : null })))};
  let who = null; try { who = localStorage.getItem('brisi_demo_user'); } catch (e) { /* no storage */ }
  __SHIM.user = USERS.some(u => u.email === who) ? who : USERS[0].email;
  function chain(ok, ko) {
    const o = { withSuccessHandler: f => chain(f, ko), withFailureHandler: f => chain(ok, f) };
    ['getBootstrap', 'getSummary', 'getRanking', 'getTrend', 'sendBrisiReport', 'logBrisiMiss'].forEach(fn => {
      o[fn] = (...a) => setTimeout(() => {
        try {
          const r = JSON.parse(JSON.stringify(window[fn](...JSON.parse(JSON.stringify(a)))));
          if (fn === 'sendBrisiReport' && r && r.to) r.demo = true;   // the demo has no mail server: Brisi says nothing was sent
          ok && ok(r);
        } catch (e) { ko && ko(e); }
      }, 250 + Math.random() * 250);
    });
    return o;
  }
  window.google = { script: { run: chain() } };
  // Demo bar: switch user to see the permissions. It follows the EN/ES switch of the app.
  const TX = {
    en: { intro: 'Fictitious company and data · no server', dates: 'Data from {a} to today, {b}', datesS: 'Fictitious data up to today, {b}', view: 'View as', levels: { ALL: 'Management', OFFICE: 'Office manager', AGENT: 'Agent' }, hide: 'Hide', show: 'Show the demo bar', ex: 'Examples', exHide: 'Close',
      tips: { ALL: 'Try Brisi: "how much did we bill last month", "who got the most listings last quarter", "lucia vs hugo", "how is Ribera doing", "closings trend last year", "what is the listing rate", "howmany visits last week" (typo on purpose) · also in Spanish',
        OFFICE: 'Try Brisi: "who did the most visits this year", "how is my office doing", "{a} vs {b}", "worst agent in listings", "fees last month" · other offices are refused · also in Spanish',
        AGENT: 'Try Brisi: "how am I doing", "my visits last month", "my best month for listings", "did I beat last year" · rankings and other agents are refused · also in Spanish' } },
    es: { intro: 'Empresa y datos ficticios · sin servidor', dates: 'Datos de {a} a hoy, {b}', datesS: 'Datos ficticios hasta hoy, {b}', view: 'Ver como', levels: { ALL: 'Dirección', OFFICE: 'Responsable de oficina', AGENT: 'Agente' }, hide: 'Ocultar', show: 'Mostrar la barra de la demo', ex: 'Ejemplos', exHide: 'Cerrar',
      tips: { ALL: 'Prueba con Brisi: «cuánto facturamos el mes pasado», «quién captó más el trimestre pasado», «lucia vs hugo», «qué tal va Ribera», «evolución de los cierres el año pasado», «qué es la tasa de captación», «cuantasvisitas la semana pasada» (errata a propósito) · también en inglés',
        OFFICE: 'Prueba con Brisi: «quién ha hecho más visitas este año», «cómo va mi oficina», «{a} vs {b}», «peor agente en captaciones», «honorarios del mes pasado» · otras oficinas se deniegan · también en inglés',
        AGENT: 'Prueba con Brisi: «cómo voy», «mis visitas del mes pasado», «mi mejor mes en captaciones», «he superado el año pasado» · los rankings y otros agentes se deniegan · también en inglés' } },
  };
  // The sample data always reaches today (see sampleData_): the bar says so, with the date worked out on each visit
  const dataDates = (txt, l) => { const loc = l === 'es' ? 'es-ES' : 'en-GB', t = new Date(), f = (d, o) => d.toLocaleDateString(loc, o);
    return txt.replace('{a}', f(new Date(t.getFullYear() - SAMPLE_PAST_YEARS_, 0, 1), { month: 'long', year: 'numeric' })).replace('{b}', f(t, { day: 'numeric', month: 'short', year: 'numeric' })); };
  document.addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('div'); bar.className = 'demo-bar';
    bar.setAttribute('style', 'position:relative;z-index:800;display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:6px 20px;background:#24323a;color:#fff;font:13px/18px system-ui,sans-serif');
    const intro = document.createElement('span'), sel = document.createElement('select'), tip = document.createElement('span'), lab = document.createElement('label'), fold = document.createElement('button');
    sel.id = 'demo-user'; lab.htmlFor = 'demo-user'; sel.style.minHeight = '28px'; sel.style.font = 'inherit';
    const small = window.matchMedia && matchMedia('(max-width: 700px), (pointer: coarse)').matches;
    // On a phone the bar is one line (who you are and a button with the examples), so the figures are on the first screen
    if (small) { tip.style.flex = '1 1 100%'; bar.style.padding = '4px 10px'; bar.style.gap = '8px'; sel.style.cssText += ';font-size:16px;min-height:44px;flex:1 1 0;min-width:0'; }   // 16 px: iOS does not zoom in; 44 px to tap
    tip.style.color = '#d5dde1';
    fold.type = 'button'; fold.setAttribute('style', 'margin-left:auto;min-height:' + (small ? 44 : 28) + 'px;padding:2px 10px;border:1px solid #9fb0b8;background:transparent;color:#fff;font:inherit;cursor:pointer');
    const b = document.createElement('b'), tail = document.createElement('span'); b.textContent = 'Demo';
    bar.append(b, intro, lab, sel, tip, fold);
    // On a phone it goes after the button: on the same line if it fits (sideways), or on one of its own
    const when = document.createElement('span'); when.id = 'demo-dates';
    if (small) { when.setAttribute('style', 'flex:0 1 auto;font-size:12px;line-height:16px;color:#d5dde1'); sel.style.minWidth = '140px'; fold.style.marginLeft = '0'; tip.style.order = 1; bar.append(when); }
    // The bar can be folded away (remembered): it takes room on a phone
    let folded = small; if (!small) try { folded = localStorage.getItem('brisi_demo_bar') === 'folded'; } catch (e) { /* no storage */ }
    const setFold = v => { folded = v; if (small) { intro.hidden = lab.hidden = true; tip.hidden = v; sel.setAttribute('aria-label', TX[(window.App && App.lang) || 'en'].view); } else [intro, lab, sel, tip].forEach(x => { x.hidden = v; }); fold.setAttribute('aria-expanded', String(!v)); paint(); if (!small) try { localStorage.setItem('brisi_demo_bar', v ? 'folded' : 'open'); } catch (e) { /* nothing */ } };
    fold.addEventListener('click', () => setFold(!folded));
    let keyed = false, pending = false;
    const apply = () => { pending = false; if (sel.value === __SHIM.user) return; try { localStorage.setItem('brisi_demo_user', sel.value); } catch (e) { /* nothing */ } location.reload(); };
    sel.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); apply(); } else if (/^(Arrow|Home|End|Page)/.test(e.key) || e.key.length === 1) keyed = true; });
    sel.addEventListener('mousedown', () => { keyed = false; });
    sel.addEventListener('change', () => { if (keyed) pending = true; else apply(); });
    sel.addEventListener('blur', () => { if (pending) apply(); });
    const paint = () => {
      const T = TX[(window.App && App.lang) || 'en'] || TX.en, me = USERS.find(u => u.email === __SHIM.user) || USERS[0];
      const L = (window.App && App.lang) || 'en'; intro.textContent = when.textContent = dataDates(T.datesS, L); intro.title = T.intro + ' · ' + dataDates(T.dates, L); lab.textContent = T.view + ':';
      // The examples are buttons that ask Brisi (on a phone, the first three and the rest of the line in short)
      const txt = (T.tips[me.level] || T.tips.ALL).replace('{a}', (me.pair || [])[0] || 'noa').replace('{b}', (me.pair || [])[1] || 'julia');
      const qs = [...txt.matchAll(/"([^"]+)"|«([^»]+)»/g)].map(m => m[1] || m[2]), head = txt.split(/["«]/)[0], rest = txt.slice(Math.max(txt.lastIndexOf('"'), txt.lastIndexOf('»')) + 1);
      tip.innerHTML = ''; if (!small) tip.append(head);
      qs.slice(0, small ? 4 : qs.length).forEach(q => { const x = document.createElement('button'); x.type = 'button'; x.textContent = q;
        x.setAttribute('style', 'margin:2px 4px 2px 0;padding:' + (small ? '12px 12px;min-height:44px' : '2px 8px') + ';border:1px solid #9fb0b8;background:transparent;color:#fff;font:inherit;cursor:pointer;border-radius:12px');
        x.addEventListener('click', () => { if (small) setFold(true); if (window.Brisi) Brisi.ask(q); }); tip.appendChild(x); });
      tail.textContent = rest.replace(/^[ ]*[(]([^)]*)[)]/, ' ($1)'); if (!small) tip.append(tail);
      b.hidden = folded && !small;                                     // folded: only the button, never "Demo | Demo"
      fold.textContent = small ? (folded ? T.ex : T.exHide) : folded ? T.show : T.hide; sel.innerHTML = '';
      USERS.forEach(u => { const o = document.createElement('option'); o.value = u.email; o.textContent = u.name + ' (' + (T.levels[u.level] || u.level) + ')'; if (u.email === __SHIM.user) o.selected = true; sel.appendChild(o); });
      fit();
    };
    // On a computer the bar stays on one line: the examples that do not fit are left out (never cut in half)
    const fit = () => { if (small || folded) return; const xs = [...tip.querySelectorAll('button')]; xs.forEach(x => { x.hidden = false; }); tail.hidden = false;
      const two = () => bar.offsetHeight > 48; if (two()) tail.hidden = true; for (let i = xs.length - 1; i > 0 && two(); i--) xs[i].hidden = true; };
    window.addEventListener('resize', fit);
    document.body.insertBefore(bar, document.body.firstChild);
    setFold(folded);
    if (window.App && App.onLang) App.onLang(paint);
  });
})();
</script>`;

let html = read('src/Index.html');
html = html.replace('<?!= publicConfig ?>', JSON.stringify(ctx.PUB).replace(/</g, '\\u003c'));
html = html.replace(/<\?!= include_\('(\w+)'\); \?>/g, (m, f) => read('src/' + f + '.html'));
// Security of the static demo: nothing can be loaded from or sent to another site (no connect-src, no external scripts),
// no <base> or form hijacking, no referrer leaks. Only the page's own scripts run: each one is pinned by its SHA-256
// hash (computed below, once the page is complete), so an injected script would be blocked. Favicon inline (no 404).
// Link preview (articles, chats): description and Open Graph, with a 1200 × 630 screenshot published next to the demo
const SITE = 'https://lsaju.github.io/HelpDesk-Bot/';
const DESC = 'Brisi, a rule-based help-desk assistant (no AI, no running cost) inside a sales dashboard: figures, rankings, comparisons and help in English and Spanish, with the same permissions as the screens. Fictitious data.';
const ALT = 'The Sales Dashboard of a fictitious estate agency with Brisi open on the right, answering how much was billed last month with the figure and the change against last year.';
const META = '\n<meta name="description" content="' + DESC + '">\n<meta property="og:type" content="website">\n<meta property="og:title" content="Brisi · help-desk assistant demo">' +
  '\n<meta property="og:description" content="' + DESC + '">\n<meta property="og:url" content="' + SITE + 'demo/">\n<meta property="og:image" content="' + SITE + 'assets/screenshots/00-og.png">' +
  '\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">' +
  '\n<meta property="og:image:alt" content="' + ALT + '">\n<meta property="og:locale" content="en_GB">\n<meta property="og:locale:alternate" content="es_ES">' +
  '\n<meta name="twitter:card" content="summary_large_image">\n<meta name="twitter:image:alt" content="' + ALT + '">';
const CSP = "default-src 'none'; script-src __SCRIPT_HASHES__; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
const ICON = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0e7c86"/><circle cx="11.5" cy="14" r="3" fill="#fff"/><circle cx="20.5" cy="14" r="3" fill="#fff"/><path d="M10 21q6 5 12 0" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>');
html = html.replace('<meta charset="utf-8">', '');
html = html.replace('<base target="_top">', '<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="' + CSP + '">\n<meta name="referrer" content="no-referrer">\n<link rel="icon" href="' + ICON + '">\n<base target="_top">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + appName(ctx.PUB.defaultLang) + ' · ' + ctx.PUB.companyName + ' · Brisi demo</title>' + META);
html = html.replace('<script>window.PUBLIC_CONFIG', () => mock + '\n<script>window.PUBLIC_CONFIG');   // a function: "$&" in the code is not a replacement pattern
if (/<\?/.test(html)) throw new Error('Unresolved Apps Script scriptlets left');
if (/<script[^>]*\ssrc=/i.test(html) || /\son[a-z]+="/i.test(html)) throw new Error('External scripts or inline handlers would be blocked by the CSP');
const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map(m => "'sha256-" + createHash('sha256').update(m[1], 'utf8').digest('base64') + "'");
html = html.replace('__SCRIPT_HASHES__', [...new Set(hashes)].join(' '));
mkdirSync(join(root, 'demo'), { recursive: true });
writeFileSync(join(root, 'demo/index.html'), html);
console.log('OK demo/index.html (' + Math.round(html.length / 1024) + ' KB)');
