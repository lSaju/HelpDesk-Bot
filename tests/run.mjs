// Brisi test bench. No dependencies: node tests/run.mjs
//   1. Server (src/*.gs): figures against an independent recomputation from the CSV files, permissions, ranking, trend and email.
//   2. Host app (src/App.html): language switch and server error codes shown in the user's language.
//   3. Assistant (src/Brisi*.html): how it understands each question, in English and Spanish
//      (typos, slang, periods, rankings, follow-ups, permissions, help).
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

/* ====================================================================== 1. SERVER */
const S = vm.createContext({ console: { log: console.log, info() {}, warn() {}, error() {} } });   // expected console.error calls do not clutter the output
vm.runInContext(read('tools/gas-shim.js'), S);
['config.example.js', 'src/Config.gs', 'src/Metrics.gs', 'src/Access.gs', 'src/Data.gs', 'src/Code.gs', 'src/BrisiMail.gs', 'src/SampleData.gs']
  .forEach(f => vm.runInContext(read(f), S, { filename: f }));
const run = (code) => vm.runInContext(code, S);
const as = email => { S.__SHIM.user = email; };

// Independent recomputation from the CSV (does not use Metrics.gs)
const csv = read('data/sample/activity.csv').trim().split('\n').slice(1).map(l => l.split(','));
const agentsCsv = read('data/sample/agents.csv').trim().split('\n').slice(1).map(l => l.split(','));
const officeOf = Object.fromEntries(agentsCsv.map(a => [a[0], a[2]]));
const COL = { leads: 2, visits: 3, valuations: 4, listings: 5, offers: 6, closings: 7, fees: 8 };
const sumCsv = (k, from, to, f = () => true) => csv.filter(r => r[0] >= from && r[0] <= to && f(r)).reduce((a, r) => a + Number(r[COL[k]]), 0);

const T = new Date(2026, 9, 15);                                       // fixed "today" for the tests: 15/10/2026
S.T = T;

test('year to date summary = CSV sum', () => {
  const R = run('summary_(SAMPLE_DATA, { year: 2026 }, {}, T)');
  for (const k of Object.keys(COL)) assert.equal(R.totals[k], sumCsv(k, '2026-01-01', '2026-10-15'), k);
  assert.equal(R.to, '2026-10-15');
});
test('last year = same dates one year earlier', () => {
  const R = run('summary_(SAMPLE_DATA, { year: 2026 }, {}, T)');
  assert.equal(R.totals_ly.closings, sumCsv('closings', '2025-01-01', '2025-10-15'));
});
test('separate months: only those months add up', () => {
  const R = run('summary_(SAMPLE_DATA, { year: 2025, months: [3, 10] }, {}, T)');
  assert.equal(R.totals.visits, sumCsv('visits', '2025-03-01', '2025-03-31') + sumCsv('visits', '2025-10-01', '2025-10-31'));
});
test('future days are never counted', () => {
  const R = run('summary_(SAMPLE_DATA, { year: 2026, months: [12] }, {}, T)');
  assert.equal(R.totals.leads, 0);
});
test('ratios: average fee, conversion, listing rate', () => {
  const R = run('summary_(SAMPLE_DATA, { year: 2025 }, {}, T)').totals;
  assert.equal(R.avg_fee, R.fees / R.closings); assert.equal(R.conversion, R.closings / R.visits); assert.equal(R.listing_rate, R.listings / R.valuations);
});
test('filter by office and by agent', () => {
  const R = run('summary_(SAMPLE_DATA, { year: 2025 }, { office: "RIB" }, T)');
  assert.equal(R.totals.fees, sumCsv('fees', '2025-01-01', '2025-12-31', r => officeOf[r[1]] === 'RIB'));
  const A = run('summary_(SAMPLE_DATA, { year: 2025 }, { agent: "A01" }, T)');
  assert.equal(A.totals.listings, sumCsv('listings', '2025-01-01', '2025-12-31', r => r[1] === 'A01'));
});
test('ranking: sorted, every agent visible, sum = total', () => {
  const R = run('ranking_(SAMPLE_DATA, { year: 2025, metric: "listings" }, {}, T)');
  assert.equal(R.rows.length, 12);
  for (let i = 1; i < R.rows.length; i++) assert.ok(R.rows[i - 1].value >= R.rows[i].value);
  assert.equal(R.rows.reduce((a, r) => a + r.value, 0), sumCsv('listings', '2025-01-01', '2025-12-31'));
  const O = run('ranking_(SAMPLE_DATA, { year: 2025, metric: "fees", by: "office" }, {}, T)');
  assert.equal(O.rows.length, 3);
});
test('trend: one value per month up to the current month', () => {
  const R = run('trend_(SAMPLE_DATA, { year: 2026, metric: "closings" }, {}, T)');
  assert.equal(R.months.length, 10);
  assert.equal(R.months[2].value, sumCsv('closings', '2026-03-01', '2026-03-31'));
});
test('unknown figure → error', () => {
  assert.throws(() => run('ranking_(SAMPLE_DATA, { metric: "x" }, {}, T)'), /UNKNOWN_METRIC/);
});

