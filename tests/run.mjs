// Banco de pruebas de Brisi. Sin dependencias: node tests/run.mjs
//   1. Servidor (src/*.gs): cifras contra un recálculo independiente desde los CSV, permisos, ranking, evolución y correo.
//   2. Asistente (src/Brisi*.html): cómo entiende cada pregunta (faltas, jerga, periodos, rankings, permisos, ayuda).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(root, p), 'utf8');
const scriptOf = html => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');
let ok = 0, fail = 0;
const test = (name, fn) => { try { fn(); ok++; } catch (e) { fail++; console.log('✗ ' + name + '\n   ' + String(e.message).split('\n').join('\n   ')); } };

/* ====================================================================== 1. SERVIDOR */
const S = vm.createContext({ console: { log: console.log, info() {}, warn() {}, error() {} } });   // los console.error esperados no ensucian la salida
vm.runInContext(read('tools/gas-shim.js'), S);
['config.example.js', 'src/Config.gs', 'src/Metrics.gs', 'src/Access.gs', 'src/Data.gs', 'src/Code.gs', 'src/BrisiMail.gs', 'src/SampleData.gs']
  .forEach(f => vm.runInContext(read(f), S, { filename: f }));
const run = (code) => vm.runInContext(code, S);
const as = email => { S.__SHIM.user = email; };

// Recálculo independiente desde el CSV (no usa Metrics.gs)
const csv = read('data/sample/activity.csv').trim().split('\n').slice(1).map(l => l.split(','));
const agentsCsv = read('data/sample/agents.csv').trim().split('\n').slice(1).map(l => l.split(','));
const officeOf = Object.fromEntries(agentsCsv.map(a => [a[0], a[2]]));
const COL = { leads: 2, visits: 3, valuations: 4, listings: 5, offers: 6, closings: 7, fees: 8 };
const sumCsv = (k, from, to, f = () => true) => csv.filter(r => r[0] >= from && r[0] <= to && f(r)).reduce((a, r) => a + Number(r[COL[k]]), 0);

const T = new Date(2026, 9, 15);                                       // «hoy» fijo para las pruebas: 15/10/2026
S.T = T;
const data = run('SAMPLE_DATA');

test('resumen del año hasta hoy = suma del CSV', () => {
  const R = run('summary_(SAMPLE_DATA, { year: 2026 }, {}, T)');
  for (const k of Object.keys(COL)) assert.equal(R.totals[k], sumCsv(k, '2026-01-01', '2026-10-15'), k);
  assert.equal(R.to, '2026-10-15');
});
test('año anterior = mismas fechas un año antes', () => {
  const R = run('summary_(SAMPLE_DATA, { year: 2026 }, {}, T)');
  assert.equal(R.totals_ly.closings, sumCsv('closings', '2025-01-01', '2025-10-15'));
});
test('meses sueltos: solo suman esos meses', () => {
  const R = run('summary_(SAMPLE_DATA, { year: 2025, months: [3, 10] }, {}, T)');
  assert.equal(R.totals.visits, sumCsv('visits', '2025-03-01', '2025-03-31') + sumCsv('visits', '2025-10-01', '2025-10-31'));
});
test('nunca cuenta días futuros', () => {
  const R = run('summary_(SAMPLE_DATA, { year: 2026, months: [12] }, {}, T)');
  assert.equal(R.totals.leads, 0);
});
test('ratios: ticket medio, conversión, tasa de captación', () => {
  const R = run('summary_(SAMPLE_DATA, { year: 2025 }, {}, T)').totals;
  assert.equal(R.avg_fee, R.fees / R.closings); assert.equal(R.conversion, R.closings / R.visits); assert.equal(R.listing_rate, R.listings / R.valuations);
});
test('filtro por oficina y por agente', () => {
  const R = run('summary_(SAMPLE_DATA, { year: 2025 }, { office: "RIB" }, T)');
  assert.equal(R.totals.fees, sumCsv('fees', '2025-01-01', '2025-12-31', r => officeOf[r[1]] === 'RIB'));
  const A = run('summary_(SAMPLE_DATA, { year: 2025 }, { agent: "A01" }, T)');
  assert.equal(A.totals.listings, sumCsv('listings', '2025-01-01', '2025-12-31', r => r[1] === 'A01'));
});
test('ranking: ordenado, todos los agentes visibles, suma = total', () => {
  const R = run('ranking_(SAMPLE_DATA, { year: 2025, metric: "listings" }, {}, T)');
  assert.equal(R.rows.length, 12);
  for (let i = 1; i < R.rows.length; i++) assert.ok(R.rows[i - 1].value >= R.rows[i].value);
  assert.equal(R.rows.reduce((a, r) => a + r.value, 0), sumCsv('listings', '2025-01-01', '2025-12-31'));
  const O = run('ranking_(SAMPLE_DATA, { year: 2025, metric: "fees", by: "office" }, {}, T)');
  assert.equal(O.rows.length, 3);
});
test('evolución: un valor por mes hasta el mes actual', () => {
  const R = run('trend_(SAMPLE_DATA, { year: 2026, metric: "closings" }, {}, T)');
  assert.equal(R.months.length, 10);
  assert.equal(R.months[2].value, sumCsv('closings', '2026-03-01', '2026-03-31'));
});
test('cifra desconocida → error', () => {
  assert.throws(() => run('ranking_(SAMPLE_DATA, { metric: "x" }, {}, T)'), /UNKNOWN_METRIC/);
});

