/**
 * Acceso a los datos: hoja de cálculo de Google o datos sintéticos (SampleData.gs).
 * Devuelve siempre la misma forma:
 *   { offices: [[id, nombre]], agents: [[id, nombre, oficina]], activity: [[fecha ISO, agente, leads, visitas, valoraciones, captaciones, ofertas, cierres, honorarios]] }
 *
 * Coste cero: una sola lectura de la hoja y caché en CacheService (troceada, porque cada clave admite 100 KB).
 * Todas las pantallas y Brisi leen de aquí: una pregunta al asistente no genera lecturas nuevas.
 */
var DATA_CACHE_KEY_ = 'brisi_data_v1';
var DATA_CHUNK_ = 90000;

function loadData_(user) {
  if (loadData_.memo) return loadData_.memo;                     // memoria dentro de la misma ejecución
  var cfg = getConfig_(), data;
  if (cfg.DATA_SOURCE === 'sheet') {
    data = cacheGetJson_(DATA_CACHE_KEY_);
    if (!data) {
      // Solo cuenta lo que cuesta (leer la hoja, no la caché): frena el abuso sin molestar al uso normal
      if (user && !takeQuota_('read', cfg.SHEET_READS_PER_USER_PER_HOUR, 3600, user.email)) throw new Error('RATE_LIMIT');
      data = readSpreadsheet_(cfg);
      cachePutJson_(DATA_CACHE_KEY_, data, cfg.CACHE_SECONDS);
    }
  } else {
    data = sampleData_(cfg);
  }
  loadData_.memo = data;
  return data;
}

function readSpreadsheet_(cfg) {
  if (!cfg.SPREADSHEET_ID || /REEMPLAZA/.test(cfg.SPREADSHEET_ID)) throw new Error('Falta SPREADSHEET_ID en la configuración.');
  var ss = SpreadsheetApp.openById(cfg.SPREADSHEET_ID);
  var rows = function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) throw new Error('No existe la pestaña «' + name + '» en la hoja.');
    return sh.getDataRange().getValues().slice(1).filter(function (r) { return r[0] !== ''; });   // sin cabecera ni filas vacías
  };
  var iso = function (v) { return v instanceof Date ? Utilities.formatDate(v, cfg.TIMEZONE, 'yyyy-MM-dd') : String(v).slice(0, 10); };
  return {
    offices: rows(cfg.SHEETS.offices).map(function (r) { return [String(r[0]), String(r[1])]; }),
    agents: rows(cfg.SHEETS.agents).map(function (r) { return [String(r[0]), String(r[1]), String(r[2])]; }),
    activity: rows(cfg.SHEETS.activity).map(function (r) { return [iso(r[0]), String(r[1])].concat(r.slice(2, 9).map(Number)); }),
  };
}

/** Datos sintéticos; con SHIFT_SAMPLE_TO_CURRENT_YEAR, el último año de los datos pasa a ser el año actual. */
function sampleData_(cfg) {
  var d = SAMPLE_DATA, shift = 0;
  if (cfg.SHIFT_SAMPLE_TO_CURRENT_YEAR) {
    var last = d.activity[d.activity.length - 1][0];
    shift = new Date().getFullYear() - Number(last.slice(0, 4));
  }
  if (!shift) return d;
  return { offices: d.offices, agents: d.agents, activity: d.activity.map(function (r) {
    var y = Number(r[0].slice(0, 4)) + shift, md = r[0].slice(4);
    if (md === '-02-29' && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) md = '-02-28';
    return [y + md].concat(r.slice(1));
  }) };
}

function cacheGetJson_(key) {
  try {
    var c = CacheService.getScriptCache(), n = Number(c.get(key + '_n') || 0);
    if (!n) return null;
    var keys = []; for (var i = 0; i < n; i++) keys.push(key + '_' + i);
    var parts = c.getAll(keys), s = '';
    for (var j = 0; j < n; j++) { if (parts[keys[j]] == null) return null; s += parts[keys[j]]; }
    return JSON.parse(s);
  } catch (e) { return null; }
}

function cachePutJson_(key, obj, seconds) {
  try {
    var s = JSON.stringify(obj), c = CacheService.getScriptCache(), put = {}, n = Math.ceil(s.length / DATA_CHUNK_);
    for (var i = 0; i < n; i++) put[key + '_' + i] = s.slice(i * DATA_CHUNK_, (i + 1) * DATA_CHUNK_);
    put[key + '_n'] = String(n);
    c.putAll(put, Math.min(21600, seconds || 21600));
  } catch (e) { /* si no cabe en caché, se lee la hoja la próxima vez */ }
}

/** Para un activador o un botón de administración: vacía la caché tras actualizar la hoja. Solo administradores. */
function clearDataCache() {
  assertAdmin_();
  var c = CacheService.getScriptCache(), n = Number(c.get(DATA_CACHE_KEY_ + '_n') || 0), keys = [DATA_CACHE_KEY_ + '_n'];
  for (var i = 0; i < n; i++) keys.push(DATA_CACHE_KEY_ + '_' + i);
  c.removeAll(keys);
  return { ok: true, removed: keys.length };
}
