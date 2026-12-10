/**
 * Panel Comercial (app anfitriona de ejemplo) + API del servidor.
 * Las pantallas y Brisi llaman a las MISMAS funciones: mismos permisos, misma caché, ninguna consulta extra.
 *
 * Funciones públicas (google.script.run):
 *   getBootstrap()   usuario, oficinas y agentes visibles, configuración pública
 *   getSummary(p)    todas las cifras del periodo + año anterior          p = { year, months, from, to, office, agent }
 *   getRanking(p)    ranking por agente u oficina de una cifra            p = { ..., metric, by: 'agent' | 'office' }
 *   getTrend(p)      evolución mensual de una cifra en un año             p = { year, metric, office, agent }
 *   sendBrisiReport  ver BrisiMail.gs
 * Errores: devuelven { error: 'texto' } (la interfaz y Brisi lo enseñan) en vez de lanzar una excepción opaca.
 */
function doGet() {
  var cfg = getConfig_();
  var t = HtmlService.createTemplateFromFile('Index');
  t.publicConfig = JSON.stringify(publicConfig_()).replace(/</g, '\\u003c');   // seguro dentro de <script>
  return t.evaluate()
    .setTitle(cfg.APP_NAME + (cfg.COMPANY_NAME ? ' · ' + cfg.COMPANY_NAME : ''))
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * Incluye otro archivo HTML del proyecto dentro de una plantilla (scriptlet include_('BrisiCore') en Index.html).
 * Termina en «_»: los scriptlets la usan en el servidor, pero el navegador no puede llamarla. Además, solo sirve esta lista.
 */
var INCLUDABLE_ = ['App', 'BrisiNlu', 'BrisiKb', 'BrisiCore', 'BrisiAdapter'];
function include_(file) {
  if (INCLUDABLE_.indexOf(file) < 0) throw new Error('NOT_FOUND');
  return HtmlService.createHtmlOutputFromFile(file).getContent();
}

function getBootstrap() {
  return api_(function (user, data) {
    var cat = visibleCatalog_(user, data);
    return { user: { email: user.email, name: user.name, level: user.level, office: user.office, agent: user.agent },
      offices: cat.offices, agents: cat.agents, config: publicConfig_(), today: isoDate_(new Date()),
      // Solo nombres (sin cifras): Brisi los reconoce en las preguntas para avisar «no puedes ver los datos de X» en vez de equivocarse.
      directory: { agents: data.agents.map(function (a) { return a[1]; }), offices: data.offices.map(function (o) { return o[1]; }) } };
  });
}

function getSummary(p) {
  return api_(function (user, data) { return summary_(data, p, effectiveScope_(user, p, data), new Date()); });
}

function getRanking(p) {
  return api_(function (user, data) { return ranking_(data, p || {}, effectiveScope_(user, p, data), new Date()); });
}

function getTrend(p) {
  return api_(function (user, data) { return trend_(data, p || {}, effectiveScope_(user, p, data), new Date()); });
}

/**
 * Envoltorio común: usuario, datos y errores legibles. Los errores previstos llevan un texto claro;
 * los imprevistos van al registro de ejecuciones y el navegador recibe un mensaje genérico (nunca nombres de hojas, IDs ni trazas).
 */
function api_(fn) {
  try {
    var user = requireUser_();
    return fn(user, loadData_(user));
  } catch (e) {
    var code = String((e && e.message) || e);
    var msg = { NO_ACCESS: 'No tienes acceso a esta aplicación.', FORBIDDEN: 'No tienes permiso para ver esos datos.',
      UNKNOWN_AGENT: 'No conozco a ese agente.', UNKNOWN_METRIC: 'No conozco esa cifra.',
      RATE_LIMIT: 'Demasiadas consultas seguidas. Espera unos minutos y vuelve a probar.' }[code];
    if (!msg) console.error(e);
    return { error: msg || 'No he podido calcular la cifra. Si se repite, avisa al equipo de datos.' };
  }
}
