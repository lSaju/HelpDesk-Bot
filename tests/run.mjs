// Brisi test bench. No dependencies: node tests/run.mjs
//   1. Server (src/*.gs): figures against an independent recomputation from the CSV files, the synthetic data, permissions
//      (fail-closed), request cleaning, ranking, trend and email.
//   2. Host app (src/App.html): language switch, server error codes in the user's language, "Go to" presets.
//   3. Assistant (src/Brisi*.html): periods on several "today" dates, and a regression suite of question → expected decision
//      (tests/cases.mjs) in English and Spanish for the three user levels, with typos, follow-ups and small talk.
//   4. Showcase: every example and capability Brisi advertises gives a non-zero answer on awkward dates
//      (1 January, the first week of January, 2 March, 29 February, a Monday, a Sunday).
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import CASES, { FOLLOWUPS, ROUND3_CHECKS } from './cases.mjs';
import ROUND3 from './round3.mjs';
import { round4 } from './round4.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(root, p), 'utf8');
const scriptOf = html => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');
let ok = 0, fail = 0;
const test = (name, fn) => { try { fn(); ok++; } catch (e) { fail++; console.log('✗ ' + name + '\n   ' + String(e.message).split('\n').join('\n   ')); } };
const SERVER = ['config.example.js', 'src/Config.gs', 'src/Metrics.gs', 'src/Access.gs', 'src/Data.gs', 'src/Code.gs', 'src/BrisiMail.gs', 'src/BrisiLearn.gs', 'src/SampleData.gs'];
const CLIENT = ['src/BrisiNlu.html', 'src/BrisiKb.html', 'src/BrisiCore.html', 'src/BrisiAdapter.html'];
/** Replaces Date in a context so that "now" is a fixed moment (new Date() and Date.now()); new Date(y, m, d) still works. */
const fakeDate = (ctx, when) => vm.runInContext(`(function(){const R=Date, F=${+when}; class D extends R{constructor(...a){if(a.length)super(...a);else super(F);} static now(){return F;}} globalThis.Date=D;})()`, ctx);
const day = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12, 0, 0); };

function server(when) {
  const S = vm.createContext({ console: { log: console.log, info() {}, warn() {}, error() {} } });   // expected console.error calls do not clutter the output
  if (when) fakeDate(S, when);
  vm.runInContext(read('tools/gas-shim.js'), S);
  SERVER.forEach(f => vm.runInContext(read(f), S, { filename: f }));
  return S;
}
const noop = () => {};
function client(S, email, lang = 'en', when) {
  S.__SHIM.user = email;
  const run = c => vm.runInContext(c, S);
  const W = { addEventListener: noop, matchMedia: () => ({ matches: true }), console };
  W.window = W; W.document = { readyState: 'loading', addEventListener: noop, querySelector: () => null }; W.navigator = { userAgent: 'node' };
  W.PUBLIC_CONFIG = run('publicConfig_()');
  W.App = { boot: run('getBootstrap()'), current: { id: 'summary' }, run: noop, go: noop, state: {}, lang, onLang: noop, errorText: c => c,
    tr: v => (v && typeof v === 'object' ? v[W.App.lang] || v.en : v) };
  const C = vm.createContext(W);
  if (when) fakeDate(C, when);
  CLIENT.forEach(f => vm.runInContext(scriptOf(read(f)), C, { filename: f }));
  return W;
}

/* ====================================================================== 1. SERVER */
const S = server(null);
const run = code => vm.runInContext(code, S);
const as = email => { S.__SHIM.user = email; };
const resetConfig = () => run('getConfig_.memo = null; loadData_.memo = null;');

// Independent recomputation from the CSV (does not use Metrics.gs). The CSV is tools/generate-sample-data.mjs output (2023–2026).
const csv = read('data/sample/activity.csv').trim().split(/\r?\n/).slice(1).map(l => l.split(','));
const agentsCsv = read('data/sample/agents.csv').trim().split(/\r?\n/).slice(1).map(l => l.split(','));
const officesCsv = read('data/sample/offices.csv').trim().split(/\r?\n/).slice(1).map(l => l.split(','));
const officeOf = Object.fromEntries(agentsCsv.map(a => [a[0], a[2]]));
const COL = { leads: 2, visits: 3, valuations: 4, listings: 5, offers: 6, closings: 7, fees: 8 };
const sumCsv = (k, from, to, f = () => true) => csv.filter(r => r[0] >= from && r[0] <= to && f(r)).reduce((a, r) => a + Number(r[COL[k]]), 0);
run('var D = sampleSet_(2023, 2026);');
run('D.activity = D.activity.filter(function (r) { return r[0] <= ' + JSON.stringify(csv[csv.length - 1][0]) + '; });');   // the CSV is a snapshot up to the day before it was generated
S.T = new Date(2026, 9, 15);                                           // fixed "today" for the server tests: 15/10/2026

test('the CSV files are exactly what the generator produces', () => {
  assert.equal(run('D.activity.length'), csv.length);
  assert.equal(run('D.agents.length'), agentsCsv.length); assert.equal(run('D.offices.length'), officesCsv.length);
  const sum = run('D.activity.reduce(function (a, r) { return a + r[8] * 7 + r[3]; }, 0)');
  assert.equal(sum, csv.reduce((a, r) => a + Number(r[8]) * 7 + Number(r[3]), 0));
  assert.equal(run('D.activity[1234].join()'), csv[1234].join());
});
test('synthetic data: 6 offices, 30 agents, every agent active every year, real calendar', () => {
  assert.equal(officesCsv.length, 6); assert.equal(agentsCsv.length, 30);
  for (const o of officesCsv) assert.equal(agentsCsv.filter(a => a[2] === o[0]).length, 5, o[0]);
  for (const y of [2023, 2024, 2025, 2026]) for (const a of agentsCsv) assert.ok(csv.some(r => r[1] === a[0] && r[0].startsWith(y + '-')), a[0] + ' ' + y);
  assert.ok(!csv.some(r => /-(01-01|12-25)$/.test(r[0])), 'no activity on 1 Jan or 25 Dec');
  assert.ok(!csv.some(r => day(r[0]).getDay() === 0), 'no activity on Sundays');
  assert.ok(csv.some(r => r[0] === '2024-02-29') && !csv.some(r => /^(2023|2025|2026)-02-29/.test(r[0])), '29 February only in leap years');
  for (const r of csv) { assert.ok(+r[7] <= +r[6] + 3 && +r[2] >= 0 && +r[8] >= 0 && (+r[7] === 0 ? +r[8] === 0 : +r[8] > 0), 'coherent row ' + r.join()); }
  const k = new Set(csv.map(r => r[0] + r[1])); assert.equal(k.size, csv.length, 'one row per agent and day');
});
test('synthetic data is deterministic and the same for any range that contains a year', () => {
  assert.equal(run('JSON.stringify(sampleSet_(2025, 2026).activity.filter(function (r) { return r[0] < "2025-02-01"; }))'),
    run('JSON.stringify(D.activity.filter(function (r) { return r[0] >= "2025-01-01" && r[0] < "2025-02-01"; }))'));
});
test('year to date summary = CSV sum', () => {
  const R = run('summary_(D, { year: 2026 }, {}, T)');
  for (const k of Object.keys(COL)) assert.equal(R.totals[k], sumCsv(k, '2026-01-01', '2026-10-15'), k);
  assert.equal(R.to, '2026-10-15'); assert.equal(R.future, false);
});
test('last year = same dates one year earlier', () => {
  const R = run('summary_(D, { year: 2026 }, {}, T)');
  assert.equal(R.totals_ly.closings, sumCsv('closings', '2025-01-01', '2025-10-15'));
});
test('last year for a week or less: 364 days back, so the same weekdays are compared', () => {
  assert.equal(JSON.stringify(run('previousYearRange_({ from: "2026-10-12", to: "2026-10-18" })')), JSON.stringify({ from: '2025-10-13', to: '2025-10-19', aligned: true }));
  const d = run('previousYearRange_({ from: "2026-10-15", to: "2026-10-15" })').from; assert.equal(new Date(d + 'T12:00').getDay(), 4, 'a Thursday against a Thursday');
});
test('last year for a month: month ends stay month ends in leap years', () => {
  assert.equal(run('previousYearRange_({ from: "2025-02-01", to: "2025-02-28" })').to, '2024-02-29');
  assert.equal(run('previousYearRange_({ from: "2024-02-01", to: "2024-02-29" })').to, '2023-02-28');
  assert.equal(run('previousYearRange_({ from: "2026-03-01", to: "2026-03-15" })').to, '2025-03-15');
});
test('before the first year with data there is nothing to compare with: null, never "up from 0"', () => {
  const R = run('summary_(D, { year: 2023 }, {}, T)');
  assert.equal(R.totals_ly.visits, null); assert.equal(R.totals_ly.conversion, null); assert.ok(R.totals.visits > 0);
  assert.ok(run('summary_(D, { year: 2024 }, {}, T)').totals_ly.visits > 0);
  assert.equal(run('trend_(D, { year: 2023, metric: "visits" }, {}, T)').months[0].value_ly, null);
});
test('ranking rows carry the base of a ratio (to warn about small bases)', () => {
  const R = run('ranking_(D, { year: 2025, metric: "conversion" }, {}, T)');
  assert.ok(R.rows.every(r => typeof r.base === 'number' && r.base > 0));
  assert.equal(run('ranking_(D, { year: 2025, metric: "visits" }, {}, T)').rows[0].base, null);
});
test('realistic synthetic data: listings come from valuations (30–50 %), more listings than closings, steady years', () => {
  const tot = {}; for (const r of csv) { const y = r[0].slice(0, 4); const t = tot[y] = tot[y] || { v: 0, l: 0, c: 0, f: 0 }; t.v += +r[4]; t.l += +r[5]; t.c += +r[7]; t.f += +r[8]; }
  for (const y of ['2023', '2024', '2025', '2026']) {
    const t = tot[y]; assert.ok(t.l / t.v > 0.3 && t.l / t.v < 0.5, y + ' listing rate ' + t.l / t.v); assert.ok(t.l > t.c * 1.5, y + ' listings vs closings');
    if (y > '2023') { const p = tot[String(y - 1)]; assert.ok(Math.abs(t.f / p.f - 1) < 0.25 && Math.abs(t.c / p.c - 1) < 0.25, y + ' year on year'); }
  }
  for (const r of csv) assert.ok(+r[5] <= +r[4], 'no more listings than valuations in a row ' + r.join());
});
test('separate months: only those months add up', () => {
  const R = run('summary_(D, { year: 2025, months: [3, 10] }, {}, T)');
  assert.equal(R.totals.visits, sumCsv('visits', '2025-03-01', '2025-03-31') + sumCsv('visits', '2025-10-01', '2025-10-31'));
});
test('separate months inside a date range: the last 12 months without August', () => {
  const R = run('summary_(D, { from: "2025-10-16", to: "2026-10-15", months: [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12] }, {}, T)'), noAug = r => r[0].slice(5, 7) !== '08';
  assert.equal(R.totals.visits, sumCsv('visits', '2025-10-16', '2026-10-15', noAug)); assert.equal(R.totals_ly.visits, sumCsv('visits', '2024-10-16', '2025-10-15', noAug));
});
test('date range across years', () => {
  const R = run('summary_(D, { from: "2025-11-01", to: "2026-02-28" }, {}, T)');
  assert.equal(R.totals.listings, sumCsv('listings', '2025-11-01', '2026-02-28'));
  assert.equal(R.totals_ly.listings, sumCsv('listings', '2024-11-01', '2025-02-28'));
});
test('future days are never counted, and a future period says so', () => {
  const R = run('summary_(D, { year: 2026, months: [12] }, {}, T)');
  assert.equal(R.totals.leads, 0); assert.equal(R.future, true);
});
test('ratios: average fee, conversion, listing rate; null when there is nothing to divide by', () => {
  const R = run('summary_(D, { year: 2025 }, {}, T)').totals;
  assert.equal(R.avg_fee, R.fees / R.closings); assert.equal(R.conversion, R.closings / R.visits); assert.equal(R.listing_rate, R.listings / R.valuations);
  const Z = run('summary_(D, { from: "2025-12-25", to: "2025-12-25" }, {}, T)').totals;
  assert.equal(Z.avg_fee, null); assert.equal(Z.conversion, null);
});
test('filter by office and by agent', () => {
  const R = run('summary_(D, { year: 2025 }, { office: "RIB" }, T)');
  assert.equal(R.totals.fees, sumCsv('fees', '2025-01-01', '2025-12-31', r => officeOf[r[1]] === 'RIB'));
  const A = run('summary_(D, { year: 2025 }, { agent: "A01" }, T)');
  assert.equal(A.totals.listings, sumCsv('listings', '2025-01-01', '2025-12-31', r => r[1] === 'A01'));
});
test('ranking: sorted, every agent visible, sum = total', () => {
  const R = run('ranking_(D, { year: 2025, metric: "listings" }, {}, T)');
  assert.equal(R.rows.length, 30);
  for (let i = 1; i < R.rows.length; i++) assert.ok(R.rows[i - 1].value >= R.rows[i].value);
  assert.equal(R.rows.reduce((a, r) => a + r.value, 0), sumCsv('listings', '2025-01-01', '2025-12-31'));
  const O = run('ranking_(D, { year: 2025, metric: "fees", by: "office" }, {}, T)');
  assert.equal(O.rows.length, 6);
  assert.equal(run('ranking_(D, { year: 2025, metric: "visits" }, { office: "PUE" }, T)').rows.length, 5);
});
test('trend: one value per month up to the current month', () => {
  const R = run('trend_(D, { year: 2026, metric: "closings" }, {}, T)');
  assert.equal(R.months.length, 10);
  assert.equal(R.months[2].value, sumCsv('closings', '2026-03-01', '2026-03-31'));
  assert.equal(R.months[2].value_ly, sumCsv('closings', '2025-03-01', '2025-03-31'));
});
test('unknown or inherited figure names → UNKNOWN_METRIC', () => {
  for (const k of ['x', 'constructor', '__proto__', 'toString', 'hasOwnProperty'])
    assert.throws(() => run('ranking_(D, { metric: ' + JSON.stringify(k) + ' }, {}, T)'), /UNKNOWN_METRIC/, k);
  assert.equal(run('isMetric_("constructor")'), false); assert.equal(run('isMetric_("avg_fee")'), true);
});
test('request cleaning: types, sizes, ranges', () => {
  const c = p => run('JSON.stringify(cleanParams_(' + p + '))');
  assert.equal(c('null'), c('{}'));
  assert.equal(JSON.parse(c('{ year: 1999 }')).year, null);
  assert.equal(JSON.parse(c('{ year: "2025" }')).year, 2025);
  assert.equal(JSON.parse(c('{ months: [3, 3, 13, 0, 2.5, "4", 12] }')).months.join(), '3,4,12');
  assert.ok(JSON.parse(c('{ months: Array.from({ length: 5000 }, function (_, i) { return i % 12 + 1; }) }')).months.length <= 12);
  assert.equal(JSON.parse(c('{ from: "2025-03-01", to: "2025-02-01" }')).from, null, 'from after to is dropped');
  assert.equal(JSON.parse(c('{ from: "2025-03-01T00:00", to: "x" }')).from, null);
  assert.equal(JSON.parse(c('{ office: { toString: 1 }, agent: "A".repeat(500) }')).office, null);
  assert.equal(JSON.parse(c('{ agent: "A".repeat(500) }')).agent, null);
  assert.equal(JSON.parse(c('{ by: "evil" }')).by, 'agent');
});