// Permisos (a través de la API pública de Code.gs)
test('sin acceso: dominio ajeno o desconocido', () => {
  as('alguien@otro.example'); assert.match(run('getSummary({ year: 2025 })').error, /acceso/);
  as('desconocido@brisahomes.example'); assert.match(run('getSummary({ year: 2025 })').error, /acceso/);
  as(''); assert.match(run('getBootstrap()').error, /acceso/);
});
test('responsable de oficina: solo su oficina', () => {
  as('resp.ribera@brisahomes.example');
  const B = run('getBootstrap()');
  assert.equal(B.offices.map(o => o.id).join(), 'RIB'); assert.equal(B.agents.length, 4);
  assert.match(run('getSummary({ year: 2025, office: "CEN" })').error, /permiso/);
  assert.match(run('getSummary({ year: 2025, agent: "A01" })').error, /permiso/);
  assert.equal(run('getRanking({ year: 2025, metric: "visits" })').rows.length, 4);
  assert.ok(B.directory.agents.length === 12, 'el directorio de nombres (sin cifras) es completo');
});
test('agente: solo sus cifras', () => {
  as('noa.ferrer@brisahomes.example');
  const y = new Date().getFullYear() - 1;
  const R = run('getSummary({ year: ' + y + ' })'), mine = run('getSummary({ year: ' + y + ', agent: "A05" })');
  assert.equal(R.totals.visits, mine.totals.visits);
  assert.match(run('getSummary({ year: 2025, agent: "A06" })').error, /permiso/);
  assert.equal(run('getRanking({ year: 2025, metric: "visits" })').rows.length, 1);
});
test('correo: recorta, escapa el HTML y respeta el límite por hora', () => {
  as('direccion@brisahomes.example');
  const rep = { q: '<script>alert(1)</script>' + 'x'.repeat(400), answer: '<b>hola</b>', history: [{ t: '10:00', who: 'user', text: '<img src=x onerror=alert(1)>' }] };
  S.REP = rep;
  const r = run('sendBrisiReport(REP)');
  assert.equal(r.to, 'datos@brisahomes.example');
  const m = S.__SHIM.sent.at(-1);
  assert.ok(!/<script>|<img/.test(m.htmlBody), 'HTML escapado');
  assert.ok(m.htmlBody.includes('&lt;script&gt;'));
  assert.equal(m.cc, 'direccion@brisahomes.example');
  for (let i = 1; i < 10; i++) run('sendBrisiReport(REP)');
  assert.throws(() => run('sendBrisiReport(REP)'), /muchas consultas/);
});

test('mantenimiento: solo el propietario o ADMINS', () => {
  as('direccion@brisahomes.example'); assert.throws(() => run('clearDataCache()'), /NO_ADMIN/);
  as(''); assert.throws(() => run('clearDataCache()'), /NO_ADMIN/);
  as(S.__SHIM.owner); assert.equal(run('clearDataCache()').ok, true);
});
test('include_(): privada y solo con los archivos HTML de la lista', () => {
  assert.equal(run('typeof include'), 'undefined', 'no hay include() pública');
  assert.throws(() => run('include_("Code")'), /NOT_FOUND/);
  assert.throws(() => run('include_("config")'), /NOT_FOUND/);
});
test('límite de lecturas de la hoja por usuario (solo fallos de caché)', () => {
  run('getConfig_.memo = null; BRISI_CONFIG.DATA_SOURCE = "sheet"; BRISI_CONFIG.SHEET_READS_PER_USER_PER_HOUR = 2;');
  as('direccion@brisahomes.example');
  const errs = [1, 2, 3].map(() => { run('loadData_.memo = null'); return run('getSummary({ year: 2025 })').error; });
  run('BRISI_CONFIG.DATA_SOURCE = "sample"; BRISI_CONFIG.SHEET_READS_PER_USER_PER_HOUR = 30; getConfig_.memo = null; loadData_.memo = null;');
  assert.match(errs[2], /Demasiadas consultas/, 'la tercera lectura se frena');
});
test('errores imprevistos: mensaje genérico, sin detalles internos', () => {
  as('direccion@brisahomes.example');
  run('getConfig_.memo = null; BRISI_CONFIG.DATA_SOURCE = "sheet"; loadData_.memo = null;');
  const R = run('getSummary({ year: 2025 })');
  run('BRISI_CONFIG.DATA_SOURCE = "sample"; getConfig_.memo = null; loadData_.memo = null;');
  assert.match(R.error, /No he podido calcular/); assert.ok(!/SPREADSHEET|hoja/i.test(R.error));
});

