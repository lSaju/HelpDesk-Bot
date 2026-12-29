/**
 * Configuration loading. Priority (highest first):
 *   1. Script properties (PropertiesService): SPREADSHEET_ID, SUPPORT_EMAIL, DATA_SOURCE
 *   2. BRISI_CONFIG in src/config.js (a copy of config.example.js, kept out of git)
 *   3. CONFIG_DEFAULTS_ (safe: synthetic data, nobody has access, no email)
 */
var CONFIG_DEFAULTS_ = {
  COMPANY_NAME: '', APP_NAME: 'Dashboard', BOT_NAME: 'Brisi', TIMEZONE: 'Etc/UTC', DEFAULT_LANG: 'en',
  DATA_SOURCE: 'sample', SPREADSHEET_ID: '', SHEETS: { offices: 'Offices', agents: 'Agents', activity: 'Activity' },
  CACHE_SECONDS: 21600, SHIFT_SAMPLE_TO_CURRENT_YEAR: true, SHEET_READS_PER_USER_PER_HOUR: 30,
  ALLOWED_DOMAINS: [], DEFAULT_LEVEL: 'NONE', ACCESS: {}, DEMO_USER_EMAIL: '',
  SUPPORT_NAME: { en: 'Support', es: 'Soporte' }, SUPPORT_EMAIL: '', SUPPORT_MAX_PER_HOUR: 10, SUPPORT_MAX_PER_DAY: 20, SUPPORT_MAX_GLOBAL_PER_DAY: 200,
  ADMINS: [],
  // Nightly learning with Claude (src/BrisiLearn.gs, docs/LEARNING.md). Off by default; the API key is a Script property.
  LEARN_ENABLED: false, LEARN_SHEET_ID: '', LEARN_MODEL: 'claude-haiku-5-5', LEARN_HOUR: 3, LEARN_MAX_QUESTIONS: 40, LEARN_MAX_RULES: 300,
  LEARN_MIN_CONFIDENCE: 0.8, LEARN_AUTO_MIN_SIGHTINGS: 3, LEARN_MISS_PER_USER_PER_HOUR: 20, LEARN_MISS_PER_USER_PER_DAY: 60, LEARN_KEEP_DAYS: 30, LEARN_DIGEST: true,
  THEME: { brand: '#0e7c86', brandDark: '#0a5f67', accent: '#f2994a', ink: '#24323a', muted: '#56656d', line: '#e3e8eb' },
};
var CONFIG_OVERRIDABLE_ = ['SPREADSHEET_ID', 'SUPPORT_EMAIL', 'DATA_SOURCE'];
var LANGS_ = ['en', 'es'];

function getConfig_() {
  if (getConfig_.memo) return getConfig_.memo;
  var user = typeof BRISI_CONFIG !== 'undefined' ? BRISI_CONFIG : {};
  var cfg = Object.assign({}, CONFIG_DEFAULTS_, user);
  cfg.THEME = Object.assign({}, CONFIG_DEFAULTS_.THEME, user.THEME || {});
  if (LANGS_.indexOf(cfg.DEFAULT_LANG) < 0) cfg.DEFAULT_LANG = 'en';
  // E-mails and domains compared as the server sees them (lowercase, no spaces): "Lucia@Brisa.example " in ACCESS is that user.
  // Two entries for the same address after that are a configuration error: that address gets no access (never the wider one).
  var low = function (v) { return String(v == null ? '' : v).trim().toLowerCase(); };
  cfg.ALLOWED_DOMAINS = (Array.isArray(cfg.ALLOWED_DOMAINS) ? cfg.ALLOWED_DOMAINS : []).map(function (d) { return low(d).replace(/^@/, ''); }).filter(Boolean);
  cfg.ADMINS = (Array.isArray(cfg.ADMINS) ? cfg.ADMINS : []).map(low).filter(Boolean);
  var access = {}, seen = {};
  Object.keys(cfg.ACCESS && typeof cfg.ACCESS === 'object' ? cfg.ACCESS : {}).forEach(function (k) {
    var e = low(k); if (!e || e === '__proto__' || e === 'constructor' || e === 'prototype') return;
    access[e] = seen[e] ? { level: 'NONE' } : cfg.ACCESS[k]; seen[e] = true;
  });
  cfg.ACCESS = access;
  if (cfg.DEMO_USER_EMAIL) cfg.DEMO_USER_EMAIL = low(cfg.DEMO_USER_EMAIL);
  try {
    var props = PropertiesService.getScriptProperties().getProperties();
    CONFIG_OVERRIDABLE_.forEach(function (k) { if (props[k]) cfg[k] = props[k]; });
  } catch (e) { /* outside Apps Script (demo/tests) there is no PropertiesService */ }
  getConfig_.memo = cfg;
  return cfg;
}

/** A text from the configuration in one language: accepts 'text' or { en: 'text', es: 'texto' }. */
function tr_(value, lang) {
  if (value == null || typeof value !== 'object') return value == null ? '' : String(value);
  return value[lang] || value[getConfig_().DEFAULT_LANG] || value.en || value.es || '';
}

/** What the browser may know about the configuration (never sheet IDs or the access list). */
function publicConfig_() {
  var c = getConfig_();
  return { companyName: c.COMPANY_NAME, appName: c.APP_NAME, botName: c.BOT_NAME, supportName: c.SUPPORT_NAME,
    supportEmail: c.SUPPORT_EMAIL, theme: c.THEME, defaultLang: c.DEFAULT_LANG, langs: LANGS_,
    learning: c.LEARN_ENABLED === true && !!c.LEARN_SHEET_ID };   // only so Brisi can say truthfully what is stored
}
