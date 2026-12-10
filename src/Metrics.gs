/**
 * Cálculo de las cifras. Funciones PURAS (sin servicios de Google): las usa el servidor de Apps Script,
 * la demo del navegador y las pruebas de Node. Una sola definición de cada cifra, en un solo sitio.
 *
 * Cifras base (columnas de Actividad): leads, visits, valuations, listings, offers, closings, fees
 * Cifras derivadas:
 *   conversion   = cierres / visitas
 *   listing_rate = captaciones / valoraciones
 *   avg_fee      = honorarios / cierres (ticket medio)
 */
var BASE_METRICS = ['leads', 'visits', 'valuations', 'listings', 'offers', 'closings', 'fees'];
var DERIVED_METRICS = {
  conversion: function (t) { return t.visits ? t.closings / t.visits : null; },
  listing_rate: function (t) { return t.valuations ? t.listings / t.valuations : null; },
  avg_fee: function (t) { return t.closings ? t.fees / t.closings : null; },
};

function pad2_(n) { return (n < 10 ? '0' : '') + n; }
function isoDate_(d) { return d.getFullYear() + '-' + pad2_(d.getMonth() + 1) + '-' + pad2_(d.getDate()); }
function lastDay_(y, m) { return new Date(y, m, 0).getDate(); }
function shiftYear_(iso, n) {
  var y = Number(iso.slice(0, 4)) + n, md = iso.slice(4);
  if (md === '-02-29') md = '-02-28';
  return y + md;
}

/**
 * Periodo pedido → rango de fechas. p = { year, months: [1..12] | null, from, to } (lo que manda el navegador).
 * Nunca pasa de hoy. Con meses sueltos («marzo y octubre») solo cuentan esos meses.
 */
function periodRange_(p, today) {
  p = p || {};
  var t = isoDate_(today), r;
  if (p.from && p.to) r = { from: String(p.from).slice(0, 10), to: String(p.to).slice(0, 10), months: null };
  else {
    var y = Number(p.year) || today.getFullYear();
    var ms = p.months && p.months.length ? p.months.map(Number).filter(function (m) { return m >= 1 && m <= 12; }) : null;
    var m0 = ms ? Math.min.apply(null, ms) : 1, m1 = ms ? Math.max.apply(null, ms) : 12;
    r = { from: y + '-' + pad2_(m0) + '-01', to: y + '-' + pad2_(m1) + '-' + pad2_(lastDay_(y, m1)), months: ms };
  }
  if (r.to > t) r.to = t;
  return r;
}

/** El mismo periodo del año anterior (para «vs año anterior»): mismas fechas, un año antes. */
function previousYearRange_(r) {
  return { from: shiftYear_(r.from, -1), to: shiftYear_(r.to, -1), months: r.months };
}

function emptyTotals_() { var t = {}; BASE_METRICS.forEach(function (k) { t[k] = 0; }); return t; }

/** Filtro de filas por rango y ámbito ({ office, agent }). */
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

/** Resumen: todas las cifras del periodo y del mismo periodo del año anterior. */
function summary_(data, p, scope, today) {
  var r = periodRange_(p, today), ly = previousYearRange_(r);
  return { from: r.from, to: r.to, totals: aggregate_(data, r, scope), totals_ly: aggregate_(data, ly, scope) };
}

/** Ranking por agente u oficina de una cifra (base o derivada). p.by = 'agent' | 'office'. */
function ranking_(data, p, scope, today) {
  var r = periodRange_(p, today), f = rowFilter_(data, r, scope), by = p.by === 'office' ? 'office' : 'agent';
  var metric = String(p.metric || 'fees');
  if (BASE_METRICS.indexOf(metric) < 0 && !DERIVED_METRICS[metric]) throw new Error('UNKNOWN_METRIC');
  var agentOffice = {}, names = {};
  data.agents.forEach(function (a) { agentOffice[a[0]] = a[2]; names[a[0]] = a[1]; });
  data.offices.forEach(function (o) { names['office:' + o[0]] = o[1]; });
  var groups = {};
  data.activity.forEach(function (row) {
    if (!f(row)) return;
    var id = by === 'agent' ? row[1] : agentOffice[row[1]];
    addRow_(groups[id] || (groups[id] = emptyTotals_()), row);
  });
  // Los agentes visibles sin actividad también salen (con 0): un ranking no debe esconder a nadie.
  if (by === 'agent') data.agents.forEach(function (a) {
    if ((!scope.office || a[2] === scope.office) && (!scope.agent || a[0] === scope.agent) && !groups[a[0]]) groups[a[0]] = emptyTotals_();
  });
  var rows = Object.keys(groups).map(function (id) {
    var t = withDerived_(groups[id]);
    return { id: id, name: by === 'agent' ? names[id] : names['office:' + id], office: by === 'agent' ? agentOffice[id] : id, value: t[metric] };
  }).filter(function (x) { return x.value != null; });
  rows.sort(function (a, b) { return b.value - a.value || (a.name < b.name ? -1 : 1); });
  return { from: r.from, to: r.to, metric: metric, by: by, rows: rows };
}

/** Evolución mes a mes de una cifra en un año (y la del año anterior), hasta el mes actual. */
function trend_(data, p, scope, today) {
  var y = Number(p.year) || today.getFullYear(), metric = String(p.metric || 'fees');
  if (BASE_METRICS.indexOf(metric) < 0 && !DERIVED_METRICS[metric]) throw new Error('UNKNOWN_METRIC');
  var lastM = y === today.getFullYear() ? today.getMonth() + 1 : 12, months = [];
  for (var m = 1; m <= lastM; m++) {
    var r = periodRange_({ year: y, months: [m] }, today);
    months.push({ month: m, value: aggregate_(data, r, scope)[metric], value_ly: aggregate_(data, previousYearRange_(r), scope)[metric] });
  }
  return { year: y, metric: metric, months: months };
}

// Para Node (pruebas y demo). En Apps Script `module` no existe y esta línea no hace nada.
if (typeof module !== 'undefined') module.exports = { BASE_METRICS: BASE_METRICS, DERIVED_METRICS: DERIVED_METRICS, periodRange_: periodRange_, previousYearRange_: previousYearRange_, aggregate_: aggregate_, summary_: summary_, ranking_: ranking_, trend_: trend_ };
