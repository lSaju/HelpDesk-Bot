/**
 * Data access: a Google spreadsheet or synthetic data (SampleData.gs).
 * Always returns the same shape:
 *   { offices: [[id, name]], agents: [[id, name, office]], activity: [[ISO date, agent, leads, visits, valuations, listings, offers, closings, fees]] }
 *
 * Zero cost: a single read of the sheet, cached in CacheService (in chunks, since each key holds up to 100 KB).
 * Every screen and Brisi read from here: a question to the assistant triggers no new reads.
 */
var DATA_CACHE_KEY_ = 'brisi_data_v1';
var DATA_CHUNK_ = 90000;

function loadData_(user) {
  if (loadData_.memo) return loadData_.memo;                     // memo within the same execution
  var cfg = getConfig_(), data;
  if (cfg.DATA_SOURCE === 'sheet') {
    data = cacheGetJson_(DATA_CACHE_KEY_);
    if (!data) {
      // Only what costs is counted (reading the sheet, not the cache): curbs abuse without bothering normal use
      if (user && !takeQuota_('read', cfg.SHEET_READS_PER_USER_PER_HOUR, 3600, user.email)) throw new Error('RATE_LIMIT');
      // Single flight: when the cache expires, one execution reads the sheet and the others wait for its copy
      var lock = LockService.getScriptLock(), locked = lock.tryLock(20000);
      try {
        data = locked ? cacheGetJson_(DATA_CACHE_KEY_) : null;
        if (!data) {
          data = readSpreadsheet_(cfg);
          if (!cachePutJson_(DATA_CACHE_KEY_, data, cfg.CACHE_SECONDS)) console.warn('Brisi: the data does not fit in CacheService; every call will read the sheet.');
        }
      } finally { if (locked) lock.releaseLock(); }
    }
  } else {
    data = sampleData_(cfg);
  }
  loadData_.memo = data;
  return data;
}

function readSpreadsheet_(cfg) {
  if (!cfg.SPREADSHEET_ID || /REPLACE_WITH/.test(cfg.SPREADSHEET_ID)) throw new Error('SPREADSHEET_ID is missing from the configuration.');
  var ss = SpreadsheetApp.openById(cfg.SPREADSHEET_ID);
  var rows = function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) throw new Error('The sheet has no tab called "' + name + '".');
    return sh.getDataRange().getValues().slice(1).filter(function (r) { return r[0] !== ''; });   // no header, no empty rows
  };
  var iso = function (v) { return v instanceof Date ? Utilities.formatDate(v, cfg.TIMEZONE, 'yyyy-MM-dd') : String(v).slice(0, 10); };
  return {
    offices: rows(cfg.SHEETS.offices).map(function (r) { return [String(r[0]), String(r[1])]; }),
    agents: rows(cfg.SHEETS.agents).map(function (r) { return [String(r[0]), String(r[1]), String(r[2])]; }),
    activity: rows(cfg.SHEETS.activity).map(function (r) { return [iso(r[0]), String(r[1])].concat(r.slice(2, 9).map(Number)); }),
  };
}

/**
 * Synthetic data (SampleData.gs), generated for SAMPLE_PAST_YEARS_ full years plus the current one, so "this year",
 * "last year" and "two years ago" always have data, also on 1 January. Without SHIFT_SAMPLE_TO_CURRENT_YEAR the years are fixed.
 */
var SAMPLE_FIXED_YEAR_ = 2026;
function sampleData_(cfg) {
  var y = cfg.SHIFT_SAMPLE_TO_CURRENT_YEAR ? new Date().getFullYear() : SAMPLE_FIXED_YEAR_, key = 'brisi_sample_v3_' + y;
  var data = cacheGetJson_(key);                                  // generating takes a moment: keep a copy for 6 hours
  if (!data) { data = sampleSet_(y - SAMPLE_PAST_YEARS_, y); cachePutJson_(key, data, 21600); }
  return data;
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

/** Stores the object in chunks. Returns false if it did not fit (the sheet is then read on the next call). */
function cachePutJson_(key, obj, seconds) {
  try {
    var s = JSON.stringify(obj), c = CacheService.getScriptCache(), put = {}, n = Math.ceil(s.length / DATA_CHUNK_);
    for (var i = 0; i < n; i++) put[key + '_' + i] = s.slice(i * DATA_CHUNK_, (i + 1) * DATA_CHUNK_);
    put[key + '_n'] = String(n);
    c.putAll(put, Math.min(21600, seconds || 21600));
    return true;
  } catch (e) { return false; }
}

/** For a trigger or an admin button: clears the cache after the sheet is updated. Admins only. */
function clearDataCache() {
  assertAdmin_();
  var c = CacheService.getScriptCache(), n = Number(c.get(DATA_CACHE_KEY_ + '_n') || 0), keys = [DATA_CACHE_KEY_ + '_n'];
  for (var i = 0; i < n; i++) keys.push(DATA_CACHE_KEY_ + '_' + i);
  c.removeAll(keys);
  return { ok: true, removed: keys.length };
}
