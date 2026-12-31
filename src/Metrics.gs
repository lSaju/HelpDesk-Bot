/**
 * Figure calculations. PURE functions (no Google services): used by the Apps Script server,
 * the browser demo and the Node tests. One definition of each figure, in one place only.
 *
 * Base figures (Activity columns): leads, visits, valuations, listings, offers, closings, fees
 * Derived figures:
 *   conversion   = closings / visits
 *   listing_rate = listings / valuations
 *   avg_fee      = fees / closings (average fee)
 */
var BASE_METRICS = ['leads', 'visits', 'valuations', 'listings', 'offers', 'closings', 'fees'];
var DERIVED_METRICS = {
  conversion: function (t) { return t.visits ? t.closings / t.visits : null; },
  listing_rate: function (t) { return t.valuations ? t.listings / t.valuations : null; },
  avg_fee: function (t) { return t.closings ? t.fees / t.closings : null; },
};

function isMetric_(k) { return typeof k === 'string' && (BASE_METRICS.indexOf(k) >= 0 || Object.prototype.hasOwnProperty.call(DERIVED_METRICS, k)); }

/**
 * What the browser sends, validated (anything else is ignored): year 2000-2100, months 1-12 (unique, at most 12),
 * from/to as ISO dates, metric from the closed list, by = agent | office, office/agent as short strings.
 */
function cleanParams_(p) {
  p = p && typeof p === 'object' && !Array.isArray(p) ? p : {};
  var iso = function (v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null; };
  var y = Math.floor(Number(p.year));
  var ms = Array.isArray(p.months) ? p.months.slice(0, 24).map(Number).filter(function (m, i, a) { return m >= 1 && m <= 12 && Math.floor(m) === m && a.indexOf(m) === i; }) : null;
  var id = function (v) { return typeof v === 'string' && v.length <= 40 ? v : null; };
  var out = { year: y >= 2000 && y <= 2100 ? y : null, months: ms && ms.length ? ms : null, from: iso(p.from), to: iso(p.to), lyFrom: iso(p.lyFrom), lyTo: iso(p.lyTo),
    office: id(p.office), agent: id(p.agent), by: p.by === 'office' ? 'office' : 'agent' };
  if (p.metric != null) out.metric = String(p.metric);
  if (p.cal === true) out.cal = true;                              // a holiday or a date: compare with the same calendar date last year
  if (!out.from || !out.to || out.from > out.to) { out.from = null; out.to = null; }
  return out;
}

function pad2_(n) { return (n < 10 ? '0' : '') + n; }
function isoDate_(d) { return d.getFullYear() + '-' + pad2_(d.getMonth() + 1) + '-' + pad2_(d.getDate()); }
function lastDay_(y, m) { return new Date(y, m, 0).getDate(); }
function shiftYear_(iso, n) {
  var y = Number(iso.slice(0, 4)) + n, md = iso.slice(4);
  if (md === '-02-29') md = '-02-28';
  return y + md;
}

/**
 * Requested period → date range. p = { year, months: [1..12] | null, from, to } (what the browser sends).
 * Never goes past today. With separate months ("marzo y octubre") only those months count, also inside from–to
 * ("the last 12 months excluding August").
 */
function periodRange_(p, today) {
  p = p || {};
  var t = isoDate_(today), r;
  var ms = p.months && p.months.length ? p.months.map(Number).filter(function (m) { return m >= 1 && m <= 12; }) : null;
  if (p.from && p.to) r = { from: String(p.from).slice(0, 10), to: String(p.to).slice(0, 10), months: ms };
  else {
    var y = Number(p.year) || today.getFullYear();
    var m0 = ms ? Math.min.apply(null, ms) : 1, m1 = ms ? Math.max.apply(null, ms) : 12;
    r = { from: y + '-' + pad2_(m0) + '-01', to: y + '-' + pad2_(m1) + '-' + pad2_(lastDay_(y, m1)), months: ms };
  }
  r.future = r.from > t;                                          // the period has not started yet
  if (r.to > t) r.to = t;
  return r;
}