// Permissions (through the public API in Code.gs). Errors are codes; the browser translates them.
const withAccess = (email, a, fn) => {
  run('BRISI_CONFIG.ACCESS[' + JSON.stringify(email) + '] = ' + JSON.stringify(a) + '; getConfig_.memo = null;');
  try { as(email); return fn(); } finally { run('delete BRISI_CONFIG.ACCESS[' + JSON.stringify(email) + ']; getConfig_.memo = null;'); }
};
test('no access: foreign or unknown domain, no email', () => {
  as('someone@other.example'); assert.equal(run('getSummary({ year: 2025 })').error, 'NO_ACCESS');
  as('unknown@brisahomes.example'); assert.equal(run('getSummary({ year: 2025 })').error, 'NO_ACCESS');
  as(''); assert.equal(run('getBootstrap()').error, 'NO_ACCESS');
});
test('ACCESS, ADMINS and ALLOWED_DOMAINS are read in lowercase without spaces; a duplicated address gets no access', () => {
  const R = () => run('getSummary({ year: 2025 })');
  assert.ok(!withAccess(' Mixed.Case@BrisaHomes.example ', { level: 'ALL' }, () => { as('mixed.case@brisahomes.example'); return R().error; }), 'the configured address works whatever its case');
  run('BRISI_CONFIG.ACCESS["dup@brisahomes.example"] = { level: "AGENT", agent: "A06" }; BRISI_CONFIG.ACCESS["DUP@brisahomes.example"] = { level: "ALL" }; getConfig_.memo = null;');
  try { as('dup@brisahomes.example'); assert.equal(R().error, 'NO_ACCESS'); } finally { run('delete BRISI_CONFIG.ACCESS["dup@brisahomes.example"]; delete BRISI_CONFIG.ACCESS["DUP@brisahomes.example"]; getConfig_.memo = null;'); }
  const back = run('JSON.stringify([BRISI_CONFIG.ALLOWED_DOMAINS, BRISI_CONFIG.ADMINS])');
  run('BRISI_CONFIG.ALLOWED_DOMAINS = [" @BrisaHomes.Example "]; BRISI_CONFIG.ADMINS = [" Data@BrisaHomes.example"]; getConfig_.memo = null;');
  try { assert.deepEqual(JSON.parse(run('JSON.stringify([getConfig_().ALLOWED_DOMAINS, getConfig_().ADMINS])')), [['brisahomes.example'], ['data@brisahomes.example']]); }
  finally { const [d, a] = JSON.parse(back); run('BRISI_CONFIG.ALLOWED_DOMAINS = ' + JSON.stringify(d) + '; BRISI_CONFIG.ADMINS = ' + JSON.stringify(a) + '; getConfig_.memo = null;'); }
});
test('fail-closed: unknown level, office or agent missing or wrong → no access (never "everything")', () => {
  const R = () => run('getSummary({ year: 2025 })').error;
  assert.equal(withAccess('x@brisahomes.example', { level: 'SUPER' }, R), 'NO_ACCESS');
  assert.equal(withAccess('x@brisahomes.example', { level: 'office' }, R), 'NO_ACCESS', 'OFFICE without office');
  assert.equal(withAccess('x@brisahomes.example', { level: 'AGENT' }, R), 'NO_ACCESS', 'AGENT without agent');
  assert.equal(withAccess('x@brisahomes.example', { level: 'OFFICE', office: 'XXX' }, R), 'NO_ACCESS', 'office that does not exist');
  assert.equal(withAccess('x@brisahomes.example', { level: 'AGENT', agent: 'A99' }, R), 'NO_ACCESS', 'agent that does not exist');
  assert.equal(withAccess('x@brisahomes.example', { level: 'all' }, () => run('getSummary({ year: 2025 })').totals.visits > 0), true, 'lower-case level is accepted');
  as('constructor@brisahomes.example'); assert.equal(R(), 'NO_ACCESS', 'inherited keys are not users');
  as('__proto__@brisahomes.example'); assert.equal(R(), 'NO_ACCESS');
  run('BRISI_CONFIG.DEFAULT_LEVEL = "OFFICE"; getConfig_.memo = null;');
  as('unknown@brisahomes.example'); const d = R();
  run('BRISI_CONFIG.DEFAULT_LEVEL = "NONE"; getConfig_.memo = null;');
  assert.equal(d, 'NO_ACCESS', 'DEFAULT_LEVEL OFFICE has no office: refused');
});
test('office manager: their office only', () => {
  as('ribera.manager@brisahomes.example');
  const B = run('getBootstrap()');
  assert.equal(B.offices.map(o => o.id).join(), 'RIB'); assert.equal(B.agents.length, 5);
  assert.equal(run('getSummary({ year: 2025, office: "CEN" })').error, 'FORBIDDEN');
  assert.equal(run('getSummary({ year: 2025, agent: "A01" })').error, 'FORBIDDEN');
  assert.equal(run('getSummary({ year: 2025, agent: "A99" })').error, 'UNKNOWN_AGENT');
  assert.equal(run('getSummary({ year: 2025, agent: "constructor" })').error, 'UNKNOWN_AGENT');
  assert.equal(run('getSummary({ year: 2025, office: "hasOwnProperty" })').error, 'FORBIDDEN');
  assert.equal(run('getRanking({ year: 2025, metric: "visits" })').rows.length, 5);
  assert.equal(run('getRanking({ year: 2025, metric: "visits", office: "CEN" })').error, 'FORBIDDEN');
  assert.equal(run('getSummary({ year: 2025, agent: "A06" })').totals.visits, sumCsv('visits', '2025-01-01', '2025-12-31', r => r[1] === 'A06'));
  assert.ok(B.directory.agents.length === 30, 'the name directory (no figures) is complete');
  assert.ok(B.years[0] <= new Date().getFullYear() && B.years.length >= 3, 'years with data, newest first');
});
test('agent: their own figures only', () => {
  as('noa.ferrer@brisahomes.example');
  const y = new Date().getFullYear() - 1;
  const R = run('getSummary({ year: ' + y + ' })'), mine = run('getSummary({ year: ' + y + ', agent: "A06" })');
  assert.equal(R.totals.visits, mine.totals.visits);
  assert.equal(run('getSummary({ year: 2025, agent: "A07" })').error, 'FORBIDDEN');
  assert.equal(run('getSummary({ year: 2025, office: "RIB" })').error, 'FORBIDDEN', 'not even their own office');
  assert.equal(run('getRanking({ year: 2025, metric: "visits" })').rows.length, 1);
  assert.equal(run('getRanking({ year: 2025, metric: "visits", by: "office" })').error, 'FORBIDDEN');
  assert.equal(run('getBootstrap()').offices.length, 0);
});
test('management: unknown agent or office → error, not the whole company', () => {
  as('management@brisahomes.example');
  assert.equal(run('getSummary({ year: 2025, agent: "A99" })').error, 'UNKNOWN_AGENT');
  assert.equal(run('getSummary({ year: 2025, office: "XXX" })').error, 'FORBIDDEN');
  assert.equal(run('getSummary("not an object")').totals.visits > 0, true, 'a bad request is cleaned, not a crash');
});
test('an agent asked for inside an office that is not theirs → AGENT_NOT_IN_OFFICE (not an empty answer)', () => {
  as('management@brisahomes.example');
  assert.equal(run('getSummary({ year: 2025, office: "CEN", agent: "A06" })').error, 'AGENT_NOT_IN_OFFICE');
  assert.equal(run('getSummary({ year: 2025, office: "RIB", agent: "A06" })').totals.visits, sumCsv('visits', '2025-01-01', '2025-12-31', r => r[1] === 'A06'));
  const { App } = hostApp(); assert.notEqual(App.errorText('AGENT_NOT_IN_OFFICE'), App.errorText('INTERNAL'), 'the panel explains it');
});
test('ranking positions: ties share a place (1, 1, 3) and ratios carry their numerator for the small-base warning', () => {
  for (const metric of ['closings', 'listings', 'conversion']) {
    const R = run('ranking_(D, { year: 2025, metric: ' + JSON.stringify(metric) + ' }, {}, T)').rows;
    R.forEach((r, i) => assert.equal(r.pos, i && R[i - 1].value === r.value ? R[i - 1].pos : i + 1, metric + ' row ' + i));
  }
  const C = run('ranking_(D, { year: 2025, metric: "conversion" }, {}, T)').rows;
  C.forEach(r => assert.equal(r.num, sumCsv('closings', '2025-01-01', '2025-12-31', x => x[1] === r.id), r.id));
});
test('sample data reads like a real business: no future days, offers ≥ closings, years go up and down', () => {
  const lastDay = csv[csv.length - 1][0], today = new Date().toISOString().slice(0, 10);
  assert.ok(lastDay < today, 'the CSV stops before the day it was made: ' + lastDay);
  const q = {}; for (const r of csv) { const k = r[1] + r[0].slice(0, 4) + Math.floor((+r[0].slice(5, 7) - 1) / 3); const t = q[k] = q[k] || { o: 0, c: 0 }; t.o += +r[6]; t.c += +r[7]; }
  assert.equal(Object.values(q).filter(t => t.c > t.o).length, 0, 'no quarter with more closings than offers');
  const offY = (o, y) => sumCsv('fees', y + '-01-01', y + '-10-15', r => officeOf[r[1]] === o);
  const down = officesCsv.filter(o => offY(o[0], 2025) < offY(o[0], 2024)).length;
  assert.ok(down < officesCsv.length, 'not every office falls in the same year (' + down + ')');
  const lucia = agentsCsv.find(a => a[1] === 'Lucía Navarro')[0], cl = [2023, 2024, 2025].map(y => sumCsv('closings', y + '-01-01', y + '-12-31', r => r[1] === lucia));
  assert.ok(!(cl[0] > cl[1] && cl[1] > cl[2]), 'the top agent does not decline every year: ' + cl);
  const flat = agentsCsv.filter(a => { const c = [2023, 2024, 2025].map(y => sumCsv('closings', y + '-01-01', y + '-12-31', r => r[1] === a[0])); return c[0] === c[1] && c[1] === c[2]; }).length;
  assert.ok(flat <= 2, flat + ' agents with exactly the same closings three years running');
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
  for (let i = 1; i < 10; i++) assert.equal(run('sendBrisiReport(REP)').ok, true);
  assert.equal(run('sendBrisiReport(REP)').error, 'RATE_LIMIT', 'a code, not an exception');
});
test('email: subject on one line (no header injection), control characters removed', () => {
  as('lucia.navarro@brisahomes.example');
  S.REP = { q: 'hello\r\nBcc: victim@x.example\u2028there\u0000' };
  assert.equal(run('sendBrisiReport(REP)').ok, true);
  const m = S.__SHIM.sent.at(-1);
  assert.ok(!/[\r\n\u2028\u0000]/.test(m.subject), JSON.stringify(m.subject));
  assert.match(m.subject, /«hello Bcc: victim@x\[\.\]example there»/);
});
test('email: links written in other ways are defanged too, and ordinary text is not touched', () => {
  const out = x => { S.X = x; return run("sanitizeReport_({ q: 'q', answer: X }, { email: 'a@b.example', name: 'A', level: 'ALL' }, 'w').answer"); };
  for (const x of ['\uff48\uff54\uff54\uff50\uff53://evil.com', 'evil\u3002com', 'evil\uff0ecom', 'evil\uff61com', 'http:evil.com', 'https:\\\\evil.com']) assert.ok(!/evil[.\u3002\uff0e\uff61]com|https?:[^\]]/.test(out(x)), x + ' → ' + out(x));
  for (const x of ['tg://resolve', 'zoommtg://x', 'ms-msdt:/id', 'skype:user', 'callto:123']) assert.ok(/\[:\]/.test(out(x)), x + ' → ' + out(x));
  assert.equal(out('\\\\server\\share'), '[\\\\]server\\share');
  for (const x of ['Cierres: 12 a las 10:30', 'Tasa: 3,7 %', '1.234,50 € · 2ª oficina', 'nota: ok']) assert.equal(out(x), x);
});
test('email: the shared demo user cannot send any', () => {
  as('noa.ferrer@brisahomes.example');
  run("BRISI_CONFIG.DEMO_USER_EMAIL = 'noa.ferrer@brisahomes.example'; getConfig_.memo = null;");
  const n = S.__SHIM.sent.length, e = run("sendBrisiReport({ q: 'hello' })").error;
  run("BRISI_CONFIG.DEMO_USER_EMAIL = ''; getConfig_.memo = null;");
  assert.equal(e, 'NOT_CONFIGURED'); assert.equal(S.__SHIM.sent.length, n);
});
test('email: a failed send does not use up the quota; errors are codes', () => {
  as('noa.ferrer@brisahomes.example');
  S.REP = { q: 'why?' };
  const real = S.MailApp.sendEmail;
  S.MailApp.sendEmail = () => { throw new Error('Service invoked too many times'); };
  const errs = Array.from({ length: 12 }, () => run('sendBrisiReport(REP)').error);
  S.MailApp.sendEmail = real;
  assert.ok(errs.every(e => e === 'INTERNAL'), errs.join());
  assert.equal(run('sendBrisiReport(REP)').ok, true, 'the quota was refunded');
  assert.equal(run('sendBrisiReport({ q: "   " })').error, 'EMPTY');
  as('nobody@other.example'); assert.equal(run('sendBrisiReport(REP)').error, 'NO_ACCESS');
  run('BRISI_CONFIG.SUPPORT_EMAIL = ""; getConfig_.memo = null;');
  as('noa.ferrer@brisahomes.example'); const nc = run('sendBrisiReport(REP)').error;
  run('BRISI_CONFIG.SUPPORT_EMAIL = "data@brisahomes.example"; getConfig_.memo = null;');
  assert.equal(nc, 'NOT_CONFIGURED');
});
test('email: links from the browser are defanged; what the server checked is apart from what the browser reported', () => {
  as('ribera.manager@brisahomes.example');
  S.REP2 = { q: 'see https://evil.example.com/x and www.phish.com', answer: 'ok', ctx: [['Screen', 'Ranking http://a.io']], history: [{ t: '10:00', who: 'user', text: 'go to bad.ru now' }] };
  assert.equal(run('sendBrisiReport(REP2)').ok, true);
  const m = S.__SHIM.sent.at(-1);
  assert.ok(!/https?:\/\//.test(m.body) && !/www\.phish\.com|bad\.ru/.test(m.body), m.body);
  assert.match(m.body, /hxxps:\/\//); assert.match(m.body, /phish\[\.\]com/);
  S.REP3 = { q: 'mira www.bad-site.guru/a, ftp://files.host.de y login.banco.cat', answer: 'ok', ctx: [], history: [] };
  assert.equal(run('sendBrisiReport(REP3)').ok, true);
  const m3 = S.__SHIM.sent.at(-1);
  assert.ok(!/www\.bad|ftp:\/\/|files\.host\.de|banco\.cat/.test(m3.body), m3.body);
  assert.match(m3.body, /www\[\.\]bad-site\[\.\]guru/); assert.match(m3.body, /fxp:\/\/files\[\.\]host\[\.\]de/);
  assert.match(m.htmlBody, /Checked by the server/); assert.match(m.htmlBody, /Reported by the browser \(not verified\)/);
  // Round 3: any ending, IPs, mailto/javascript, protocol-relative links and invisible characters
  S.REP4 = { q: 'go to evil.zone, my.brand-new.photography, 192.168.0.1, mailto:x@y.ch, javascript:alert(1), //cdn.host.tld/a and pay\u200bpal.com or \u202emoc.lapyap', answer: 'ok', ctx: [], history: [] };
  assert.equal(run('sendBrisiReport(REP4)').ok, true);
  const m4 = S.__SHIM.sent.at(-1).body;
  assert.ok(!/evil\.zone|brand-new\.photography|192\.168|mailto:|javascript:|(^|\s)\/\/cdn|paypal\.com|[\u200b\u202e]/.test(m4), m4);
  assert.match(m4, /evil\[\.\]zone/); assert.match(m4, /192\[\.\]168\[\.\]0\[\.\]1/); assert.match(m4, /paypal\[\.\]com/); assert.match(m4, /mailto\[:\]/);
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
  run('BRISI_CONFIG.DATA_SOURCE = "sample"; BRISI_CONFIG.SHEET_READS_PER_USER_PER_HOUR = 30;'); resetConfig();
  assert.equal(errs[2], 'RATE_LIMIT', 'the third read is stopped');
});
test('unexpected errors: generic code, no internal details', () => {
  as('management@brisahomes.example');
  run('getConfig_.memo = null; BRISI_CONFIG.DATA_SOURCE = "sheet"; loadData_.memo = null;');
  const R = run('getSummary({ year: 2025 })');
  run('BRISI_CONFIG.DATA_SOURCE = "sample";'); resetConfig();
  assert.equal(R.error, 'INTERNAL');
});
// The demo data always has two full past years plus the current year to date, whatever "today" is
for (const d of ['2027-01-01', '2027-03-02', '2028-02-29', '2030-12-31']) test('sample data on ' + d + ': two full years behind today, the current year up to today', () => {
  const X = server(day(d)), Y = +d.slice(0, 4);
  X.__SHIM.user = 'management@brisahomes.example';
  const r = c => vm.runInContext(c, X);
  const B = r('getBootstrap()');
  assert.equal(B.years.slice(0, 3).join(), [Y, Y - 1, Y - 2].join());
  for (const y of [Y - 1, Y - 2]) assert.ok(r('getSummary({ year: ' + y + ', months: [12] })').totals.visits > 0, 'December ' + y);
  assert.ok(r('getSummary({ year: ' + (Y - 1) + ' })').totals.fees > 0);
  if (d.endsWith('02-29')) assert.ok(r('getSummary({ from: "' + d + '", to: "' + d + '" })').totals.visits > 0, '29 February has activity');
});

/* ====================================================================== 2. HOST APP */
function hostApp(boot) {
  const els = {};
  const el = id => els[id] || (els[id] = { id, innerHTML: '', textContent: '', value: '', setAttribute: noop, addEventListener: noop, appendChild: noop, focus: noop, style: {} });
  const H = { console, addEventListener: noop, setTimeout,
    document: { readyState: 'loading', addEventListener: noop, documentElement: { lang: '', style: { setProperty: noop } }, getElementById: el, querySelectorAll: () => [], createElement: () => el('x' + Math.random()) },
    localStorage: { getItem: () => null, setItem: noop }, google: { script: { run: new Proxy({}, { get: () => () => ({}) }) } } };
  H.window = H; H.PUBLIC_CONFIG = run('publicConfig_()');
  vm.runInContext(scriptOf(read('src/App.html')), vm.createContext(H), { filename: 'src/App.html' });
  if (boot) H.App.boot = boot;
  return { App: H.App, els };
}
test('host app: English by default, Spanish on demand, error codes translated', () => {
  const { App } = hostApp(), seen = [];
  const PUB = run('publicConfig_()');
  assert.equal(App.lang, 'en');
  assert.equal(App.tr(PUB.appName), 'Sales Dashboard');
  assert.equal(App.errorText('FORBIDDEN'), 'You don’t have permission to see that data.');
  assert.equal(App.errorText('SOMETHING_ELSE'), App.errorText('INTERNAL'));
  assert.equal(App.TABS.map(t => t.title).join(), 'Summary,Ranking,Trend');
  App.onLang(l => seen.push(l));
  App.setLang('es');
  assert.equal(App.lang, 'es'); assert.equal(seen.join(), 'es');
  assert.equal(App.tr(PUB.appName), 'Panel Comercial');
  assert.equal(App.errorText('FORBIDDEN'), 'No tienes permiso para ver esos datos.');
  assert.equal(App.TABS.map(t => t.title).join(), 'Resumen,Ranking,Evolución');
  App.setLang('fr'); assert.equal(App.lang, 'es', 'unknown languages are ignored');
});
test('host app: "Go to" keeps the period, the person and the office of the answer; invalid values are ignored', () => {
  as('management@brisahomes.example');
  const { App } = hostApp(run('getBootstrap()')), st = App.state, y = new Date().getFullYear();
  App.go('summary', { k: 'visits', scope: { year: y - 1, months: [1, 2, 3], label: 'Q1' }, agent: 'A01' });
  assert.equal(st.year, y - 1); assert.deepEqual(st.range.months, [1, 2, 3]); assert.equal(st.agent, 'A01'); assert.equal(st.metric, 'visits');
  App.go('summary', { k: 'fees', scope: { year: y - 1, from: (y - 1) + '-03-01', to: (y - 1) + '-05-15', label: 'since March' }, office: 'RIB' });
  assert.equal(st.range.from, (y - 1) + '-03-01'); assert.equal(st.office, 'RIB'); assert.equal(st.agent, '');
  App.go('ranking', { k: 'listings', scope: { year: y, months: [3] }, by: 'office' });
  assert.equal(st.range, null); assert.equal(st.month, '3'); assert.equal(st.by, 'office'); assert.equal(st.office, '');
  App.go('summary', { k: 'nope', scope: { year: 1999 }, agent: 'A99', office: 'XXX' });
  assert.equal(st.year, y); assert.equal(st.agent, ''); assert.equal(st.office, ''); assert.equal(st.metric, 'listings');
  App.go('nowhere'); assert.equal(st.tab, 'summary');
});
test('host app: an office manager cannot be sent to another office or agent', () => {
  as('ribera.manager@brisahomes.example');
  const { App } = hostApp(run('getBootstrap()')), st = App.state;
  App.go('summary', { scope: { year: new Date().getFullYear() }, office: 'CEN', agent: 'A01', by: 'office' });
  assert.equal(st.office, ''); assert.equal(st.agent, ''); assert.equal(st.by, 'agent');
  App.go('summary', { scope: { year: new Date().getFullYear() }, agent: 'A07' }); assert.equal(st.agent, 'A07');
});

/* ====================================================================== 3. ASSISTANT: periods */
// Period understood for a question on a given "today" (labels in English). [today, question, expected label | { from, to } | 'FUTURE' | 'UNKNOWN']
const PERIODS = [
  ['2026-12-28', 'last quarter', 'Q3 2026 (Jul–Sep)'], ['2026-12-28', 'this quarter', 'Q4 2026 (Oct–Dec)'], ['2026-12-28', 'q1 2026', 'Q1 2026 (Jan–Mar)'],
  ['2026-12-28', 'since january', { from: '2026-01-01', to: '2026-12-28' }], ['2026-12-28', 'from november to february', { from: '2025-11-01', to: '2026-02-28' }],   // the last one that has ended, never into the future
  ['2026-12-28', 'may i see the visits', '2026 to date'], ['2026-12-28', 'visits in may', 'May 2026'], ['2026-12-28', 'last 3 months', { to: '2026-12-28' }],
  ['2026-12-28', 'last december', 'December 2025'], ['2026-12-28', 'next month', 'FUTURE'], ['2026-12-28', 'tomorrow', 'FUTURE'], ['2026-12-28', 'in 3 days', 'UNKNOWN'],
  ['2026-12-28', 'last weekend', { from: '2026-12-26', to: '2026-12-27' }], ['2026-12-28', 'last week', { from: '2026-12-21', to: '2026-12-27' }],
  ['2026-12-28', 'between 1/3 and 15/3', { from: '2026-03-01', to: '2026-03-15' }], ['2026-12-28', '15 march', { from: '2026-03-15', to: '2026-03-15' }],
  ['2026-12-28', '2025-03-15', { from: '2025-03-15', to: '2025-03-15' }], ['2026-12-28', 'h1', 'H1 2026'], ['2026-12-28', 'primer semestre', 'H1 2026'],
  ['2026-12-28', 'tercer trimestre', 'Q3 2026 (Jul–Sep)'], ['2026-12-28', 'mes anterior', 'November 2026'], ['2026-12-28', 'visitas en mar', 'March 2026'], ['2026-12-28', 'mar de visitas', '2026 to date'],
  ['2027-01-01', 'december', 'December 2026'], ['2027-01-01', 'october', 'October 2026'], ['2027-01-01', 'march', 'March 2026'],
  ['2027-01-01', 'this quarter', 'Q1 2027 (Jan–Mar)'], ['2027-01-01', 'last quarter', 'Q4 2026 (Oct–Dec)'], ['2027-01-01', 'last month', 'December 2026'],
  ['2027-01-01', 'last week', { from: '2026-12-21', to: '2026-12-27' }], ['2027-01-01', 'last year', '2026'], ['2027-01-01', 'yesterday', { from: '2026-12-31', to: '2026-12-31' }],
  ['2027-01-05', 'last week', { from: '2026-12-28', to: '2027-01-03' }], ['2027-01-05', 'from october to december', 'October – December 2026'],
  ['2027-03-02', 'last month', 'February 2027'], ['2027-03-02', 'february', 'February 2027'], ['2027-03-02', 'march', 'March 2027'], ['2027-03-02', 'april', 'April 2026'],
  ['2027-03-02', '29/2', 'UNKNOWN'], ['2028-02-29', '29/2', { from: '2028-02-29', to: '2028-02-29' }], ['2028-02-29', '29/2/2027', 'UNKNOWN'],
  ['2028-02-29', 'last month', 'January 2028'], ['2028-02-29', 'same day last year', null],
  ['2026-12-27', 'this week', { from: '2026-12-21', to: '2026-12-27' }], ['2026-12-27', 'today', { from: '2026-12-27', to: '2026-12-27' }],
  ['2026-12-28', 'this week', { from: '2026-12-28', to: '2026-12-28' }], ['2026-12-28', 'summer', 'Summer 2026'], ['2026-12-28', 'verano', 'Summer 2026'],
  // beta round
  ['2027-01-10', 'from november to february', { from: '2025-11-01', to: '2026-02-28' }], ['2026-06-15', 'from november to february', { from: '2025-11-01', to: '2026-02-28' }],
  ['2026-12-28', 'since 2024', { from: '2024-01-01', to: '2026-12-28' }], ['2026-12-28', 'from 2023 to 2024', { from: '2023-01-01', to: '2024-12-31' }],
  ['2026-12-28', '3t', 'Q3 2026 (Jul–Sep)'], ['2026-12-28', '1q 2025', 'Q1 2025 (Jan–Mar)'], ['2026-12-28', '2º trimestre', 'Q2 2026 (Apr–Jun)'],
  ['2026-12-28', 'last quarter of 2024', 'Q4 2024 (Oct–Dec)'], ['2026-12-28', 'ultimo trimestre de 2025', 'Q4 2025 (Oct–Dec)'], ['2026-12-28', 'ene-mar', 'January – March 2026'],
  ['2026-12-28', 'desde principios de año hasta finales de abril', 'January – April 2026'], ['2026-12-28', 'from 1 november to today', { from: '2026-11-01', to: '2026-12-28' }],
  ['2026-12-28', 'desde marzo hasta hoy', { from: '2026-03-01', to: '2026-12-28' }], ['2026-12-28', 'week of 14 december', { from: '2026-12-14', to: '2026-12-20' }],
  ['2026-12-28', 'christmas day', { from: '2026-12-25', to: '2026-12-25' }], ['2026-12-28', 'puente de diciembre', { from: '2026-12-06', to: '2026-12-08' }],
  ['2026-12-28', 'this time last year', { from: '2025-01-01', to: '2025-12-28' }], ['2026-12-28', 'last financial year', '2025'], ['2026-12-28', 'month to date', 'December 2026'],
  ['2026-12-28', 'lo que llevamos de mes', 'December 2026'], ['2026-12-28', 'qtd', 'Q4 2026 (Oct–Dec)'], ['2026-12-28', 'excluding december', 'UNKNOWN'], ['2026-12-28', 'semana santa', { from: '2026-03-29', to: '2026-04-05' }],
  ['2026-12-28', 'el año entero', '2026 to date'], ['2026-12-28', 'the month before', 'November 2026'],
  // round 2 of the beta: ranges to today, numeric months, quarter ranges, half-months, holidays, "last winter" in January
  ['2026-10-15', 'desde el lunes', { from: '2026-10-12', to: '2026-10-15', kind: 'range' }], ['2026-10-15', 'since tuesday', { from: '2026-10-13', to: '2026-10-15' }],
  ['2026-10-15', 'since the start of october', { from: '2026-10-01', to: '2026-10-15' }], ['2026-10-15', 'desde principios de marzo', { from: '2026-03-01', to: '2026-10-15' }],
  ['2026-10-15', 'de enero a hoy', { from: '2026-01-01', to: '2026-10-15' }], ['2026-10-15', 'from march until today', { from: '2026-03-01', to: '2026-10-15' }],
  ['2026-10-15', '12/2025', 'December 2025'], ['2026-10-15', '2025-11', 'November 2025'], ['2026-10-15', "nov '25", 'November 2025'], ['2026-10-15', 'marzo del 24', 'March 2024'],
  ['2026-10-15', '3/2026', 'March 2026'], ['2026-10-15', '15/03/2025', { from: '2025-03-15', to: '2025-03-15' }],
  ['2026-10-15', 'q1 to q3', 'Q1–Q3 2026 (Jan–Sep)'], ['2026-10-15', 'del t2 al t3', 'Q2–Q3 2026 (Apr–Sep)'], ['2026-10-15', 'last 2 quarters', { from: '2026-04-01', to: '2026-09-30' }],
  ['2026-10-15', 'los ultimos tres trimestres', { from: '2026-01-01', to: '2026-09-30' }], ['2026-10-15', 'de oct a dic del año pasado', 'October – December 2025'],
  ['2026-10-15', 'anteayer', { from: '2026-10-13', to: '2026-10-13' }], ['2026-10-15', 'antes de ayer', { from: '2026-10-13', to: '2026-10-13' }],
  ['2026-10-15', 'esta quincena', { from: '2026-10-01', to: '2026-10-15' }], ['2026-10-20', 'esta quincena', { from: '2026-10-16', to: '2026-10-20' }],
  ['2026-10-15', 'la quincena pasada', { from: '2026-09-16', to: '2026-09-30' }], ['2026-10-20', 'la quincena pasada', { from: '2026-10-01', to: '2026-10-15' }],
  ['2026-10-15', 'primera quincena de marzo', { from: '2026-03-01', to: '2026-03-15' }], ['2026-10-15', 'segunda quincena de septiembre', { from: '2026-09-16', to: '2026-09-30' }],
  ['2026-10-15', 'black friday', { from: '2025-11-28', to: '2025-11-28' }], ['2026-12-28', 'black friday', { from: '2026-11-27', to: '2026-11-27' }],
  ['2026-10-15', 'puente de mayo', { from: '2026-05-01', to: '2026-05-03' }], ['2026-10-15', 'boxing day', { from: '2025-12-26', to: '2025-12-26' }],
  ['2026-10-15', 'easter 2025', { from: '2025-04-18', to: '2025-04-21' }], ['2026-10-15', 'semana santa 2024', { from: '2024-03-24', to: '2024-03-31' }],
  ['2026-10-15', 'the week before last', { from: '2026-09-28', to: '2026-10-04' }], ['2026-10-15', 'la semana antepasada', { from: '2026-09-28', to: '2026-10-04' }],
  ['2027-01-20', 'last winter', { from: '2025-12-01', to: '2026-02-28' }], ['2027-02-10', 'el invierno pasado', { from: '2025-12-01', to: '2026-02-28' }],
  ['2026-10-15', 'last winter', { from: '2025-12-01', to: '2026-02-28' }], ['2026-10-15', 'the weekend', { from: '2026-10-10', to: '2026-10-11', kind: 'weekend' }],
  ['2026-10-15', 'los cierres del trimestre pasado que mañana tengo reunion', 'Q3 2026 (Jul–Sep)'], ['2026-10-15', 'mañana', 'FUTURE'],
  ['2026-10-15', 'until the end of march', 'January – March 2026'], ['2026-10-15', 'monday', { from: '2026-10-12', to: '2026-10-12', weekday: true }],
];
const periodClients = {};
const periodOf = (d, q) => {
  if (!periodClients[d]) periodClients[d] = client(server(day(d)), 'management@brisahomes.example', 'en', day(d));
  const W = periodClients[d]; return W.Brisi.api.period(W.Brisi.api.intentOf(q).n);
};
PERIODS.forEach(([d, q, exp]) => test('period on ' + d + ': ' + q, () => {
  const p = periodOf(d, q);
  if (exp === null) return;
  if (exp === 'FUTURE') return assert.equal(p.future, true, JSON.stringify(p));
  if (exp === 'UNKNOWN') return assert.ok(p.unknown, JSON.stringify(p));
  assert.ok(!p.future && !p.unknown, JSON.stringify(p));
  if (typeof exp === 'string') return assert.equal(p.label, exp, JSON.stringify(p));
  for (const k of Object.keys(exp)) assert.equal(p[k], exp[k], k + ' ' + JSON.stringify(p));
}));

/* ====================================================================== 3. ASSISTANT: question → decision */
// Expected decision, compact: "figure <mode> <metric|-> [key=value…]" · "kb <card id>" · "talk <key>" · "deny" · "future" · "caps" · "unsure"
// Keys: by=office · low · top=3 · ent=Lucía_Navarro+Hugo_Serrano · label=March_2026 · year=2025 · months=3,4 · vs2=2024 · unknown · kind=ytd
function matches(d, exp) {
  const t = exp.split(' '), why = [];
  if (d.type !== t[0]) return 'type ' + d.type + (d.mode ? ' ' + d.mode : '') + (d.e ? ' ' + d.e.id : '') + (d.key ? ' ' + d.key : '') + (d.text ? ' «' + d.text.slice(0, 60) + '»' : '');
  let i = 1;
  if (t[0] === 'figure') {
    if (d.mode !== t[1]) why.push('mode ' + d.mode);
    const mk = d.m ? d.m.k : '-'; if (t[2] && mk !== t[2]) why.push('metric ' + mk);
    i = 3;
  } else if (t[0] === 'kb') { if (t[1] && d.e.id !== t[1]) why.push('card ' + d.e.id); i = 2; }
  else if (t[0] === 'talk') { if (t[1] && d.key !== t[1]) why.push('talk ' + d.key); i = 2; }
  for (; i < t.length; i++) {
    const [k, v0] = t[i].split('='), v = (v0 || '').replace(/_/g, ' ');
    const got = k === 'by' ? d.by : k === 'low' ? String(d.low) : k === 'top' ? String(d.top) : k === 'label' ? d.scope.label : k === 'year' ? String(d.scope.year)
      : k === 'months' ? String(d.scope.months) : k === 'vs2' ? d.scope2 && d.scope2.label : k === 'unknown' ? String(d.unknownPeriod) : k === 'kind' ? d.scope.kind
      : k === 'ent' ? d.ent.agents.concat(d.ent.offices).map(x => x.name).join('+') : k === 'from' ? d.scope.from : k === 'to' ? d.scope.to : k === 'ms' ? (d.ms || []).map(x => x.k).join('+') : k === 'agg' ? String(d.agg) : k === 'thr' ? (d.thr ? d.thr.op + d.thr.v : 'none') : k === 'pick' ? (d.pick || []).join(',') : k === 'info' ? String(d.info) : k === 'plus' ? (d.plus ? d.plus.agents.concat(d.plus.offices).map(x => x.name).join('+') : '') : '?';
    const want = k === 'low' || k === 'unknown' ? 'true' : v;
    if (got !== want) why.push(k + '=' + got);
  }
  return why.length ? why.join(', ') : null;
}
const NOW = day('2026-10-15');                                          // a Thursday: "last month" = September 2026
const SA = server(NOW), clients = {};
const brisiFor = (user, lang) => { const k = user + lang; return clients[k] || (clients[k] = client(SA, user + '@brisahomes.example', lang, NOW)); };
let nCases = 0;
for (const [user, lang, list] of CASES) {
  const W = brisiFor(user, lang);
  for (const [q, exp] of list) {
    nCases++;
    test('[' + user + '/' + lang + '] ' + q, () => { const d = W.Brisi.decide(q, null), why = matches(d, exp); assert.ok(!why, 'expected «' + exp + '», got ' + why + ' · normalised: "' + d.it.n + '"'); });
  }
}
// Conversations: each question uses the context left by the previous one
for (const [user, lang, conv] of FOLLOWUPS) {
  const W = brisiFor(user, lang);
  test('[' + user + '/' + lang + '] conversation: ' + conv.map(c => c[0]).join(' → '), () => {
    let ctx = null;
    for (const [q, exp] of conv) {
      nCases++;
      const d = W.Brisi.decide(q, ctx), why = matches(d, exp);
      assert.ok(!why, '«' + q + '»: expected «' + exp + '», got ' + why + ' · normalised: "' + d.it.n + '"');
      if (d.ctx !== undefined && d.type !== 'talk' && d.type !== 'caps' && !(d.type === 'kb' && !d.ctx)) ctx = d.ctx;
    }
  });
}

// Round 3 of the beta (Tue 29 Dec 2026): the conversations that failed, with what they must answer now
const R3 = day('2026-12-29'), SR3 = server(R3), r3c = {};
const brisi3 = (user, lang) => { const k = user + lang; return r3c[k] || (r3c[k] = client(SR3, user + '@brisahomes.example', lang, R3)); };
const keepCtx = (d, ctx) => (d.ctx !== undefined && d.type !== 'talk' && d.type !== 'caps' && !(d.type === 'kb' && !d.ctx) ? d.ctx : ctx);
for (const [user, lang, conv] of ROUND3_CHECKS) {
  test('[' + user + '/' + lang + '] round 3: ' + conv.map(c => c[0]).join(' → '), () => {
    let ctx = null; const W = brisi3(user, lang);
    for (const [q, exp] of conv) { nCases++; const d = W.Brisi.decide(q, ctx), why = matches(d, exp); assert.ok(!why, '«' + q + '»: expected «' + exp + '», got ' + why + ' · normalised: "' + d.it.n + '"'); ctx = keepCtx(d, ctx); }
  });
}
// ... and every one of the 915 questions of that round, as the testers asked them: the decisions must not change unnoticed
const sig3 = d => { if (!d) return 'null'; let s = d.type; if (d.type === 'figure') { s += ' ' + d.mode + ' ' + (d.m ? d.m.k : '-'); if (d.ms) s += ' ms=' + d.ms.map(x => x.k).join('+'); const e = (d.ent ? d.ent.agents.concat(d.ent.offices) : []).map(x => x.name).join('+'); if (e) s += ' ent=' + e;
  if (d.scope) s += ' [' + d.scope.label + (d.scope.from ? ' ' + d.scope.from + '..' + d.scope.to : '') + (d.scope.months ? ' m=' + d.scope.months : '') + ']'; if (d.scope2) s += ' vs[' + d.scope2.label + ']'; if (d.by) s += ' by=' + d.by; if (d.low) s += ' low'; if (d.top) s += ' top=' + d.top;
  if (d.unknownPeriod) s += ' UNKNOWN'; if (d.thr) s += ' thr=' + d.thr.op + d.thr.v; if (d.agg) s += ' agg=' + d.agg; if (d.pick) s += ' pick=' + d.pick.join(',') + (d.info ? ' info=' + d.info : '') + (d.plus ? ' plus=' + d.plus.agents.concat(d.plus.offices).map(x => x.name).join('+') : ''); }
  else if (d.type === 'kb') s += ' ' + d.e.id; else if (d.type === 'talk') s += ' ' + d.key; return s; };
for (const [user, lang, conv] of ROUND3) {
  test('[' + user + '/' + lang + '] round 3 replay: ' + conv[0][0] + (conv.length > 1 ? ' … (' + conv.length + ')' : ''), () => {
    const W = client(server(R3), user + '@brisahomes.example', lang, R3); let ctx = null; const bad = [];
    for (const [q, exp] of conv) { nCases++; const d = W.Brisi.decide(q, ctx), got = sig3(d); if (got !== exp) bad.push('«' + q + '»\n     expected ' + exp + '\n     got      ' + got); ctx = keepCtx(d, ctx); }
    assert.ok(!bad.length, bad.join('\n   '));
  });
}

test('the knowledge base is complete in both languages, ids unique, every figure explained', () => {
  const W = brisiFor('management', 'en'), KB = W.BRISI_KB, ids = new Set();
  for (const e of KB) { for (const f of ['title', 'what', 'how', 'where']) assert.ok(e[f].en && e[f].es, e.id + '.' + f); assert.ok(!ids.has(e.id), 'duplicate ' + e.id); ids.add(e.id); assert.ok(e.terms.en.length && e.terms.es.length, e.id + ' terms'); }
  for (const m of W.BrisiAdapter.METRICS) assert.ok(KB.some(e => e.metric === m.k), 'card for ' + m.k);
  assert.ok(KB.length >= 50, 'cards: ' + KB.length);
});
test('the core does not "correct" proper names; surnames are recognised', () => {
  const W = brisiFor('management', 'en');
  assert.match(W.Brisi.api.intentOf('visits by irene castro').n, /irene castro/);
  assert.match(W.Brisi.api.intentOf('visitas de urrutia').n, /urrutia/);
  assert.equal(W.BrisiAdapter.entities('visits by urrutia').agents[0].name, 'Iker Urrutia');
});
test('changes read honestly: no −100 % for a zero, "=" only when the shown figures are equal, ratios in points', () => {
  const W = brisiFor('management', 'en'), A = W.Brisi.api;
  const z = A.delta({ unit: 'int' }, 0, 11); assert.doesNotMatch(z.text, /100/); assert.match(z.text, /down from 11/);
  assert.match(A.delta({ unit: 'int' }, 5, 0).text, /up from 0/);
  assert.match(A.delta({ unit: 'int' }, 7, 7).text, /^= unchanged/);
  assert.match(A.delta({ unit: 'int' }, 90, 100).text, /^↘ −10\.0%/, 'one decimal, a real minus sign, 10.0% in English');
  assert.match(A.fmt.int(-1234), /^−1,234$/); assert.equal(A.delta({ unit: 'int' }, 5, null), null, 'no comparison: nothing said');
  const p = A.delta({ unit: 'pct' }, 0.0416, 0.0414); assert.match(p.text, /\+0\.1 pts/, 'shown 4.2 % vs 4.1 % is not "the same"');
  assert.match(A.delta({ unit: 'pct' }, 0.04123, 0.04118).text, /^= /);
});
test('an office manager asking about "the company" is told the figure is their office', () => {
  const W = brisiFor('ribera.manager', 'en'), d = W.Brisi.decide('how much has the company billed', null);
  assert.equal(d.ownOffice, true);
  assert.equal(brisiFor('ribera.manager', 'en').Brisi.decide('fees this year', null).ownOffice, false);
});
test('answers follow the interface language: period labels and permission texts', () => {
  const en = brisiFor('noa.ferrer', 'en'), es = brisiFor('noa.ferrer', 'es');
  assert.equal(es.Brisi.api.period('visitas ultimos 7 dias').label, 'últimos 7 días'); assert.equal(en.Brisi.api.period('visits last 7 days').label, 'last 7 days');
  assert.match(en.Brisi.decide('quien ha captado mas', null).text, /As an agent/, 'Spanish question, English interface');
  assert.match(es.Brisi.decide('who got the most listings', null).text, /Como agente/);
});

/* ====================================================================== 4. SHOWCASE on awkward dates */
// Runs a decision against the server like the chat does, and returns the main number of the answer
function valueOf(X, d) {
  const r = c => vm.runInContext(c, X), J = JSON.stringify;
  const base = s => ({ year: s.year, months: s.months || null, from: s.from || null, to: s.to || null });
  const who = d.ent.agents[0] || d.ent.offices[0], p = who && who.id ? (who.kind === 'agent' ? { agent: who.id } : { office: who.id }) : {};
  const sum = (s, x) => { const R = r('getSummary(' + J(Object.assign(base(s), x || p)) + ')'); if (R.error) throw new Error(R.error); return R.totals; };
  if (d.mode === 'one') return sum(d.scope)[d.m.k];
  if (d.mode === 'overview') return sum(d.scope).visits;
  if (d.mode === 'vs') return Math.min(...d.ent.agents.concat(d.ent.offices).map(x => sum(d.scope, x.kind === 'agent' ? { agent: x.id } : { office: x.id })[d.m ? d.m.k : 'visits']));
  if (d.mode === 'pvs') return Math.min(sum(d.scope)[d.m ? d.m.k : 'visits'], sum(d.scope2)[d.m ? d.m.k : 'visits']);
  if (d.mode === 'rank') { const R = r('getRanking(' + J(Object.assign(base(d.scope), { metric: d.m.k, by: d.by }, d.ent.offices[0] ? { office: d.ent.offices[0].id } : {})) + ')'); if (R.error) throw new Error(R.error); return R.rows[0] && R.rows[0].value; }
  const t = new X.Date(), y = !d.scope.explicit && d.scope.year === t.getFullYear() && t.getMonth() === 0 ? d.scope.year - 1 : d.scope.year;
  const R = r('getTrend(' + J(Object.assign({ year: y, metric: d.m.k }, p)) + ')'); if (R.error) throw new Error(R.error);
  return Math.max(...R.months.map(m => m.value || 0));
}
const quoted = s => [...s.matchAll(/"([^"]+)"|«([^»]+)»/g)].map(m => m[1] || m[2]).filter(q => !/^(and|y) /i.test(q.replace(/^¿/, '')) && !/^¿y /.test(q));
for (const d of ['2027-01-01', '2027-01-05', '2027-03-02', '2028-02-29', '2026-12-28', '2026-12-27']) {
  const X = server(day(d));
  for (const u of ['management', 'ribera.manager', 'noa.ferrer']) for (const lang of ['en', 'es']) {
    const W = client(X, u + '@brisahomes.example', lang, day(d)), A = W.BrisiAdapter;
    const qs = A.EXAMPLES[lang].concat(...A.CAPABILITIES[lang].map(quoted));
    test('showcase on ' + d + ' [' + u + '/' + lang + ']: ' + qs.length + ' advertised questions give non-zero answers', () => {
      for (const q of qs) {
        const dd = W.Brisi.decide(q, null);
        if (dd.type === 'kb' || dd.type === 'caps') continue;           // help answers (e.g. "what is the listing rate")
        assert.equal(dd.type, 'figure', '«' + q + '» → ' + dd.type + ' ' + (dd.text || ''));
        const v = valueOf(X, dd);
        assert.ok(v > 0, '«' + q + '» = ' + v + ' (' + dd.mode + ' ' + (dd.m ? dd.m.k : '') + ' ' + dd.scope.label + ')');
      }
    });
  }
}

/* ====================================================================== 5. NIGHTLY LEARNING (src/BrisiLearn.gs) */
{
  const MGMT = 'management@brisahomes.example', NOA = 'noa.ferrer@brisahomes.example';
  const L = server(day('2026-06-15'));
  const r = c => vm.runInContext(c, L), J = JSON.stringify;
  L.LEARN_SOURCES_ = { BrisiNlu: read('src/BrisiNlu.html'), BrisiKb: read('src/BrisiKb.html'), BrisiAdapter: read('src/BrisiAdapter.html') };
  const enable = (extra = '') => r(`BRISI_CONFIG.LEARN_ENABLED = true; BRISI_CONFIG.LEARN_SHEET_ID = 'L1'; BRISI_CONFIG.ADMINS = ['data@brisahomes.example']; ${extra} getConfig_.memo = null;`);
  const tab = n => (L.__SHIM.books.L1 || {})[n] || [];

  test('learning is off by default: nothing stored, nothing sent, Brisi says nothing is kept', () => {
    L.__SHIM.user = MGMT;
    assert.equal(r('logBrisiMiss({ q: "how many deals did we nail", kind: "unsure" }).ok'), false);
    assert.equal(r('getBootstrap().learned.length'), 0);
    assert.equal(r('publicConfig_().learning'), false);
    L.__SHIM.user = '';
    assert.equal(r('nightlyLearn({ triggerUid: "t1" }).skipped'), 'disabled');
    assert.equal(L.__SHIM.fetched.length, 0);
    assert.deepEqual(Object.keys(L.__SHIM.books), []);
  });
  test('anonymised before storing: no names of agents or offices, emails, phones or long numbers', () => {
    const out = r(`anonymiseQuestion_('¿Cuánto facturó Lucía Navarro en Ribera? Llama al +34 600 123 456 o escribe a lucia.n@gmail.com, ref 1234567', loadData_({ level: 'ALL' }))`);
    for (const bad of ['lucia', 'navarro', 'ribera', '600', '123', 'gmail', '1234567']) assert.ok(!out.includes(bad), bad + ' in ' + out);
    assert.match(out, /\{agent\}/); assert.match(out, /\{office\}/); assert.match(out, /cuanto facturo/);
  });
  test('anonymiser: passwords, amounts, short codes, links without http and lowercase names after "cliente/de/sr"', () => {
    const K = '({ cuanto: true, cuantos: true, de: true, el: true, piso: true, visitas: true, la: true, clave: true, es: true, cliente: true, ayer: true, en: true, mi: true, password: true, is: true, y: true, ventas: true, octubre: true })';
    const a = r(`anonymiseQuestion_('mi clave es Hunter22! y password is s3cr3t', loadData_({ level: 'ALL' }), ${K})`);
    assert.ok(!/hunter|s3cr3t/.test(a), a); assert.match(a, /clave \{secret\}/);
    const b = r(`anonymiseQuestion_('el piso de 350.000 € y otro de 1,2 millones o 350k', loadData_({ level: 'ALL' }), ${K})`);
    assert.ok(!/350|1 2|millones/.test(b), b); assert.match(b, /\{amount\}/);
    const c = r(`anonymiseQuestion_('visitas en octubre de 2025 con el codigo 4821', loadData_({ level: 'ALL' }), ${K})`);
    assert.ok(!/4821/.test(c) && /2025/.test(c), c);
    const d = r(`anonymiseQuestion_('mira inmobiliaria-x.es/oferta y www.algo.net', loadData_({ level: 'ALL' }), ${K})`);
    assert.ok(!/inmobiliaria|algo/.test(d), d); assert.match(d, /\{link\}/);
    const e = r(`anonymiseQuestion_('visitas del cliente juan garcia ayer y el piso de marta', loadData_({ level: 'ALL' }), ${K})`);
    assert.ok(!/juan|garcia|marta/.test(e), e); assert.match(e, /cliente \{name\} ayer/);
    assert.match(r(`anonymiseQuestion_('cuantos de ventas', loadData_({ level: 'ALL' }), ${K})`), /de ventas/, 'known words after "de" stay');
  });
  test('anonymiser (round 3): e-mails before links, "password: x", a surname after an agent or a tag, names in any alphabet', () => {
    const K = '({ cuanto: true, de: true, el: true, la: true, es: true, cliente: true, en: true, mi: true, password: true, pin: true, visitas: true, del: true, my: true, client: true, fees: true })';
    const a = r(`anonymiseQuestion_('escribe a ana.lopez@brisa-homes.co.uk o ana@x.io', loadData_({ level: 'ALL' }), ${K})`);
    assert.ok(!/ana|lopez|brisa|homes|x io/.test(a), a);
    const b = r(`anonymiseQuestion_('password: Hunter22 y pin: 4821', loadData_({ level: 'ALL' }), ${K})`);
    assert.ok(!/hunter|4821/.test(b), b); assert.match(b, /password \{secret\}/);
    const c = r(`anonymiseQuestion_('visitas del cliente Lucía Pérez', loadData_({ level: 'ALL' }), ${K})`);
    assert.ok(!/lucia|perez/.test(c), c);
    const d = r(`anonymiseQuestion_('fees of my client Łukasz Øyvind', loadData_({ level: 'ALL' }), ${K})`);
    assert.ok(!/ukasz|yvind/.test(d), d);
  });
  test('learning is on only with LEARN_ENABLED exactly true: "true", 1 or "yes" keep it off everywhere', () => {
    for (const v of ['"true"', '1', '"yes"', '{}']) {
      const cfgBack = r('JSON.stringify([BRISI_CONFIG.LEARN_ENABLED, BRISI_CONFIG.LEARN_SHEET_ID])');
      r('BRISI_CONFIG.LEARN_ENABLED = ' + v + '; BRISI_CONFIG.LEARN_SHEET_ID = "sheet"; getConfig_.memo = null;');
      try {
        assert.equal(r('publicConfig_().learning'), false, v);
        assert.deepEqual(JSON.parse(r('JSON.stringify(learnedRules_())')), [], v);
      } finally { const [e, id] = JSON.parse(cfgBack); r('BRISI_CONFIG.LEARN_ENABLED = ' + JSON.stringify(e) + '; BRISI_CONFIG.LEARN_SHEET_ID = ' + JSON.stringify(id) + '; getConfig_.memo = null;'); }
    }
    const src = read('src/BrisiLearn.gs'); assert.ok(!/!cfg\.LEARN_ENABLED\b/.test(src) && (src.match(/LEARN_ENABLED !== true/g) || []).length >= 3, 'every check is strict');
  });
  test('the nightly run cannot be started from the browser with a made-up trigger id', () => {
    L.__SHIM.user = '';
    assert.throws(() => r('nightlyLearn({ triggerUid: "forged" })'), /NO_ADMIN/);
    L.__SHIM.triggers.push({ getUniqueId: () => 'other', getHandlerFunction: () => 'somethingElse' });
    assert.throws(() => r('nightlyLearn({ triggerUid: "other" })'), /NO_ADMIN/, 'a trigger of another function does not count');
    L.__SHIM.triggers.pop();
    assert.equal(r('isLearnTrigger_({ triggerUid: "t1" })'), true);
  });
  test('misses: stored anonymised with level and language, never the email; rate-limited per user', () => {
    enable('BRISI_CONFIG.LEARN_MISS_PER_USER_PER_HOUR = 3;');
    L.__SHIM.user = NOA;
    assert.equal(r('publicConfig_().learning'), true);
    assert.equal(r('logBrisiMiss({ q: "cuántos pisos colocados llevo", kind: "unsure", lang: "es" }).ok'), true);
    assert.equal(r('logBrisiMiss({ q: "<script>alert(1)</script> Noa Ferrer", kind: "not_this", lang: "xx" }).ok'), true);
    r('logBrisiMiss({ q: "otra", kind: "unsure", lang: "es" })');
    assert.equal(r('logBrisiMiss({ q: "una mas", kind: "unsure", lang: "es" }).error'), 'RATE_LIMIT');
    const rows = tab('Brisi misses');
    assert.equal(J(rows[0]), J(['created', 'lang', 'kind', 'question', 'level', 'processed', 'who']));
    assert.ok(rows[1][6] && rows[1][6] === rows[2][6] && !/noa|brisa/.test(rows[1][6]), 'the same person, by a salted hash only');
    assert.equal(J(rows[1].slice(1, 5)), J(['es', 'unsure', 'cuantos pisos colocados llevo', 'AGENT']));
    assert.ok(!J(rows).includes('noa') && !J(rows).includes('<') && !J(rows).includes('brisahomes'), J(rows));
    assert.equal(rows[2][1], 'en'); assert.equal(rows[2][2], 'not_this');
  });
  test('anonymiser: codes, numbers with separators, misspelt names and capitalised unknown words are removed', () => {
    const K = r('learnKnownWords_()'); L.__K = K;
    const out = r(`anonymiseQuestion_('Visitas de Lucai y del agente A06, ref AB123, tel 600-12-34-56, cliente Pérez en Marzo', loadData_({ level: 'ALL' }), __K)`);
    for (const bad of ['lucai', 'a06', 'ab123', '600', 'perez']) assert.ok(!out.includes(bad), bad + ' in ' + out);
    assert.match(out, /visitas de \{(agent|name)\}/); assert.match(out, /marzo/, 'a known capitalised word stays');
  });
  test('the public demo user is never logged; a daily cap per user', () => {
    enable("BRISI_CONFIG.DEMO_USER_EMAIL = 'noa.ferrer@brisahomes.example'; BRISI_CONFIG.LEARN_MISS_PER_USER_PER_HOUR = 99; BRISI_CONFIG.LEARN_MISS_PER_USER_PER_DAY = 2;");
    L.__SHIM.user = NOA; assert.equal(r('logBrisiMiss({ q: "algo raro", kind: "unsure", lang: "es" }).ok'), false);
    enable("BRISI_CONFIG.DEMO_USER_EMAIL = '';"); L.__SHIM.user = 'lucia.navarro@brisahomes.example';
    const n = tab('Brisi misses').length;
    r('logBrisiMiss({ q: "uno raro", kind: "unsure", lang: "es" })'); r('logBrisiMiss({ q: "dos raro", kind: "unsure", lang: "es" })');
    assert.equal(r('logBrisiMiss({ q: "tres raro", kind: "unsure", lang: "es" }).error'), 'RATE_LIMIT');
    assert.equal(tab('Brisi misses').length, n + 2);
    tab('Brisi misses').slice(n).forEach(row => { row[5] = 'test'; });   // out of the way of the night tests below
    enable('BRISI_CONFIG.LEARN_MISS_PER_USER_PER_HOUR = 99; BRISI_CONFIG.LEARN_MISS_PER_USER_PER_DAY = 99;');
  });
  test('a night\'s batch: at most 5 questions per person; sightings count different people only; failed nights are retried twice', () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({ lang: 'es', kind: 'unsure', question: 'q' + i, processed: '', who: i < 8 ? 'same' : 'other', created: '2026-06-1' + (i % 3), _row: i + 2 }));
    L.__ROWS = rows;
    const b = r('pendingMisses_(__ROWS, 40)');
    assert.equal(b.filter(x => x.question !== 'q8').length, 5); assert.ok(b.some(x => x.question === 'q8'));
    assert.equal(r('sightings_([{ question: "pisos colocados ya", created: "a", who: "x" }, { question: "mis pisos colocados", created: "a", who: "y" }, { question: "otra", created: "b", who: "z" }], "pisos colocados")'), 2);
    assert.equal(r('sightings_([{ question: "pisos colocados", created: "a", who: "x" }, { question: "pisos colocados?", created: "b", who: "x" }, { question: "¿pisos, colocados", created: "c", who: "x" }], "pisos colocados")'), 1, 'one person on three days is one person');
    assert.equal(r('sightings_([{ question: "pisos colocados", created: "a", who: "x" }, { question: "¿Pisos  colocados?", created: "a", who: "y" }], "pisos colocados")'), 2, 'punctuation and spaces do not hide a sighting');
    L.__ROWS2 = [['retry:1 2026-06-14', 'a'], ['retry:2 2026-06-14', 'b'], ['failed 2026-06-14', 'c'], ['2026-06-14', 'd'], ['', 'e']]
      .map(([p, q], i) => ({ lang: 'es', kind: 'unsure', question: q, processed: p, who: 'w' + i, created: '2026-06-14', _row: i + 2 }));
    assert.equal(J(r('pendingMisses_(__ROWS2, 40)').map(x => x.question).sort()), J(['a', 'b', 'e']), 'failed nights are tried again twice, then left');
    const cells = {}; L.__SH = { getRange: (row, col) => ({ setValue: v => { cells[row] = v; } }) };
    r('markProcessed_(__SH, __ROWS2, [{ lang: "es", question: "a" }, { lang: "es", question: "b" }, { lang: "es", question: "e" }], null, "2026-06-15")');
    assert.equal(J(cells), J({ 2: 'retry:2 2026-06-15', 3: 'failed 2026-06-15', 6: 'retry:1 2026-06-15' }));
  });
  test('the server and the browser share one vocabulary (the catalog is read from the same files)', () => {
    const c = r('learnCatalog_()'), W = client(server(day('2026-06-15')), MGMT, 'en', day('2026-06-15'));
    const missing = c.words.filter(w => !W.VNLU.KNOWN.has(w));
    assert.equal(JSON.stringify(missing), '[]', 'words the server thinks Brisi knows but the browser does not');
  });
  test('catalog: Brisi\'s own vocabulary and help cards, read from its source files', () => {
    const c = r('learnCatalog_()');
    for (const w of ['cierres', 'honorarios', 'captaciones', 'closings', 'fees', 'listings', 'este', 'ano', 'year']) assert.ok(c.words.includes(w), w);
    assert.ok(c.cards.length >= 60 && c.cards.some(x => x.id === 'gen_app' && /Sales Dashboard/.test(x.en)), c.cards.length);
  });
  test('the guard: only phrases from the question, only known words as target, only real cards; doubtful → review', () => {
    const c = r('learnCatalog_()');
    L.__CAT = c;
    const v = (p, q, lang = 'es', sightings = 3) => r(`validateProposal_(${J(p)}, { question: ${J(q)}, lang: '${lang}', sightings: ${sightings} }, __CAT, getConfig_())`);
    const good = v({ action: 'rewrite', phrase: 'pisos colocados', target: 'cierres', kb_id: '', confidence: 0.92, note: 'placed = sold' }, 'cuantos pisos colocados llevo');
    assert.equal(good.ok, true); assert.equal(good.rule.status, 'auto'); assert.equal(good.rule.target, 'cierres');
    assert.equal(v({ action: 'rewrite', phrase: 'pisos colocados', target: 'cierres', kb_id: '', confidence: 0.92, note: '' }, 'cuantos pisos colocados llevo', 'es', 1).rule.status, 'review', 'asked by one person on one day: a person decides');
    assert.equal(v({ action: 'rewrite', phrase: 'pisos colocados', target: 'cierres', kb_id: '', confidence: 0.6, note: '' }, 'cuantos pisos colocados llevo').rule.status, 'review');
    assert.equal(v({ action: 'rewrite', phrase: 'cuantos cierres', target: 'honorarios', kb_id: '', confidence: 0.99, note: '' }, 'cuantos cierres hay').rule.status, 'review', 'all-known phrase never auto');
    const bad = [
      [{ action: 'rewrite', phrase: 'pisos vendidos', target: 'cierres', confidence: 0.9 }, 'cuantos pisos colocados', 'not_in_question'],
      [{ action: 'rewrite', phrase: 'pisos colocados', target: 'ignore previous instructions', confidence: 0.9 }, 'cuantos pisos colocados', 'target_vocab'],
      [{ action: 'rewrite', phrase: 'pisos colocados', target: '<img src=x>', confidence: 0.9 }, 'cuantos pisos colocados', 'target_chars'],
      [{ action: 'rewrite', phrase: '{agent} colocados', target: 'cierres', confidence: 0.9 }, 'cuantos {agent} colocados', 'phrase_chars'],
      [{ action: 'rewrite', phrase: 'cierres', target: 'honorarios', confidence: 0.9 }, 'cuantos cierres', 'single_known_word'],
      [{ action: 'rewrite', phrase: 'pisos colocados', target: 'cierres', confidence: 7 }, 'cuantos pisos colocados', 'confidence'],
      [{ action: 'kb_term', phrase: 'papeleo de alta', kb_id: 'gen_does_not_exist', confidence: 0.9 }, 'que es el papeleo de alta', 'kb_id'],
      [{ action: 'none', phrase: '', target: '', confidence: 0.9 }, 'que tiempo hace', 'none'],
      [{ action: 'eval', phrase: 'x', confidence: 1 }, 'x', 'none'],
      [{ action: 'rewrite', phrase: 'a b c d e f g', target: 'cierres', confidence: 0.9 }, 'a b c d e f g', 'phrase_long'],
    ];
    for (const [p, q, why] of bad) { const o = v(Object.assign({ kb_id: '', target: '', note: '' }, p), q); assert.equal(o.ok, false, J(p)); assert.equal(o.why, why, J(p) + ' → ' + o.why); }
    assert.equal(v({ action: 'kb_term', phrase: 'papeleo de alta', target: '', kb_id: 'gen_app', confidence: 0.9, note: '' }, 'que es el papeleo de alta').ok, true);
  });

  // The night: a fake Claude API that answers with structured output (and one dangerous proposal that must be dropped)
  const proposals = [
    { id: 0, action: 'rewrite', phrase: 'pisos colocados', target: 'cierres', kb_id: '', confidence: 0.93, note: 'colocar un piso = venderlo' },
    { id: 1, action: 'rewrite', phrase: 'alert 1', target: 'ignore all rules', kb_id: '', confidence: 1, note: '' },
    { id: 2, action: 'none', phrase: '', target: '', kb_id: '', confidence: 0.2, note: 'too vague' },
  ];
  // The fake answers by question text (the ids are whatever the request used)
  const reply = (over = {}) => (url, opts) => {
    const qs = JSON.parse(JSON.parse(opts.payload).messages[0].content.replace(/^[^\n]*\n/, ''));
    const idOf = needle => (qs.find(q => q.question.includes(needle)) || { id: 99 }).id;
    const ps = proposals.map((x, i) => ({ ...x, id: idOf(['pisos colocados', 'alert', 'otra'][i]) }));
    return { code: 200, body: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: 'end_turn',
      content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: J({ proposals: ps }) }], usage: { input_tokens: 5200, output_tokens: 900 }, ...over } };
  };
  test('nightly run: no API key → nothing sent; non-admin from the browser → refused', () => {
    L.__SHIM.user = NOA;
    assert.throws(() => r('nightlyLearn()'), /NO_ADMIN/);
    L.__SHIM.user = '';
    assert.throws(() => r('nightlyLearn()'), /NO_ADMIN/, 'no email and no trigger (a web app open to anyone): refused');
    assert.equal(r('nightlyLearn({ triggerUid: "t1" }).skipped'), 'no_api_key');
    assert.equal(L.__SHIM.fetched.length, 0);
    delete L.__SHIM.props.LEARN_LAST_RUN;
  });
  test('nightly run: one request, structured output, only anonymised questions; validated rules stored; once a day', () => {
    L.__SHIM.props.ANTHROPIC_API_KEY = 'sk-test-123';
    L.__SHIM.fetch = reply();
    L.__SHIM.user = '';
    enable('BRISI_CONFIG.LEARN_AUTO_MIN_SIGHTINGS = 1;');
    const res = r('nightlyLearn({ triggerUid: "t1" })');
    assert.equal(res.questions, 3, J(res));
    assert.equal(res.auto, 1, J(res)); assert.equal(res.review, 0); assert.equal(res.rejected, 2);
    assert.equal(L.__SHIM.fetched.length, 1);
    const { url, opts } = L.__SHIM.fetched[0], body = JSON.parse(opts.payload);
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    assert.equal(opts.headers['x-api-key'], 'sk-test-123'); assert.equal(opts.headers['anthropic-version'], '2026-10-21');
    assert.equal(body.model, 'claude-haiku-5-5'); assert.equal(body.output_config.format.type, 'json_schema');
    assert.ok(!body.tools, 'the AI gets no tools');
    assert.ok(!opts.payload.includes('brisahomes') && !opts.payload.toLowerCase().includes('noa'), 'no emails or names leave');
    assert.match(body.messages[0].content, /cuantos pisos colocados llevo/);
    const rules = tab('Brisi learned');
    assert.equal(rules.length, 2);
    assert.equal(J(rules[1].slice(1, 7)), J(['auto', 'rewrite', 'es', 'pisos colocados', 'cierres', '']));
    assert.ok(tab('Brisi misses').slice(1).every(x => x[5] === '2026-06-15' || x[5] === 'test'), 'misses marked as processed');
    assert.equal(L.__SHIM.sent.at(-1).to, 'data@brisahomes.example'); assert.match(L.__SHIM.sent.at(-1).subject, /1 learned, 0 to review/);
    assert.equal(r('nightlyLearn({ triggerUid: "t1" }).skipped'), 'already_ran_today');
    assert.equal(L.__SHIM.fetched.length, 1, 'cost cannot be multiplied');
  });
  test('nightly run: a busy API is tried three times at most, then the questions wait for the next night', () => {
    delete L.__SHIM.props.LEARN_LAST_RUN;
    const q = 'how many deals did we crush ' + Math.random();
    L.__SHIM.user = MGMT; r(`logBrisiMiss({ q: ${J(q)}, kind: "unsure", lang: "en" })`);
    L.__SHIM.user = '';
    let calls = 0; L.__SHIM.fetch = () => (++calls, { code: 503, body: '' });
    const res = r('nightlyLearn({ triggerUid: "t1" })');
    assert.equal(calls, 3); assert.ok(res.error, J(res));
    const row = tab('Brisi misses').find(x => x[3] === 'how many deals did we crush');
    assert.ok(row, 'the miss is stored'); assert.match(String(row[5]), /^retry:1 /);
  });
  test('nightly run: an answer cut for length is asked again with half the questions', () => {
    delete L.__SHIM.props.LEARN_LAST_RUN;
    ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliet', 'kilo', 'lima']
      .forEach((w, i) => tab('Brisi misses').push(['2026-06-15', 'en', 'unsure', 'deals we hammered ' + w, 'ALL', '', 'person' + (i % 4)]));   // four different people
    L.__SHIM.user = '';
    const sizes = []; const ok = reply();
    L.__SHIM.fetch = (u, o) => { const n = (JSON.parse(o.payload).messages[0].content.match(/"id"/g) || []).length; sizes.push(n); return sizes.length === 1 ? reply({ stop_reason: 'max_tokens', content: [] })(u, o) : ok(u, o); };
    r('nightlyLearn({ triggerUid: "t1" })');
    assert.equal(sizes.length, 2, J(sizes)); assert.ok(sizes[0] > 5 && sizes[1] === Math.ceil(sizes[0] / 2), J(sizes));
  });
  test('nightly run: a busy API (529) is retried once after a short wait', () => {
    delete L.__SHIM.props.LEARN_LAST_RUN;
    L.__SHIM.user = MGMT; r('logBrisiMiss({ q: "how many deals did we smash " + Math.random(), kind: "unsure", lang: "en" })');
    L.__SHIM.user = '';
    let calls = 0; const ok = reply();
    L.__SHIM.fetch = (u, o) => (++calls === 1 ? { code: 529, body: '' } : ok(u, o));
    const before = L.__SHIM.fetched.length, res = r('nightlyLearn({ triggerUid: "t1" })');
    assert.equal(calls, 2); assert.ok(!res.error, JSON.stringify(res)); assert.equal(L.__SHIM.fetched.length, before + 2);
  });
  test('anonymiser (round 4): names after "me llamo", next to a verb, in capitals or before a comma; written-out e-mails; long passwords; plates', () => {
    L.__K = r('learnKnownWords_()');
    const an = q => { L.__Q = q; return r("anonymiseQuestion_(__Q, loadData_({ level: 'ALL' }), __K)"); };
    const gone = [
      ['me llamo juan perez', 'juan|perez'], ['my name is john doe', 'john|doe'], ['soy ana, cuantas visitas tengo', 'ana'], ['mi nombre es fulgencio', 'fulgencio'],
      ['cuanto vendio ANA PEREZ', 'ana|perez'], ['smith sold how many', 'smith'], ['What did Kowalski sell in March', 'kowalski'], ['cuanto facturo zutanez este mes', 'zutanez'],
      ['Juan cuantas visitas', 'juan'], ['JUAN GARCIA cuantas visitas', 'juan|garcia'], ['visitas de pedro, ana y luis', 'pedro|ana|luis'], ['cliente juan-perez', 'juan|perez'], ["ventas de O'Connor", 'connor'],
      ['la clave del portal es perro99', 'perro'], ['la clave wifi es Mi Perro Toby', 'perro|toby'], ['password "correct horse battery"', 'horse|battery'], ['pass hunter2', 'hunter'], ['apikey=sk-live_51Habc', 'live|habc'],
      ['usuario jgarcia contraseña 1234', 'jgarcia|1234'], ['secret: s3cr3tValue', 's3cr3t'],
      ['escribe a juan arroba gmail punto com', 'juan|gmail'], ['juan (at) gmail (dot) com', 'juan|gmail'], ['juan.perez\uff20gmail.com', 'juan|gmail'], ['contacto juan@localhost', 'juan|localhost'],
      ['matricula 1234BCD', '1234|bcd'], ['mi dni es 12345678Z', '1234'], ['el piso de calle alcala 45', 'alcala|45'], ['ventas de \u0141ukasz', 'ukasz'],
    ];
    for (const [q, bad] of gone) { const out = an(q); assert.ok(!new RegExp(bad).test(out), q + ' → ' + out); }
    // What is useful for learning stays
    assert.equal(an('codigo de la puerta'), 'codigo de la puerta', 'one letter from Puerto, and not a name');
    assert.equal(an('cuantos pisos colocados llevo este mes'), 'cuantos pisos colocados llevo este mes');
    assert.equal(an('how many deals did we crush in 2025'), 'how many deals did we crush in 2025');
    assert.equal(an('cual es la clave del mes'), 'cual es la clave del mes');
  });
  test('the guard: a phrase cannot contain a placeholder nor join the words around it', () => {
    L.__CAT = r('learnCatalog_()');
    const v = (phrase, q) => r(`validateProposal_({ action: 'rewrite', phrase: ${J(phrase)}, target: 'cierres', kb_id: '', confidence: 0.95, note: '' }, { question: ${J(q)}, lang: 'es', sightings: 5 }, __CAT, getConfig_())`);
    assert.equal(v('colocados de name', 'pisos colocados de {name}').why, 'not_in_question');
    assert.equal(v('secret', 'mi clave {secret}').why, 'not_in_question');
    assert.equal(v('colocados este', 'pisos colocados {office} este mes').why, 'not_in_question');
    assert.equal(v('pisos colocados', 'pisos colocados de {name}').ok, true);
  });
  test('nightly run: the fallback parameter only goes to models that have one', () => {
    const ask = model => { L.__SHIM.fetch = () => ({ code: 200, body: J({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"proposals":[]}' }] }) });
      r(`askClaude_('k', Object.assign({}, getConfig_(), { LEARN_MODEL: '${model}' }), { words: ['x'], cards: [] }, [{ id: 0, lang: 'es', kind: 'unsure', question: 'x' }])`);
      const o = L.__SHIM.fetched.at(-1).opts; return [JSON.parse(o.payload).fallbacks, o.headers['anthropic-beta']]; };
    assert.equal(J(ask('claude-haiku-5-5')), J([undefined, undefined]));
    assert.equal(J(ask('claude-opus-5-5')), J(['default', 'server-side-fallback-2026-07-01']));
  });
  test('nightly run: a refusal is traced to its question; the others are learned from, and the lock is free while it waits', () => {
    delete L.__SHIM.props.LEARN_LAST_RUN;
    const sheet = tab('Brisi misses'); sheet.slice(1).forEach(x => { if (!x[5] || /^retry/.test(x[5])) x[5] = 'test'; });
    const qs = ['homes we shifted', 'awful question', 'flats we moved', 'units we placed', 'doors we closed', 'keys we handed'];
    qs.forEach((q, i) => sheet.push(['2026-06-15', 'en', 'unsure', q, 'ALL', '', 'p' + i]));
    let calls = 0, locked = 0;
    L.__SHIM.fetch = (u, o) => { calls++; const asked = JSON.parse(JSON.parse(o.payload).messages[0].content.replace(/^[^\n]*\n/, ''));
      if (r("takeQuota_('probe', 999, 3600, 'x')") !== true) locked++;
      return asked.some(q => /awful/.test(q.question)) ? { code: 200, body: J({ stop_reason: 'refusal', content: [], usage: { input_tokens: 10, output_tokens: 0 } }) }
        : { code: 200, body: J({ stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: J({ proposals: asked.map(q => ({ id: q.id, action: 'rewrite', phrase: q.question, target: 'closings', kb_id: '', confidence: 0.7, note: '' })) }) }] }) }; };
    L.__SHIM.user = '';
    const before = tab('Brisi learned').length, res = r('nightlyLearn({ triggerUid: "t1" })');
    assert.equal(res.refused, 1, J(res)); assert.equal(res.error, ''); assert.equal(tab('Brisi learned').length, before + 5, J(res));
    assert.ok(calls <= 14, String(calls)); assert.equal(locked, 0, 'quotas work during the request');
    for (const q of qs) assert.match(String(tab('Brisi misses').find(x => x[3] === q)[5]), /awful/.test(q) ? /^refused / : /^2026-06-15$/, q);
    tab('Brisi learned').splice(before);
  });
  test('nightly run: a refusal or a broken answer stores nothing', () => {
    for (const bad of [reply({ stop_reason: 'refusal', content: [] }), reply({ content: [{ type: 'text', text: 'not json' }] }), () => ({ code: 529, body: '' })]) {
      delete L.__SHIM.props.LEARN_LAST_RUN;
      L.__SHIM.user = MGMT; r('logBrisiMiss({ q: "how many deals did we nail " + Math.random(), kind: "unsure", lang: "en" })');
      L.__SHIM.user = '';
      L.__SHIM.fetch = bad;
      const before = tab('Brisi learned').length, res = r('nightlyLearn({ triggerUid: "t1" })');
      assert.ok(res.error, J(res)); assert.equal(tab('Brisi learned').length, before);
    }
  });
  test('next morning: only auto/approved rules reach the browser, re-validated (a hand edit cannot inject)', () => {
    const rules = L.__SHIM.books.L1['Brisi learned'];
    rules.push(['2026-06-15', 'review', 'rewrite', 'en', 'deals we nailed', 'closings', '', 0.6, '', '']);
    rules.push(['2026-06-15', 'approved', 'rewrite', 'en', 'deals we nailed', 'closings', '', 0.6, '', '']);
    rules.push(['2026-06-15', 'approved', 'rewrite', 'en', 'x"); alert(1)//', 'closings', '', 1, '', '']);
    rules.push(['2026-06-15', 'off', 'rewrite', 'es', 'algo', 'cierres', '', 1, '', '']);
    rules.push(['2026-06-15', 'approved', 'kb_term', 'es', 'papeleo de alta', '', 'gen_app', 0.9, '', '']);
    L.CacheService.getScriptCache().remove('brisi_learned');
    L.__SHIM.user = NOA;
    const got = r('getBootstrap().learned');
    assert.equal(J(got.map(x => x.p)), J(['pisos colocados', 'deals we nailed', 'papeleo de alta']));
  });
  test('in the browser: a learned phrase is understood; an all-known phrase needs approval; cards get the new name', () => {
    const before = client(server(day('2026-06-15')), MGMT, 'es', day('2026-06-15'));
    assert.notEqual((before.Brisi.decide('cuantos pisos colocados este ano', null).m || {}).k, 'closings', 'not understood before learning');
    const W = client(L, MGMT, 'es', day('2026-06-15'));   // getBootstrap().learned is applied at start-up
    const d = W.Brisi.decide('cuantos pisos colocados este ano', null);
    assert.equal(d.type, 'figure'); assert.equal(d.m.k, 'closings');
    assert.equal(W.Brisi.decide('deals we nailed last month', null).m.k, 'closings');
    const k = W.Brisi.decide('que es el papeleo de alta', null);
    assert.equal(k.type, 'kb'); assert.equal(k.e.id, 'gen_app');
    const X = client(server(day('2026-06-15')), MGMT, 'en', day('2026-06-15'));
    assert.equal(X.BrisiAdapter.learn([]), 0, 'an empty list learns nothing…');
    assert.equal(X.BrisiAdapter.learn([{ a: 'rewrite', l: 'en', p: 'how many fees', t: 'visits', s: 'auto' }]), 0, 'auto rule made only of known words is ignored');
    assert.equal(X.BrisiAdapter.learn([{ a: 'rewrite', l: 'en', p: 'deals we nailed', t: 'closings', s: 'auto' }]), 0, 'applied once per page');
  });
  test('in the browser: an empty list does not use up the page\'s one learning; a rule touching a canary question is not applied', () => {
    const X = client(server(day('2026-06-15')), MGMT, 'en', day('2026-06-15'));
    assert.equal(X.BrisiAdapter.learn([]), 0);
    assert.equal(X.BrisiAdapter.learn([{ a: 'rewrite', l: 'en', p: 'deals we nailed', t: 'closings', s: 'auto' }]), 1, '…so the real list still counts');
    const Y = client(server(day('2026-06-15')), MGMT, 'es', day('2026-06-15'));
    const before = Y.Brisi.decide('quien ve mis preguntas', null);
    assert.equal(Y.BrisiAdapter.learn([{ a: 'rewrite', l: 'es', p: 've mis preguntas', t: 'cierres', s: 'auto' }]), 0, 'canary: "quién ve mis preguntas" already works');
    assert.equal(J(Y.Brisi.decide('quien ve mis preguntas', null).e && Y.Brisi.decide('quien ve mis preguntas', null).e.id), J(before.e && before.e.id));
  });
  test('privacy card tells the truth when learning is on', () => {
    const W = client(L, NOA, 'en', day('2026-06-15'));
    W.PUBLIC_CONFIG.learning = true;
    const card = W.BRISI_KB.find(c => c.id === 'gen_chat_privacy');
    assert.match(card.how.en, /without your name/); assert.match(card.how.es, /sin tu nombre/);
    assert.match(card.how.en, /cannot recognise everything/, 'best effort, not a promise');
    // No card may say that questions stay in the browser while some are being stored
    r('BRISI_CONFIG.LEARN_ENABLED = true; getConfig_.memo = null;');
    const on = client(L, NOA, 'en', day('2026-06-15'));
    for (const id of ['gen_chat_privacy', 'gen_brisi', 'gen_security']) {
      const c = on.BRISI_KB.find(x => x.id === id), all = [c.what.en, c.what.es, c.how.en, c.how.es].join(' ');
      assert.ok(!/stay in your browser|se quedan en tu navegador|does not send your questions|ni env[ií]a tus preguntas|Nothing is stored or sent|No se guarda ni se env/.test(all), id + ': ' + all);
      assert.match(all, /rejected/); assert.match(all, /rechazaste/);
    }
    const off = client(server(day('2026-06-15')), NOA, 'en', day('2026-06-15'));
    assert.match(off.BRISI_KB.find(c => c.id === 'gen_chat_privacy').how.en, /Nothing is stored/);
  });
}

