/**
 * SYNTHETIC DATA of Brisa Homes (a fictitious company): 6 offices, 30 agents and daily activity.
 * Used when CONFIG.DATA_SOURCE = 'sample' (demo without a spreadsheet).
 *
 * The data is not stored: it is GENERATED, deterministically and in whole years. Each (day, agent) cell has its own seed, so a
 * given date always has the same numbers whatever years are generated, and the calendar is always the real one (no activity on
 * Sundays or on national public holidays, Good Friday included; 29 February only in leap years). With SHIFT_SAMPLE_TO_CURRENT_YEAR the demo always has
 * SAMPLE_PAST_YEARS full years behind the current one, so it never "runs out" of data on 1 January.
 * tools/generate-sample-data.mjs writes the same tables to data/sample/*.csv (a template to import into a Google Sheet).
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

/**
 * Each agent's own course over the years: a seeded trend (some improve, some slow down, between −6 % and +8 % a year; the
 * best agents of each office are on the way up) plus a seeded swing of ±6 % each year. People keep their level, but no two
 * agents have the same year twice.
 */
var SAMPLE_RISING_ = { A01: 0.07, A06: 0.04, A11: 0.03, A19: 0.04, A21: 0.02, A27: 0.03 };
function agentTrend_(id) { return Object.prototype.hasOwnProperty.call(SAMPLE_RISING_, id) ? SAMPLE_RISING_[id] : -0.06 + 0.14 * sampleRng_(sampleHash_('trend:' + id))(); }
function agentYear_(id, y) { return (1 + agentTrend_(id) * (y - 2024.5)) * (1 + 0.12 * (sampleRng_(sampleHash_(y + ':' + id))() - 0.5)); }
/** Each office's own year (±5 %, seeded): offices do not all rise or fall together. */
function officeYear_(id, y) { return 1 + 0.1 * (sampleRng_(sampleHash_('office' + y + id))() - 0.5); }
/** A run of luck with deals for an agent in a year (±25 %, seeded): closings are few, so they swing more than visits. */
function dealYear_(id, y) { return 1 + 0.5 * (sampleRng_(sampleHash_('swing' + y + id))() - 0.5); }

// National public holidays in Spain with a fixed date (regional and local ones are left out)
var SAMPLE_HOLIDAYS_ = ['01-01', '01-06', '05-01', '08-15', '10-12', '11-01', '12-06', '12-08', '12-25'];
/** Good Friday of a year as "MM-DD" (Easter Sunday by the anonymous Gregorian algorithm, minus two days). */
function sampleGoodFriday_(y) {
  var a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30,
    l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  var d = new Date(y, Math.floor(n / 31) - 1, n % 31 + 1 - 2), p = function (x) { return (x < 10 ? '0' : '') + x; };
  return p(d.getMonth() + 1) + '-' + p(d.getDate());
}

/** Activity from 1 January of fromYear to 31 December of toYear (real calendar). */
function sampleActivity_(fromYear, toYear) {
  var rows = [], pad = function (n) { return (n < 10 ? '0' : '') + n; };
  for (var y = fromYear; y <= toYear; y++) {
    var growth = 1 + 0.025 * (y - 2024);                               // the company grows gently (2,5 % a year); each office and agent adds its own swing
    var goodFriday = sampleGoodFriday_(y), due = SAMPLE_AGENTS_.map(function () { return 0; });   // due: closings each agent should have had so far this year
    for (var m = 1; m <= 12; m++) {
      var days = new Date(y, m, 0).getDate();
      for (var d = 1; d <= days; d++) {
        var dow = new Date(y, m - 1, d).getDay(), md = pad(m) + '-' + pad(d);
        if (dow === 0 || md === goodFriday || SAMPLE_HOLIDAYS_.indexOf(md) >= 0) continue;    // closed
        var date = y + '-' + md, s = SAMPLE_SEASON_[m - 1] * (dow === 6 ? 0.35 : 1) * growth;
        for (var a = 0; a < SAMPLE_AGENTS_.length; a++) {
          var ag = SAMPLE_AGENTS_[a], rnd = sampleRng_(sampleHash_(date + ag[0])), k = ag[3] * s * agentYear_(ag[0], y) * officeYear_(ag[2], y);
          var poisson = function (l) { var L = Math.exp(-l), n = 0, p = 1; do { n++; p *= rnd(); } while (p > L); return n - 1; };
          var leads = poisson(2.2 * k), visits = poisson(1.1 * k), valuations = poisson(0.3 * k);
          // A listing comes from a valuation: each one is won with a probability around 40 % (better agents win more)
          var win = Math.max(0.25, Math.min(0.55, 0.4 + 0.12 * (ag[3] - 1))), listings = 0;
          for (var v = 0; v < valuations; v++) if (rnd() < win) listings++;
          var offers = poisson(0.12 * k);
          // Closings: any working day can have one (some months two, some none), but over the year they add up to the agent's
          // level: number n falls at a random moment around the day when n closings are due. Without this, chance alone took the same
          // person from 15 in one year to 3 in the next.
          var before = due[a], closings = 0; due[a] += 0.045 * k * dealYear_(ag[0], y);
          for (var n = Math.max(1, Math.floor(before) - 1); n <= Math.floor(due[a]) + 2; n++) { var at = n - 1.4 + 1.8 * sampleRng_(sampleHash_('closing' + y + ag[0] + n))(); if (at >= before && at < due[a]) closings++; }
          if (offers < closings) offers = closings;                       // a closing always comes with its accepted offer
          var fees = 0; for (var f = 0; f < closings; f++) fees += Math.round((5200 + rnd() * 9800 * ag[3]) / 50) * 50;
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