/** The same period of the previous year (for "vs previous year"): same dates, one year earlier. */
/**
 * The same period one year earlier.
 *  - Up to 7 days (a day, a week, a weekend): 364 days earlier, so it falls on the same weekdays (a Monday against a Monday:
 *    there is no activity on Sundays and little on Saturdays, so the calendar date would compare unlike days).
 *  - Longer: the same calendar dates. A period that ends on the last day of a month ends on the last day of that month
 *    (28 Feb 2025 → 29 Feb 2024, 29 Feb 2024 → 28 Feb 2023).
 *  - cal (a holiday or a date the user named: "Reyes", "5 November"): always the same calendar dates.
 */
function previousYearRange_(r, cal) {
  var d = function (iso) { return new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))); };
  var a = d(r.from), b = d(r.to), days = Math.round((b - a) / 864e5) + 1;
  if (days <= 7 && !cal) {
    a.setDate(a.getDate() - 364); b.setDate(b.getDate() - 364);
    return { from: isoDate_(a), to: isoDate_(b), months: r.months, aligned: true };
  }
  var to = shiftYear_(r.to, -1), y = Number(r.to.slice(0, 4)), m = Number(r.to.slice(5, 7));
  if (Number(r.to.slice(8, 10)) === lastDay_(y, m)) to = (y - 1) + '-' + pad2_(m) + '-' + pad2_(lastDay_(y - 1, m));
  return { from: shiftYear_(r.from, -1), to: to, months: r.months };
}
/** First date with data (the comparison with a year before it would read "up from 0"). */
function firstDataDate_(data) {
  if (data.firstDate_ !== undefined) return data.firstDate_;
  var min = null;
  data.activity.forEach(function (r) { if (!min || r[0] < min) min = r[0]; });
  try { Object.defineProperty(data, 'firstDate_', { value: min, enumerable: false }); } catch (e) { /* frozen: recomputed next time */ }
  return min;
}
/** Totals with every figure null: "there is nothing to compare with", never zeros. */
function noTotals_() { var t = emptyTotals_(); BASE_METRICS.forEach(function (k) { t[k] = null; }); Object.keys(DERIVED_METRICS).forEach(function (k) { t[k] = null; }); return t; }
/** Last year's totals, or nulls when that period starts before the first year with data. */
function lastYearTotals_(data, ly, scope) {
  var first = firstDataDate_(data);
  return first && ly.from < first.slice(0, 4) + '-01-01' ? noTotals_() : aggregate_(data, ly, scope);
}

function emptyTotals_() { var t = {}; BASE_METRICS.forEach(function (k) { t[k] = 0; }); return t; }

/** Row filter by range and scope ({ office, agent }). */
function rowFilter_(data, range, scope) {
  var agentOffice = {};
  data.agents.forEach(function (a) { agentOffice[a[0]] = a[2]; });
  var months = range.months ? range.months.reduce(function (o, m) { o[m] = true; return o; }, {}) : null;
  return function (r) {
    if (r[0] < range.from || r[0] > range.to) return false;
    if (months && !months[Number(r[0].slice(5, 7))]) return false;
    if (scope && scope.agent && r[1] !== scope.agent) return false;
    if (scope && scope.office && agentOffice[r[1]] !== scope.office) return false;
    return true;
  };
}

function addRow_(t, r) { for (var i = 0; i < BASE_METRICS.length; i++) t[BASE_METRICS[i]] += Number(r[i + 2]) || 0; }

function withDerived_(t) {
  Object.keys(DERIVED_METRICS).forEach(function (k) { t[k] = DERIVED_METRICS[k](t); });
  return t;
}

function aggregate_(data, range, scope) {
  var t = emptyTotals_(), f = rowFilter_(data, range, scope);
  data.activity.forEach(function (r) { if (f(r)) addRow_(t, r); });
  return withDerived_(t);
}