// Permissions (through the public API in Code.gs). Errors are codes; the browser translates them.
test('no access: foreign or unknown domain', () => {
  as('someone@other.example'); assert.equal(run('getSummary({ year: 2025 })').error, 'NO_ACCESS');
  as('unknown@brisahomes.example'); assert.equal(run('getSummary({ year: 2025 })').error, 'NO_ACCESS');
  as(''); assert.equal(run('getBootstrap()').error, 'NO_ACCESS');
});
test('office manager: their office only', () => {
  as('ribera.manager@brisahomes.example');
  const B = run('getBootstrap()');
  assert.equal(B.offices.map(o => o.id).join(), 'RIB'); assert.equal(B.agents.length, 4);
  assert.equal(run('getSummary({ year: 2025, office: "CEN" })').error, 'FORBIDDEN');
  assert.equal(run('getSummary({ year: 2025, agent: "A01" })').error, 'FORBIDDEN');
  assert.equal(run('getRanking({ year: 2025, metric: "visits" })').rows.length, 4);
  assert.ok(B.directory.agents.length === 12, 'the name directory (no figures) is complete');
});
test('agent: their own figures only', () => {
  as('noa.ferrer@brisahomes.example');
  const y = new Date().getFullYear() - 1;
  const R = run('getSummary({ year: ' + y + ' })'), mine = run('getSummary({ year: ' + y + ', agent: "A05" })');
  assert.equal(R.totals.visits, mine.totals.visits);
  assert.equal(run('getSummary({ year: 2025, agent: "A06" })').error, 'FORBIDDEN');
  assert.equal(run('getRanking({ year: 2025, metric: "visits" })').rows.length, 1);
});
test('email: truncates, escapes HTML, is written in DEFAULT_LANG and respects the hourly limit', () => {
  as('management@brisahomes.example');
  const rep = { q: '<script>alert(1)</script>' + 'x'.repeat(400), answer: '<b>hello</b>', history: [{ t: '10:00', who: 'user', text: '<img src=x onerror=alert(1)>' }] };
  S.REP = rep;
  const r = run('sendBrisiReport(REP)');
  assert.equal(r.to, 'data@brisahomes.example');
  const m = S.__SHIM.sent.at(-1);
  assert.ok(!/<script>|<img/.test(m.htmlBody), 'HTML escaped');
  assert.ok(m.htmlBody.includes('&lt;script&gt;'));
  assert.equal(m.cc, 'management@brisahomes.example');
  assert.match(m.subject, /Sales Dashboard · Unresolved question/);
  assert.match(m.htmlBody, /Hello, Analytics Team,/); assert.match(m.body, /QUESTION: «/);
  for (let i = 1; i < 10; i++) run('sendBrisiReport(REP)');
  assert.throws(() => run('sendBrisiReport(REP)'), /RATE_LIMIT/);
});
test('email in Spanish when DEFAULT_LANG is es', () => {
  run('getConfig_.memo = null; BRISI_CONFIG.DEFAULT_LANG = "es";');
  const txt = run('reportText_(sanitizeReport_({ q: "hola" }, { email: "a@b.example", name: "Ana" }, "01/01/2026"), getConfig_())');
  run('BRISI_CONFIG.DEFAULT_LANG = "en"; getConfig_.memo = null;');
  assert.match(txt, /Hola, Equipo de Datos:/); assert.match(txt, /CONSULTA: «hola»/); assert.match(txt, /Panel Comercial/);
});
test('configured texts by language: tr_()', () => {
  assert.equal(run('tr_({ en: "Sales Dashboard", es: "Panel Comercial" }, "es")'), 'Panel Comercial');
  assert.equal(run('tr_({ en: "Sales Dashboard", es: "Panel Comercial" }, "fr")'), 'Sales Dashboard');
  assert.equal(run('tr_("Plain", "es")'), 'Plain');
});