/* ====================================================================== 2. ASISTENTE */
const noop = () => {};
const W = { addEventListener: noop, matchMedia: () => ({ matches: true }), console };
W.window = W;
W.document = { readyState: 'loading', addEventListener: noop, querySelector: () => null };
W.navigator = { userAgent: 'node' };
W.PUBLIC_CONFIG = run('publicConfig_()');
as('direccion@brisahomes.example');
const bootAll = run('getBootstrap()');
W.App = { boot: bootAll, current: { id: 'resumen' }, run: noop, go: noop, state: {} };
const C = vm.createContext(W);
['src/BrisiNlu.html', 'src/BrisiKb.html', 'src/BrisiCore.html', 'src/BrisiAdapter.html'].forEach(f => vm.runInContext(scriptOf(read(f)), C, { filename: f }));
const B = W.Brisi, A = W.BrisiAdapter;
const Y = new Date().getFullYear();
const understand = q => {
  const it = B.api.intentOf(q), p = A.plan(it, null), parsed = B.parse(q);
  const best = B.api.search(it.n, it)[0];
  return { n: it.n, plan: p, metric: parsed.metric, scope: parsed.scope, kb: best && best.x.e.id };
};

// Cifras simples (las responde el núcleo con las métricas del adaptador)
const FIG = [
  ['cuanto hemos facturado este año', 'fees', { year: Y }],
  ['cuánto hemos facturao en marzo', 'fees', { months: [3] }],
  ['honorarios de 2025', 'fees', { year: 2025 }],
  ['cuantas visitas llevamos este mes', 'visits'],
  ['cuantasvisitas la semana pasada', 'visits'],
  ['bisitas de ayer', 'visits'],
  ['cuantos pisos hemos vendido este año', 'closings'],
  ['cierres en octubre', 'closings', { months: [10] }],
  ['nº de captaciones de enero a junio', 'listings', { months: [1, 2, 3, 4, 5, 6] }],
  ['cuantos encargos nuevos este trimestre', 'listings'],
  ['pisos captados el mes pasado', 'listings'],
  ['tasaciones este año', 'valuations'],
  ['balorasiones en mayo', 'valuations', { months: [5] }],
  ['ofertas presentadas en 2025', 'offers', { year: 2025 }],
  ['cuantos leads hemos recibido', 'leads'],
  ['posibles compradores en septiembre', 'leads', { months: [9] }],
  ['ticket medio de este año', 'avg_fee'],
  ['tasa de captacion', 'listing_rate'],
  ['conversion de visitas a cierres en 2025', 'conversion', { year: 2025 }],
  ['q tal vamos de honorarios xfa', 'fees'],
  ['visitas ultimos 30 dias', 'visits'],
];
FIG.forEach(([q, k, s]) => test('cifra: ' + q, () => {
  const u = understand(q);
  assert.equal(u.plan, null, 'no debería ir a figure(): ' + JSON.stringify(u.plan && u.plan.mode));
  assert.equal(u.metric, k, 'normalizada: «' + u.n + '»');
  if (s) Object.keys(s).forEach(x => assert.equal(JSON.stringify(u.scope[x]), JSON.stringify(s[x]), x));
}));