/** Summary: every figure for the period and for the same period of the previous year. */
function summary_(data, p, scope, today) {
  var r = periodRange_(p, today), ly = previousYearRange_(r, p.cal);
  // A movable feast (Easter, Black Friday) is compared with the same feast last year, wherever it fell: the browser names those dates
  if (p.lyFrom && p.lyTo && p.lyFrom <= p.lyTo && p.lyTo < r.from) ly = { from: p.lyFrom, to: p.lyTo, months: null };
  return { from: r.from, to: r.to, future: r.future, totals: aggregate_(data, r, scope), totals_ly: lastYearTotals_(data, ly, scope) };
}

/** Ranking of one figure (base or derived) by agent or office. p.by = 'agent' | 'office'. */
function ranking_(data, p, scope, today) {
  var r = periodRange_(p, today), f = rowFilter_(data, r, scope), by = p.by === 'office' ? 'office' : 'agent';
  var metric = String(p.metric || 'fees');
  if (!isMetric_(metric)) throw new Error('UNKNOWN_METRIC');
  var agentOffice = {}, names = {};
  data.agents.forEach(function (a) { agentOffice[a[0]] = a[2]; names[a[0]] = a[1]; });
  data.offices.forEach(function (o) { names['office:' + o[0]] = o[1]; });
  var groups = {};
  data.activity.forEach(function (row) {
    if (!f(row)) return;
    var id = by === 'agent' ? row[1] : agentOffice[row[1]];
    addRow_(groups[id] || (groups[id] = emptyTotals_()), row);
  });
  // Visible agents with no activity are listed too (with 0): a ranking must not hide anyone.
  if (by === 'agent') data.agents.forEach(function (a) {
    if ((!scope.office || a[2] === scope.office) && (!scope.agent || a[0] === scope.agent) && !groups[a[0]]) groups[a[0]] = emptyTotals_();
  });
  var rows = Object.keys(groups).map(function (id) {
    var t = withDerived_(groups[id]);
    var base = { conversion: 'visits', listing_rate: 'valuations', avg_fee: 'closings' }[metric], num = { conversion: 'closings', listing_rate: 'listings' }[metric];
    return { id: id, name: by === 'agent' ? names[id] : names['office:' + id], office: by === 'agent' ? agentOffice[id] : id, value: t[metric], base: base ? t[base] : null, num: num ? t[num] : null };
  }).filter(function (x) { return x.value != null; });
  rows.sort(function (a, b) { return b.value - a.value || String(a.name).localeCompare(String(b.name), 'es'); });
  // Competition ranking (1, 1, 1, 4): ties share a position. The Ranking screen and Brisi both show this number.
  rows.forEach(function (x, i) { x.pos = i && rows[i - 1].value === x.value ? rows[i - 1].pos : i + 1; });
  return { from: r.from, to: r.to, metric: metric, by: by, rows: rows };
}

/** Month-by-month trend of one figure in a year (and the previous year's), up to the current month. */
function trend_(data, p, scope, today) {
  var y = Number(p.year) || today.getFullYear(), metric = String(p.metric || 'fees');
  if (!isMetric_(metric)) throw new Error('UNKNOWN_METRIC');
  var lastM = y === today.getFullYear() ? today.getMonth() + 1 : 12, months = [];
  for (var m = 1; m <= lastM; m++) {
    var r = periodRange_({ year: y, months: [m] }, today);
    months.push({ month: m, value: aggregate_(data, r, scope)[metric], value_ly: lastYearTotals_(data, previousYearRange_(r), scope)[metric], partial: r.to < y + '-' + pad2_(m) + '-' + pad2_(lastDay_(y, m)) });
  }
  return { year: y, metric: metric, months: months };
}

// For Node (tests and demo). In Apps Script `module` does not exist and this line does nothing.
if (typeof module !== 'undefined') module.exports = { BASE_METRICS: BASE_METRICS, DERIVED_METRICS: DERIVED_METRICS, periodRange_: periodRange_, previousYearRange_: previousYearRange_, aggregate_: aggregate_, summary_: summary_, ranking_: ranking_, trend_: trend_ };