test('maintenance: only the owner or ADMINS', () => {
  as('management@brisahomes.example'); assert.throws(() => run('clearDataCache()'), /NO_ADMIN/);
  as(''); assert.throws(() => run('clearDataCache()'), /NO_ADMIN/);
  as(S.__SHIM.owner); assert.equal(run('clearDataCache()').ok, true);
});
test('include_(): private and only for the HTML files on the list', () => {
  assert.equal(run('typeof include'), 'undefined', 'there is no public include()');
  assert.throws(() => run('include_("Code")'), /NOT_FOUND/);
  assert.throws(() => run('include_("config")'), /NOT_FOUND/);
});
test('per-user sheet read limit (cache misses only)', () => {
  run('getConfig_.memo = null; BRISI_CONFIG.DATA_SOURCE = "sheet"; BRISI_CONFIG.SHEET_READS_PER_USER_PER_HOUR = 2;');
  as('management@brisahomes.example');
  const errs = [1, 2, 3].map(() => { run('loadData_.memo = null'); return run('getSummary({ year: 2025 })').error; });
  run('BRISI_CONFIG.DATA_SOURCE = "sample"; BRISI_CONFIG.SHEET_READS_PER_USER_PER_HOUR = 30; getConfig_.memo = null; loadData_.memo = null;');
  assert.equal(errs[2], 'RATE_LIMIT', 'the third read is stopped');
});
test('unexpected errors: generic code, no internal details', () => {
  as('management@brisahomes.example');
  run('getConfig_.memo = null; BRISI_CONFIG.DATA_SOURCE = "sheet"; loadData_.memo = null;');
  const R = run('getSummary({ year: 2025 })');
  run('BRISI_CONFIG.DATA_SOURCE = "sample"; getConfig_.memo = null; loadData_.memo = null;');
  assert.equal(R.error, 'INTERNAL');
});

/* ====================================================================== 2. HOST APP */
const noop = () => {};
test('host app: English by default, Spanish on demand, error codes translated', () => {
  const H = { console, addEventListener: noop, document: { readyState: 'loading', addEventListener: noop, documentElement: { lang: '' } } };
  H.window = H; H.PUBLIC_CONFIG = run('publicConfig_()');
  vm.runInContext(scriptOf(read('src/App.html')), vm.createContext(H), { filename: 'src/App.html' });
  const App = H.App, seen = [];
  assert.equal(App.lang, 'en');
  assert.equal(App.tr(H.PUBLIC_CONFIG.appName), 'Sales Dashboard');
  assert.equal(App.errorText('FORBIDDEN'), 'You do not have permission to see that data.');
  assert.equal(App.errorText('SOMETHING_ELSE'), App.errorText('INTERNAL'));
  assert.equal(App.TABS.map(t => t.title).join(), 'Summary,Ranking,Trend');
  App.onLang(l => seen.push(l));
  App.setLang('es');
  assert.equal(App.lang, 'es'); assert.equal(seen.join(), 'es');
  assert.equal(App.tr(H.PUBLIC_CONFIG.appName), 'Panel Comercial');
  assert.equal(App.errorText('FORBIDDEN'), 'No tienes permiso para ver esos datos.');
  assert.equal(App.TABS.map(t => t.title).join(), 'Resumen,Ranking,Evolución');
  App.setLang('fr'); assert.equal(App.lang, 'es', 'unknown languages are ignored');
});

