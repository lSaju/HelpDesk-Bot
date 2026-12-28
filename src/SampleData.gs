/**
 * SYNTHETIC DATA of Brisa Homes (a fictitious company): 6 offices, 30 agents and daily activity.
 * Used when CONFIG.DATA_SOURCE = 'sample' (demo without a spreadsheet).
 *
 * The data is not stored: it is GENERATED, deterministically. Each (day, agent) cell has its own seed, so a given date
 * always has the same numbers whatever range is generated, and the calendar is always the real one (no activity on Sundays,
 * on 1 January or 25 December, 29 February only in leap years). With SHIFT_SAMPLE_TO_CURRENT_YEAR the demo always has
 * SAMPLE_PAST_YEARS full years behind the current one, so it never "runs out" of data on 1 January.
 * tools/generate-sample-data.mjs writes the same tables to data/sample/*.csv (a template to import into a Google Sheet).
 * Every year is generated whole, from 1 January, so the closings pipeline (see below) gives the same days whatever range is asked for.
 * Activity rows: [ISO date, agent, leads, visits, valuations, listings, offers, closings, fees €]
 */
var SAMPLE_OFFICES_ = [['CEN', 'Centro'], ['RIB', 'Ribera'], ['ALA', 'Alameda'], ['PUE', 'Puerto'], ['ENS', 'Ensanche'], ['CAS', 'Castillo']];
// [id, name, office, skill]: skill scales every figure (made-up)
var SAMPLE_AGENTS_ = [
  ['A01', 'Lucía Navarro', 'CEN', 1.25], ['A02', 'Hugo Serrano', 'CEN', 1.0], ['A03', 'Irene Castro', 'CEN', 0.9], ['A04', 'Diego Molina', 'CEN', 0.7], ['A05', 'Marta Ibáñez', 'CEN', 0.85],
  ['A06', 'Noa Ferrer', 'RIB', 1.15], ['A07', 'Bruno Lozano', 'RIB', 0.95], ['A08', 'Elsa Medina', 'RIB', 0.85], ['A09', 'Iker Urrutia', 'RIB', 0.75], ['A10', 'Julia Ortega', 'RIB', 1.05],
  ['A11', 'Sofía Herrera', 'ALA', 1.1], ['A12', 'Mateo Salinas', 'ALA', 0.9], ['A13', 'Nerea Aguirre', 'ALA', 0.8], ['A14', 'Álvaro Quintana', 'ALA', 0.65], ['A15', 'Carla Montero', 'ALA', 1.0],
  ['A16', 'Pablo Esteban', 'PUE', 1.05], ['A17', 'Laura Carmona', 'PUE', 0.95], ['A18', 'Rubén Toledo', 'PUE', 0.8], ['A19', 'Alba Zamora', 'PUE', 1.2], ['A20', 'Óscar Benítez', 'PUE', 0.7],
  ['A21', 'Celia Vidal', 'ENS', 1.1], ['A22', 'Daniel Soler', 'ENS', 0.9], ['A23', 'Inés Cabrera', 'ENS', 1.0], ['A24', 'Marcos Hidalgo', 'ENS', 0.75], ['A25', 'Paula Arias', 'ENS', 0.95],
  ['A26', 'Adrián Valero', 'CAS', 0.85], ['A27', 'Lola Garrido', 'CAS', 1.15], ['A28', 'Sergio Pascual', 'CAS', 0.8], ['A29', 'Eva Tello', 'CAS', 1.0], ['A30', 'Jorge Marín', 'CAS', 0.7],
];
var SAMPLE_PAST_YEARS_ = 3;
// Made-up seasonality (January..December): weak August, strong spring and autumn
var SAMPLE_SEASON_ = [0.85, 0.95, 1.1, 1.1, 1.15, 1.05, 0.9, 0.55, 1.05, 1.15, 1.05, 0.8];

/** Seeded PRNG (mulberry32) and a string hash (FNV-1a) for the per-cell seeds. */
function sampleRng_(seed) {
  return function () { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; var t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function sampleHash_(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h | 0; }

/** Each agent's own small swing for a year (±4 %, seeded): people keep their level from one year to the next. */
function agentYear_(id, y) { return 1 + 0.08 * (sampleRng_(sampleHash_(y + ':' + id))() - 0.5); }

/** Activity from 1 January of fromYear to 31 December of toYear (real calendar). */
function sampleActivity_(fromYear, toYear) {
  var rows = [], pad = function (n) { return (n < 10 ? '0' : '') + n; };
  for (var y = fromYear; y <= toYear; y++) {
    var growth = 1 + 0.03 * (((y % 5) + 5) % 5) - 0.04;               // a made-up, bounded year-to-year swing (the company moves less than 15 % a year)
    // Closings come out of a pipeline that fills up a little every day (seeded per agent and year): steady counts, as in a real office
    var pipe = SAMPLE_AGENTS_.map(function (ag) { return sampleRng_(sampleHash_('pipe' + y + ag[0]))(); });
    for (var m = 1; m <= 12; m++) {
      var days = new Date(y, m, 0).getDate();
      for (var d = 1; d <= days; d++) {
        var dow = new Date(y, m - 1, d).getDay(), md = pad(m) + '-' + pad(d);
        if (dow === 0 || md === '01-01' || md === '12-25') continue;    // Sundays and bank holidays: no activity
        var date = y + '-' + md, s = SAMPLE_SEASON_[m - 1] * (dow === 6 ? 0.35 : 1) * growth;
        for (var a = 0; a < SAMPLE_AGENTS_.length; a++) {
          var ag = SAMPLE_AGENTS_[a], rnd = sampleRng_(sampleHash_(date + ag[0])), k = ag[3] * s * agentYear_(ag[0], y);
          var poisson = function (l) { var L = Math.exp(-l), n = 0, p = 1; do { n++; p *= rnd(); } while (p > L); return n - 1; };
          var leads = poisson(2.2 * k), visits = poisson(1.1 * k), valuations = poisson(0.3 * k);
          // A listing comes from a valuation: each one is won with a probability around 40 % (better agents win more)
          var win = Math.max(0.25, Math.min(0.55, 0.4 + 0.12 * (ag[3] - 1))), listings = 0;
          for (var v = 0; v < valuations; v++) if (rnd() < win) listings++;
          var offers = poisson(0.12 * k);
          pipe[a] += 0.045 * k * (0.5 + rnd());
          var closings = pipe[a] >= 1 ? 1 : 0; if (closings) pipe[a] -= 1;
          var fees = closings ? Math.round((5200 + rnd() * 9800 * ag[3]) / 50) * 50 : 0;
          if (leads + visits + valuations + listings + offers + closings === 0) continue;
          rows.push([date, ag[0], leads, visits, valuations, listings, offers, closings, fees]);
        }
      }
    }
  }
  return rows;
}

/** The whole data set for a range of years, in the same shape as a spreadsheet read (Data.gs). */
function sampleSet_(fromYear, toYear) {
  return { offices: SAMPLE_OFFICES_.map(function (o) { return o.slice(); }), agents: SAMPLE_AGENTS_.map(function (a) { return a.slice(0, 3); }),
    activity: sampleActivity_(fromYear, toYear) };
}
