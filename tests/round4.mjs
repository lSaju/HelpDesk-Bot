// Round 4 of the beta: questions that got a wrong, partial or misleading answer, asked again as conversations and read as the
// user reads them (tests/render.mjs renders the bubble as text). Every expected figure is added up here from data/sample/*.csv,
// never taken from Brisi. "Today" is Tue 29 Dec 2026, except where a January date is given.
import { miniDocument, askText } from './render.mjs';

const TODAY = '2026-12-29';
/** data: { sum(metric, from, to, filter), agents, offices } over the CSV. */
export function conversations({ sum, agents, offices }) {
  const id = n => agents.find(a => a[1] === n)[0], off = n => offices.find(o => o[1] === n)[0], offOf = Object.fromEntries(agents.map(a => [a[0], a[2]]));
  const of = n => { const k = id(n); return r => r[1] === k; }, inO = n => { const k = off(n); return r => offOf[r[1]] === k; };
  const upto = to => (to > TODAY ? TODAY : to), Y = (m, y, f) => sum(m, y + '-01-01', upto(y + '-12-31'), f), P = (m, a, b, f) => sum(m, a, upto(b), f);
  const eur = v => v.toLocaleString('de-DE') + ' €', gbp = v => '€' + v.toLocaleString('en-US'), n = v => v.toLocaleString('de-DE'), en = v => v.toLocaleString('en-US');
  const pct = (a, b) => { const x = Math.round((a - b) / b * 1000) / 10; return (x < 0 ? '−' : '+') + Math.abs(x).toFixed(1).replace('.', ',') + ' %'; };
  const Q = (m, y, q, f) => P(m, y + '-' + String(q * 3 - 2).padStart(2, '0') + '-01', y + '-' + String(q * 3).padStart(2, '0') + '-31', f);
  const lucia = of('Lucía Navarro'), hugo = of('Hugo Serrano'), noa = of('Noa Ferrer'), rib = inO('Ribera');
  const best = (m, y, except) => agents.filter(a => !except(a)).map(a => [a[1], Y(m, y, r => r[1] === a[0])]).sort((a, b) => b[1] - a[1]);
  const no = (...ms) => r => ms.indexOf(+r[0].slice(5, 7)) < 0, and = (f, g) => r => f(r) && g(r), A8 = no(8);
  const T3 = best('visits', 2026, a => a[1] === 'Lucía Navarro'), M = 'management';
  return [
    // Lists and sums
    [M, 'es', [['honorarios de Q3 vs Q4 de 2025', [eur(Q('fees', 2025, 3)), eur(Q('fees', 2025, 4))]]]],
    [M, 'es', [['cierres de Q1, Q2 y Q3 de 2026 sumados', [n(Q('closings', 2026, 1)), n(Q('closings', 2026, 2)), n(Q('closings', 2026, 3)), 'Total ' + n(Q('closings', 2026, 1) + Q('closings', 2026, 2) + Q('closings', 2026, 3))]]]],
    [M, 'es', [['dame la facturacion total de 2023, 2024 y 2025', [2023, 2024, 2025].map(y => eur(Y('fees', y)))], ['¿cuál fue el mejor año?', [String([2023, 2024, 2025].sort((a, b) => Y('fees', b) - Y('fees', a))[0])]]]],
    [M, 'es', [['facturacion del primer semestre', [eur(P('fees', '2026-01-01', '2026-06-30'))]], ['y del segundo', [eur(P('fees', '2026-07-01', '2026-12-31'))]], ['suma las dos', [eur(Y('fees', 2026))]]]],
    ['ribera.manager', 'es', [['cuantas valoraciones hicimos en el primer trimestre', [n(Q('valuations', 2026, 1, rib))]], ['¿y en el segundo?', [n(Q('valuations', 2026, 2, rib))]], ['¿y en el tercero?', [n(Q('valuations', 2026, 3, rib))]],
      ['suma los tres', [n(P('valuations', '2026-01-01', '2026-09-30', rib))]]]],
    [M, 'en', [['fees for Lucia this year', [gbp(Y('fees', 2026, lucia))]], ['and Hugo?', [gbp(Y('fees', 2026, hugo))]], ['and both together?', [gbp(Y('fees', 2026, lucia) + Y('fees', 2026, hugo))]]]],
    [M, 'es', [['oye brisi cuanto hemos facturado en lo que va de diciembre', [eur(P('fees', '2026-12-01', '2026-12-29'))]], ['¿y en noviembre entero?', [eur(P('fees', '2026-11-01', '2026-11-30'))]],
      ['¿cuánto es la diferencia entre los dos?', [eur(Math.abs(P('fees', '2026-12-01', '2026-12-29') - P('fees', '2026-11-01', '2026-11-30')))]], ['¿y respecto a diciembre del año pasado?', [eur(P('fees', '2025-12-01', '2025-12-29')) + '|' + eur(P('fees', '2025-12-01', '2025-12-31'))]]]],
    // Best and worst years of a person or an office
    [M, 'es', [['mejor año de Noa Ferrer en honorarios', ['Noa Ferrer', String([2023, 2024, 2025, 2026].sort((a, b) => Y('fees', b, noa) - Y('fees', a, noa))[0]) + ' (' + eur(Math.max(...[2023, 2024, 2025, 2026].map(y => Y('fees', y, noa)))) + ')']]]],
    [M, 'es', [['peor año de la oficina de Ribera en cierres', [2023, 2024, 2025, 2026].map(y => n(Y('closings', y, rib)))]]],
    // Exclusions
    [M, 'es', [['honorarios de Ribera sin Noa este año', [eur(Y('fees', 2026, r => rib(r) && !noa(r)))]], ['¿y sin Bruno?', [eur(Y('fees', 2026, r => rib(r) && !of('Bruno Lozano')(r)))]]]],
    [M, 'es', [['cierres sin Lucía', [n(Y('closings', 2026, r => !lucia(r)))]]]],
    [M, 'es', [['top 3 agentes en cierres sin Lucía este año', ['Sin contar a Lucía Navarro'], /1\. Lucía|a 0/], ['y en visitas?', [T3[0][0] + ' ' + n(T3[0][1]), T3[2][0] + ' ' + n(T3[2][1]), 'Sin contar a Lucía Navarro'], /\d\. Lucía/],
      ['y el tercero?', [T3[2][0], n(T3[2][1])]]]],
    ['ribera.manager', 'en', [['closings of the whole company minus Ribera', ['nothing'], /\d/]]],
    [M, 'en', [['closings of the whole company minus Ribera this year', [en(Y('closings', 2026, r => !rib(r)))]]]],
    // The same stretch in another year
    [M, 'es', [['visitas de marzo a junio de 2025', [n(P('visits', '2025-03-01', '2025-06-30'))]], ['y los mismos meses de 2024', [n(P('visits', '2024-03-01', '2024-06-30'))]]]],
    [M, 'en', [['fees this year', [gbp(Y('fees', 2026))]], ['what about the same point in 2024?', [gbp(P('fees', '2024-01-01', '2024-12-29'))]]]],
    // Two figures divided
    [M, 'es', [['cuántas ofertas por cierre este año', [(Y('offers', 2026) / Y('closings', 2026)).toFixed(1).replace('.', ','), n(Y('offers', 2026)), n(Y('closings', 2026))]]]],
    // Movable feasts are compared with the same feast, and the answer says so
    [M, 'es', [['honorarios en semana santa', [eur(P('fees', '2026-03-29', '2026-04-05')), eur(P('fees', '2025-04-13', '2025-04-20')), 'Semana Santa 2025']]]],
    [M, 'es', [['honorarios del black friday', [eur(P('fees', '2026-11-27', '2026-11-27')), 'Black Friday 2025']]]],
    [M, 'en', [['fees on christmas day', ['€0'], /only 0 closings/i]]],
    // What was not used is said, not swallowed
    [M, 'es', [['honorarios de Noa para llegar a 200k', ['No he usado «para llegar a 200k»']]]],
    [M, 'en', [['closings per day this month', ['I haven’t used “per day”']]]],
    [M, 'es', [['cuánto facturó la oficina con más agentes', ['No he usado «con mas agentes»']]]],
    [M, 'es', [['visitas del mes pasado sin fines de semana', ['No he usado «sin fines de semana»', n(P('visits', '2026-11-01', '2026-11-30'))]]]],
    [M, 'es', [['visitas de Q1 2025 sin agosto', ['No he usado «sin agosto»', n(Q('visits', 2025, 1))]]]],
    // "The year before" is the one before the year on screen; "last year" is the one before today
    [M, 'es', [['honorarios de 2025', [eur(Y('fees', 2025))]], ['¿y el año anterior?', ['· 2024', eur(Y('fees', 2024))]], ['¿y el año anterior?', ['· 2023', eur(Y('fees', 2023))]]]],
    [M, 'es', [['honorarios de este año', [eur(Y('fees', 2026))]], ['¿y el año anterior?', ['· 2025', eur(Y('fees', 2025))]]]],
    [M, 'es', [['honorarios de 2024', [eur(Y('fees', 2024))]], ['¿y el año pasado?', ['· 2025', eur(Y('fees', 2025))]]]],
    [M, 'es', [['honorarios de marzo de 2025', ['marzo 2025']], ['y visitas del año anterior', ['marzo 2024', n(P('visits', '2024-03-01', '2024-03-31'))]]]],
    [M, 'es', [['honorarios de 2025 sin agosto', [eur(Y('fees', 2025, A8))]], ['¿y el año anterior?', ['2024 sin agosto', eur(Y('fees', 2024, A8))]]]],
    [M, 'es', [['honorarios de 2025', [eur(Y('fees', 2025))]], ['compáralo con el año anterior', ['2025 vs 2024', eur(Y('fees', 2025)), eur(Y('fees', 2024))]]]],
    [M, 'es', [['honorarios del año anterior', ['· 2025', eur(Y('fees', 2025))]]]],
    [M, 'en', [['visits in march 2025', ['March 2025']], ['and closings the previous year?', ['March 2024', en(P('closings', '2024-03-01', '2024-03-31'))]]]],
    // Months left out: the figure, the comparison, the follow-ups, rankings, by month, two periods, rolling periods
    [M, 'es', [['honorarios del año pasado sin agosto', ['2025 sin agosto', eur(Y('fees', 2025, A8)), eur(Y('fees', 2024, A8))], /No he usado/], ['¿y sin julio ni agosto?', ['2025 sin julio ni agosto', eur(Y('fees', 2025, no(7, 8)))]], ['¿y con julio y agosto?', [eur(Y('fees', 2025))], /sin /]]],
    [M, 'en', [['fees last year excluding august', ['2025 excluding August', gbp(Y('fees', 2025, A8)), gbp(Y('fees', 2024, A8))], /haven’t used/], ['and visits?', [en(Y('visits', 2025, A8))]], ['and Hugo?', [en(Y('visits', 2025, and(hugo, A8)))]], ['and this year?', ['2026 to date excluding August', en(Y('visits', 2026, and(hugo, A8)))]]]],
    [M, 'es', [['honorarios en 2025', [eur(Y('fees', 2025))]], ['¿y sin agosto?', ['2025 sin agosto', eur(Y('fees', 2025, A8))]]]],
    [M, 'es', [['honorarios este año sin agosto', [eur(Y('fees', 2026, A8))]], ['compáralo con el año pasado', [eur(Y('fees', 2026, A8)), eur(P('fees', '2025-01-01', '2025-12-29', A8))]], ['¿y todo el año pasado?', [eur(Y('fees', 2025))], /sin agosto/]]],
    [M, 'es', [['honorarios 2025 vs 2024 sin agosto', [eur(Y('fees', 2025, A8)), eur(Y('fees', 2024, A8))]]]],
    [M, 'es', [['honorarios de 2025 menos agosto', [eur(Y('fees', 2025, A8))], /peor|menos cifra/]]],
    [M, 'es', [['visitas del año pasado sin contar el verano', [n(Y('visits', 2025, no(6, 7, 8)))]]]],
    [M, 'en', [['visits in 2025 without Q3', [en(Y('visits', 2025, no(7, 8, 9)))]]]],
    [M, 'en', [['fees yoy excluding august', [gbp(Y('fees', 2026, A8)), gbp(P('fees', '2025-01-01', '2025-12-29', A8))]]]],
    [M, 'en', [['visits last 12 months without august', ['last 12 months excluding August', en(P('visits', '2025-12-30', '2026-12-29', A8))]]]],
    [M, 'en', [['visits from november 2025 to february 2026 without december', [en(P('visits', '2025-11-01', '2026-02-28', no(12)))]]]],
    [M, 'es', [['visitas de Ribera sin Noa ni agosto en 2025', [n(Y('visits', 2025, and(r => rib(r) && !noa(r), A8)))]]]],
    [M, 'es', [['cierres de 2025 sin agosto ni Ribera', [n(Y('closings', 2025, and(r => !rib(r), A8)))]]]],
    [M, 'es', [['ranking de cierres de 2025 sin agosto', ['1. Lucía Navarro ' + n(Y('closings', 2025, and(lucia, A8)))]]]],
    [M, 'es', [['cierres por mes de 2025 sin agosto', ['julio ' + n(P('closings', '2025-07-01', '2025-07-31'))], /agosto \d/]]],
    [M, 'es', [['mejor mes de 2025 sin septiembre', ['mayo', eur(P('fees', '2025-05-01', '2025-05-31'))], /septiembre \(/]]],
    ['noa.ferrer', 'es', [['mis visitas del año pasado sin agosto', [n(Y('visits', 2025, and(noa, A8)))]], ['visitas de Hugo sin agosto', ['solo tus cifras'], /\d/]]],
    ['ribera.manager', 'es', [['visitas de 2025 sin agosto', [n(Y('visits', 2025, and(rib, A8)))]], ['honorarios de Centro sin agosto', ['No tienes permiso'], /\d/]]],
    // One rounding rule, minus sign and all: the percentage is the one of the figures shown
    [M, 'es', [['honorarios de noviembre', [eur(P('fees', '2026-11-01', '2026-11-30')), pct(P('fees', '2026-11-01', '2026-11-30'), P('fees', '2025-11-01', '2025-11-30'))]]]],
    // What the dashboard does not have
    [M, 'en', [['margin per office', ['CARD gen_not_here']]]], [M, 'en', [['email me this', ['CARD gen_print']]]],
    ['noa.ferrer', 'es', [['por qué no puedo ver el ranking', ['CARD gen_access']]]],
    [M, 'es', [['cuántos agentes tiene Alameda', agents.filter(a => a[2] === off('Alameda')).map(a => a[1])]]],
  ];
}
/** The start of the year: [date, user, language, question, must say, must not say] */
export const JANUARY = [
  ['2027-01-05', 'management', 'es', 'honorarios este año', /El año acaba de empezar \(5 días\)/, /Solo 0/],
  ['2027-01-05', 'management', 'en', 'fees this year', /The year has only just started \(5 days\)/, /Only 0/],
  ['2027-01-05', 'management', 'es', 'ranking de honorarios este año', /El año acaba de empezar \(5 días\), así que son muy pocos días/, /comparaci/],
  ['2027-01-05', 'management', 'es', 'cierres este trimestre', /El trimestre acaba de empezar \(5 días\)/, null],
  ['2027-01-05', 'management', 'es', 'honorarios este mes', /El mes acaba de empezar \(5 días\)/, null],
  ['2027-01-05', 'management', 'es', 'honorarios', /así que es 2026/, null],
  ['2027-01-05', 'management', 'es', 'honorarios del año pasado', null, /acaba de empezar/],
  ['2027-01-20', 'management', 'es', 'honorarios este año', null, /acaba de empezar/],
];

/** Runs everything. tools: { server, client, day, test, data } from run.mjs. */
export async function round4({ server, client, day, test, data }) {
  const clean = s => s.replace(/\u00a0|\u202f/g, ' ');
  const open = (S, user, lang, when) => { const W = client(S, user + '@brisahomes.example', lang, when); Object.assign(W.document, miniDocument()); return W; };
  const caller = (S, user) => (fn, p) => { S.__SHIM.user = user + '@brisahomes.example'; return S[fn](p); };
  let asked = 0;
  const S = server(day(TODAY));
  for (const [user, lang, turns] of conversations(data)) {
    const W = open(S, user, lang, day(TODAY)); let ctx = null; const seen = [];
    for (const [q, must, not] of turns) {
      let text = ''; try { const r = await askText(W, caller(S, user), q, ctx); ctx = r.ctx; text = clean(r.text); } catch (e) { text = 'ERROR ' + e.message; }
      seen.push(q); asked++;
      test('round 4 [' + user + '/' + lang + '] ' + seen.join(' | '), () => {
        for (const m of must) if (!m.split('|').some(x => text.includes(x))) throw new Error('expected ' + m + '\n  got: ' + text);
        if (not && not.test(text)) throw new Error('should not say ' + not + '\n  got: ' + text);
        if (/\bSolo 0 |\bOnly 0 |NaN|undefined|null/.test(text)) throw new Error('empty note or value: ' + text);
      });
    }
  }
  const byDay = {};
  for (const [when, user, lang, q, must, not] of JANUARY) {
    const X = byDay[when] = byDay[when] || server(day(when));
    const r = await askText(open(X, user, lang, day(when)), caller(X, user), q, null), text = clean(r.text); asked++;
    test('January note on ' + when + ' [' + lang + '] ' + q, () => {
      if (must && !must.test(text)) throw new Error('expected ' + must + '\n  got: ' + text);
      if (not && not.test(text)) throw new Error('should not say ' + not + '\n  got: ' + text);
    });
  }
  return asked;
}