/* ====================================================================== 3. ASSISTANT */
const W = { addEventListener: noop, matchMedia: () => ({ matches: true }), console };
W.window = W;
W.document = { readyState: 'loading', addEventListener: noop, querySelector: () => null };
W.navigator = { userAgent: 'node' };
W.PUBLIC_CONFIG = run('publicConfig_()');
as('management@brisahomes.example');
const bootAll = run('getBootstrap()');
W.App = { boot: bootAll, current: { id: 'summary' }, run: noop, go: noop, state: {}, lang: 'en', onLang: noop, errorText: c => c,
  tr: v => (v && typeof v === 'object' ? v[W.App.lang] || v.en : v) };
const C = vm.createContext(W);
['src/BrisiNlu.html', 'src/BrisiKb.html', 'src/BrisiCore.html', 'src/BrisiAdapter.html'].forEach(f => vm.runInContext(scriptOf(read(f)), C, { filename: f }));
const B = W.Brisi, A = W.BrisiAdapter;
const Y = new Date().getFullYear();
const understand = q => {
  const it = B.api.intentOf(q), p = A.plan(it, null), parsed = B.parse(q);
  const best = B.api.search(it.n, it)[0];
  return { n: it.n, plan: p, metric: parsed.metric, scope: parsed.scope, kb: best && best.x.e.id };
};