// Respuestas avanzadas (figure() del adaptador)
const ADV = [
  ['quien ha captado mas en octubre', 'rank', 'listings', { by: 'agent' }],
  ['top 3 en honorarios', 'rank', 'fees', { top: 3 }],
  ['ranking de oficinas por cierres', 'rank', 'closings', { by: 'office' }],
  ['que oficina ha facturado mas este año', 'rank', 'fees', { by: 'office' }],
  ['peores agentes en visitas', 'rank', 'visits', { low: true }],
  ['ranking', 'rank', 'fees'],
  ['lucia vs hugo en visitas', 'vs', 'visits'],
  ['compara centro y ribera en cierres', 'vs', 'closings'],
  ['captaciones de noa en marzo', 'one', 'listings'],
  ['cuantasvisitas a echo lucia en marzo?', 'one', 'visits'],          // el ejemplo del README
  ['cuanto ha facturado la oficina alameda', 'one', 'fees'],
  ['evolucion de los cierres este año', 'trend', 'closings'],
  ['visitas mes a mes', 'trend', 'visits'],
  ['mejor mes en honorarios', 'best', 'fees'],
  ['peor mes de captaciones de iker', 'best', 'listings'],
];
ADV.forEach(([q, mode, k, extra]) => test('avanzada: ' + q, () => {
  const u = understand(q);
  assert.ok(u.plan && !u.plan.deny, 'debería ir a figure(); normalizada: «' + u.n + '»');
  assert.equal(u.plan.mode, mode); assert.equal(u.plan.m.k, k);
  if (extra) Object.keys(extra).forEach(x => assert.equal(u.plan[x], extra[x], x));
}));
test('seguimiento: «¿y en octubre?» reutiliza la cifra y el agente', () => {
  const first = A.plan(B.api.intentOf('captaciones de noa en marzo'), null);
  const p = A.plan(B.api.intentOf('¿y en octubre?'), { m: first.m, mode: first.mode, e: first.ent });
  assert.equal(p.m.k, 'listings'); assert.equal(p.ent.agents[0].name, 'Noa Ferrer');
  const q = A.plan(B.api.intentOf('¿y hugo?'), { m: first.m, mode: first.mode, e: first.ent });
  assert.equal(q.ent.agents[0].name, 'Hugo Serrano');
});

// Ayuda (base de conocimiento)
const KB = [
  ['que es una captacion', 'm_listings'],
  ['como se calcula el ticket medio', 'm_avg_fee'],
  ['donde veo la conversion', 'm_conversion'],
  ['por que no veo otras oficinas', 'gen_access'],
  ['cuando se actualizan los datos', 'gen_refresh'],
  ['diferencia entre valoracion y captacion', 'diff_val_list'],
  ['eres una ia?', 'gen_brisi'],
  ['me he equivocado al apuntar una visita', 'proc_fix'],
  ['que son las barras grises', 'ev_grey'],
  ['puedo exportar a excel', 'proc_export'],
  ['que significa el porcentaje en rojo', 'res_delta'],
  ['de donde salen los datos', 'gen_sources'],
];
KB.forEach(([q, id]) => test('ayuda: ' + q, () => {
  const u = understand(q);
  assert.equal(u.plan, null);
  assert.equal(u.kb, id, 'normalizada: «' + u.n + '»');
}));

// Permisos en el asistente
const asUser = email => { as(email); W.App.boot = run('getBootstrap()'); };
test('permisos: un agente no pide rankings ni cifras de otros', () => {
  asUser('noa.ferrer@brisahomes.example');
  assert.match(A.plan(B.api.intentOf('quien ha captado mas'), null).deny, /agente/);
  assert.match(A.plan(B.api.intentOf('visitas de lucia'), null).deny, /Lucía Navarro/);
  assert.match(A.guard(null, null, B.api.intentOf('cierres por oficina').n), /agente/);
  assert.equal(A.plan(B.api.intentOf('mis visitas de este mes'), null), null, 'sus propias cifras: sí');
});
test('permisos: un responsable no compara oficinas ni ve agentes de otras', () => {
  asUser('resp.ribera@brisahomes.example');
  assert.match(A.plan(B.api.intentOf('ranking de oficinas'), null).deny, /oficina/);
  assert.match(A.plan(B.api.intentOf('honorarios de hugo'), null).deny, /Hugo Serrano/);
  const p = A.plan(B.api.intentOf('quien ha hecho mas visitas'), null);
  assert.ok(p && !p.deny && p.mode === 'rank', 'ranking de sus agentes: sí');
});
test('ejemplos y capacidades según el nivel', () => {
  asUser('noa.ferrer@brisahomes.example');
  const plans = ['¿Cuántas visitas llevo este mes?', '¿Cuál ha sido mi mejor mes en captaciones?'].map(q => A.plan(B.api.intentOf(q), null));
  assert.ok(plans.every(p => !p || !p.deny), 'un agente puede pedir sus propios ejemplos');
});
test('seguimiento con preposición: «¿y de Hugo?»', () => {
  asUser('direccion@brisahomes.example');
  const first = A.plan(B.api.intentOf('captaciones de noa en marzo'), null);
  const p = A.plan(B.api.intentOf('¿y de hugo?'), { m: first.m, mode: first.mode, e: first.ent });
  assert.equal(p.m.k, 'listings'); assert.equal(p.ent.agents[0].name, 'Hugo Serrano');
});
test('el núcleo no «corrige» nombres propios', () => {
  asUser('direccion@brisahomes.example');
  assert.match(B.api.intentOf('visitas de irene campos').n, /irene campos/);
});

console.log(`\n${ok} pruebas correctas, ${fail} fallidas`);
process.exit(fail ? 1 : 0);