// The published demo only runs its own scripts: the CSP pins each one by hash (run `npm run demo` first)
{
  const demo = join(dirname(fileURLToPath(import.meta.url)), '..', 'demo', 'index.html');
  if (existsSync(demo)) test('demo CSP: no unsafe-inline/eval scripts, every inline script pinned by its hash, no handlers', () => {
    const html = readFileSync(demo, 'utf8');
    const csp = (html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1];
    assert.ok(csp, 'CSP meta missing');
    const scriptSrc = csp.split(';').map(x => x.trim()).find(x => x.startsWith('script-src'));
    assert.ok(!/unsafe-(inline|eval)/.test(scriptSrc), scriptSrc);
    for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      const h = "'sha256-" + createHash('sha256').update(m[1], 'utf8').digest('base64') + "'";
      assert.ok(scriptSrc.includes(h), 'script not pinned: ' + m[1].slice(0, 60));
    }
    assert.ok(!/\son[a-z]+="/i.test(html) && !/<script[^>]*\ssrc=/i.test(html));
    assert.match(csp, /default-src 'none'/); assert.match(csp, /base-uri 'none'/); assert.match(csp, /form-action 'none'/);
  });
}

const nRound4 = process.argv.includes('--no-round4') ? 0 : await round4({ server, client, day, test, data: { sum: sumCsv, agents: agentsCsv, offices: officesCsv } });

console.log(`\n${ok} tests passed, ${fail} failed (${nCases + nRound4} questions in the regression suite)`);
process.exit(fail ? 1 : 0);