// Simple figures (answered by the core with the adapter's metrics)
const FIG = [
  // English
  ['how much have we billed this year', 'fees', { year: Y }],
  ['fees in march', 'fees', { months: [3] }],
  ['revenue 2025', 'fees', { year: 2025 }],
  ['how many visits this month', 'visits'],
  ['howmany vistis last week', 'visits'],
  ['viewings yesterday', 'visits'],
  ['how many properties sold this year', 'closings'],
  ['how many deals did we close last month', 'closings'],
  ['closings in october', 'closings', { months: [10] }],
  ['number of listings from january to june', 'listings', { months: [1, 2, 3, 4, 5, 6] }],
  ['new instructions this quarter', 'listings'],
  ['valuations so far this year', 'valuations'],
  ['valautions in may', 'valuations', { months: [5] }],
  ['offers made in 2025', 'offers', { year: 2025 }],
  ['how many leads have we had', 'leads'],
  ['enquiries in september', 'leads', { months: [9] }],
  ['average fee this year', 'avg_fee'],
  ['listing rate', 'listing_rate'],
  ['conversion from visits to closings in 2025', 'conversion', { year: 2025 }],
  ['how r we doing on fees pls', 'fees'],
  ['visits past 30 days', 'visits'],
  ['visits between march and may', 'visits', { months: [3, 4, 5] }],
  // Spanish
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
FIG.forEach(([q, k, s]) => test('figure: ' + q, () => {
  const u = understand(q);
  assert.equal(u.plan, null, 'should not go to figure(): ' + JSON.stringify(u.plan && u.plan.mode));
  assert.equal(u.metric, k, 'normalised: "' + u.n + '"');
  if (s) Object.keys(s).forEach(x => assert.equal(JSON.stringify(u.scope[x]), JSON.stringify(s[x]), x));
}));

// Advanced answers (the adapter's figure())
const ADV = [
  // English
  ['who got the most listings in october', 'rank', 'listings', { by: 'agent' }],
  ['top 3 in fees', 'rank', 'fees', { top: 3 }],
  ['office ranking by closings', 'rank', 'closings', { by: 'office' }],
  ['which office has billed the most this year', 'rank', 'fees', { by: 'office' }],
  ['worst agents in visits', 'rank', 'visits', { low: true }],
  ['leaderboard', 'rank', 'fees'],
  ['lucia vs hugo in vistis this year', 'vs', 'visits'],
  ['compare centro and ribera on closings', 'vs', 'closings'],
  ['listings by noa in march', 'one', 'listings'],
  ['howmany visits did lucia do in march?', 'one', 'visits'],        // the README example
  ['how much has the alameda office billed', 'one', 'fees'],
  ['closings trend this year', 'trend', 'closings'],
  ['visits month by month', 'trend', 'visits'],
  ['best month for fees', 'best', 'fees'],
  ['worst month for listings for iker', 'best', 'listings'],
  // Spanish
  ['quien ha captado mas en octubre', 'rank', 'listings', { by: 'agent' }],
  ['top 3 en honorarios', 'rank', 'fees', { top: 3 }],
  ['ranking de oficinas por cierres', 'rank', 'closings', { by: 'office' }],
  ['que oficina ha facturado mas este año', 'rank', 'fees', { by: 'office' }],
  ['peores agentes en visitas', 'rank', 'visits', { low: true }],
  ['ranking', 'rank', 'fees'],
  ['lucia vs hugo en visitas', 'vs', 'visits'],
  ['compara centro y ribera en cierres', 'vs', 'closings'],
  ['captaciones de noa en marzo', 'one', 'listings'],
  ['cuantasvisitas a echo lucia en marzo?', 'one', 'visits'],
  ['cuanto ha facturado la oficina alameda', 'one', 'fees'],
  ['evolucion de los cierres este año', 'trend', 'closings'],
  ['visitas mes a mes', 'trend', 'visits'],
  ['mejor mes en honorarios', 'best', 'fees'],
  ['peor mes de captaciones de iker', 'best', 'listings'],
];
ADV.forEach(([q, mode, k, extra]) => test('advanced: ' + q, () => {
  const u = understand(q);
  assert.ok(u.plan && !u.plan.deny, 'should go to figure(); normalised: "' + u.n + '"');
  assert.equal(u.plan.mode, mode); assert.equal(u.plan.m.k, k);
  if (extra) Object.keys(extra).forEach(x => assert.equal(u.plan[x], extra[x], x));
}));
const followUp = (first, next) => { const f = A.plan(B.api.intentOf(first), null); return A.plan(B.api.intentOf(next), { m: f.m, mode: f.mode, e: f.ent }); };
test('follow-up: "and in October?" reuses the figure and the agent', () => {
  const p = followUp('listings by noa in march', 'and in october?');
  assert.equal(p.m.k, 'listings'); assert.equal(p.ent.agents[0].name, 'Noa Ferrer');
  assert.equal(followUp('listings by noa in march', 'what about hugo?').ent.agents[0].name, 'Hugo Serrano');
  assert.equal(followUp('visits by lucia this year', 'and hugo?').ent.agents[0].name, 'Hugo Serrano');
});
test('follow-up in Spanish: "¿y en octubre?", "¿y hugo?", "¿y de Hugo?"', () => {
  const p = followUp('captaciones de noa en marzo', '¿y en octubre?');
  assert.equal(p.m.k, 'listings'); assert.equal(p.ent.agents[0].name, 'Noa Ferrer');
  assert.equal(followUp('captaciones de noa en marzo', '¿y hugo?').ent.agents[0].name, 'Hugo Serrano');
  assert.equal(followUp('captaciones de noa en marzo', '¿y de hugo?').ent.agents[0].name, 'Hugo Serrano');
});
test('follow-up across languages: a Spanish question, then "and hugo?"', () => {
  assert.equal(followUp('captaciones de noa en marzo', 'and hugo?').ent.agents[0].name, 'Hugo Serrano');
});

// Help (knowledge base)
const KB = [
  // English
  ['what is a listing', 'm_listings'],
  ['how is the average fee calculated', 'm_avg_fee'],
  ['where do i see the conversion', 'm_conversion'],
  ['why cant i see other offices', 'gen_access'],
  ['when is the data refreshed', 'gen_refresh'],
  ['are you an ai?', 'gen_brisi'],
  ['what are the grey bars', 'ev_grey'],
  ['can i export to excel', 'proc_export'],
  ['where does the data come from', 'gen_sources'],
  ['how do i change the language', 'gen_lang'],
  // Spanish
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
KB.forEach(([q, id]) => test('help: ' + q, () => {
  const u = understand(q);
  assert.equal(u.plan, null);
  assert.equal(u.kb, id, 'normalised: "' + u.n + '"');
}));
test('the knowledge base is complete in both languages', () => {
  for (const e of W.BRISI_KB) for (const f of ['title', 'what', 'how', 'where']) assert.ok(e[f].en && e[f].es, e.id + '.' + f);
});

// Permissions in the assistant (answers follow the interface language)
const asUser = email => { as(email); W.App.boot = run('getBootstrap()'); };
test('permissions: an agent cannot ask for rankings or other people\'s figures', () => {
  asUser('noa.ferrer@brisahomes.example');
  assert.match(A.plan(B.api.intentOf('who got the most listings'), null).deny, /As an agent/);
  assert.match(A.plan(B.api.intentOf('quien ha captado mas'), null).deny, /As an agent/, 'Spanish question, English interface');
  assert.match(A.plan(B.api.intentOf('visits by lucia'), null).deny, /Lucía Navarro/);
  assert.match(A.guard(null, null, B.api.intentOf('closings by office').n), /agent/);
  assert.equal(A.plan(B.api.intentOf('my visits this month'), null), null, 'their own figures: yes');
  assert.equal(A.plan(B.api.intentOf('mis visitas de este mes'), null), null, 'their own figures: yes');
  W.App.lang = 'es';
  assert.match(A.plan(B.api.intentOf('quien ha captado mas'), null).deny, /Como agente/);
  W.App.lang = 'en';
});
test('permissions: an office manager cannot compare offices or see other offices\' agents', () => {
  asUser('ribera.manager@brisahomes.example');
  assert.match(A.plan(B.api.intentOf('office ranking'), null).deny, /office manager/);
  assert.match(A.plan(B.api.intentOf('ranking de oficinas'), null).deny, /office manager/);
  assert.match(A.plan(B.api.intentOf('fees by hugo'), null).deny, /Hugo Serrano/);
  const p = A.plan(B.api.intentOf('who has done the most visits'), null);
  assert.ok(p && !p.deny && p.mode === 'rank', 'a ranking of their own agents: yes');
});
test('examples and capabilities by level and language', () => {
  asUser('noa.ferrer@brisahomes.example');
  const ex = ['How many visits have I done this month?', 'What was my best month for listings?', '¿Cuántas visitas llevo este mes?', '¿Cuál ha sido mi mejor mes en captaciones?'];
  assert.ok(ex.map(q => A.plan(B.api.intentOf(q), null)).every(p => !p || !p.deny), 'an agent can ask their own examples');
});
test('the core does not "correct" proper names', () => {
  asUser('management@brisahomes.example');
  assert.match(B.api.intentOf('visits by irene campos').n, /irene campos/);
  assert.match(B.api.intentOf('visitas de irene campos').n, /irene campos/);
});
test('answers follow the interface language: period labels', () => {
  W.App.lang = 'es'; const es = B.api.period('visitas ultimos 7 dias').label;
  W.App.lang = 'en'; const en = B.api.period('visits last 7 days').label;
  assert.equal(es, 'últimos 7 días'); assert.equal(en, 'last 7 days');
});

console.log(`\n${ok} tests passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
