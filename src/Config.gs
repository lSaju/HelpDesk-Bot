/**
 * Lectura de la configuración. Orden de prioridad (de más a menos):
 *   1. Propiedades del script (PropertiesService): SPREADSHEET_ID, SUPPORT_EMAIL, DATA_SOURCE
 *   2. BRISI_CONFIG de src/config.js (copia de config.example.js, fuera de git)
 *   3. CONFIG_DEFAULTS_ (seguro: datos sintéticos, sin accesos, sin correo)
 */
var CONFIG_DEFAULTS_ = {
  COMPANY_NAME: '', APP_NAME: 'Panel', BOT_NAME: 'Brisi', TIMEZONE: 'Etc/UTC',
  DATA_SOURCE: 'sample', SPREADSHEET_ID: '', SHEETS: { offices: 'Oficinas', agents: 'Agentes', activity: 'Actividad' },
  CACHE_SECONDS: 21600, SHIFT_SAMPLE_TO_CURRENT_YEAR: true, SHEET_READS_PER_USER_PER_HOUR: 30,
  ALLOWED_DOMAINS: [], DEFAULT_LEVEL: 'NONE', ACCESS: {}, DEMO_USER_EMAIL: '',
  SUPPORT_NAME: 'Soporte', SUPPORT_EMAIL: '', SUPPORT_MAX_PER_HOUR: 10, SUPPORT_MAX_PER_DAY: 20, SUPPORT_MAX_GLOBAL_PER_DAY: 200,
  ADMINS: [],
  THEME: { brand: '#0e7c86', brandDark: '#0a5f67', accent: '#f2994a', ink: '#24323a', muted: '#6b7a83', line: '#e3e8eb' },
};
var CONFIG_OVERRIDABLE_ = ['SPREADSHEET_ID', 'SUPPORT_EMAIL', 'DATA_SOURCE'];

function getConfig_() {
  if (getConfig_.memo) return getConfig_.memo;
  var user = typeof BRISI_CONFIG !== 'undefined' ? BRISI_CONFIG : {};
  var cfg = Object.assign({}, CONFIG_DEFAULTS_, user);
  cfg.THEME = Object.assign({}, CONFIG_DEFAULTS_.THEME, user.THEME || {});
  try {
    var props = PropertiesService.getScriptProperties().getProperties();
    CONFIG_OVERRIDABLE_.forEach(function (k) { if (props[k]) cfg[k] = props[k]; });
  } catch (e) { /* fuera de Apps Script (demo/pruebas) no hay PropertiesService */ }
  getConfig_.memo = cfg;
  return cfg;
}

/** Lo que el navegador puede saber de la configuración (nunca IDs de hojas ni la lista de accesos). */
function publicConfig_() {
  var c = getConfig_();
  return { companyName: c.COMPANY_NAME, appName: c.APP_NAME, botName: c.BOT_NAME, supportName: c.SUPPORT_NAME,
    supportEmail: c.SUPPORT_EMAIL, theme: c.THEME };
}
