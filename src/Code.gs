/**
 * Sales Dashboard (sample host app) + server API.
 * The screens and Brisi call the SAME functions: same permissions, same cache, no extra queries.
 *
 * Public functions (google.script.run):
 *   getBootstrap()   user, visible offices and agents, public configuration
 *   getSummary(p)    every figure for the period + last year           p = { year, months, from, to, office, agent }
 *   getRanking(p)    ranking of one figure by agent or office          p = { ..., metric, by: 'agent' | 'office' }
 *   getTrend(p)      month-by-month evolution of one figure in a year  p = { year, metric, office, agent }
 *   sendBrisiReport  see BrisiMail.gs
 *   logBrisiMiss     see BrisiLearn.gs (only stores anything when LEARN_ENABLED)
 * Errors: they return { error: CODE } instead of throwing an opaque exception. The browser shows the text for
 * the code in the user's language (App.errorText). Codes: NO_ACCESS, FORBIDDEN, UNKNOWN_AGENT, UNKNOWN_METRIC,
 * RATE_LIMIT and INTERNAL (anything unexpected: the details only go to the execution log).
 */
function doGet() {
  var cfg = getConfig_();
  var t = HtmlService.createTemplateFromFile('Index');
  t.publicConfig = JSON.stringify(publicConfig_()).replace(/</g, '\\u003c');   // safe inside <script>
  var app = tr_(cfg.APP_NAME, cfg.DEFAULT_LANG);
  return t.evaluate()
    .setTitle(app + (cfg.COMPANY_NAME ? ' · ' + cfg.COMPANY_NAME : ''))
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * Includes another HTML file of the project inside a template (scriptlet include_('BrisiCore') in Index.html).
 * It ends in "_": scriptlets use it on the server, but the browser cannot call it. It also only serves this list.
 */
var INCLUDABLE_ = ['App', 'BrisiNlu', 'BrisiKb', 'BrisiCore', 'BrisiAdapter'];
function include_(file) {
  if (INCLUDABLE_.indexOf(file) < 0) throw new Error('NOT_FOUND');
  return HtmlService.createHtmlOutputFromFile(file).getContent();
}

function getBootstrap() {
  return api_(function (user, data) {
    var cat = visibleCatalog_(user, data), today = isoDate_(new Date()), years = {};
    var thisYear = today.slice(0, 4);
    data.activity.forEach(function (r) { var y = r[0].slice(0, 4); if (y <= thisYear) years[y] = true; });   // the current year even on 1 January
    return { user: { email: user.email, name: user.name, level: user.level, office: user.office, agent: user.agent },
      offices: cat.offices, agents: cat.agents, config: publicConfig_(), today: today,
      years: Object.keys(years).map(Number).sort(function (a, b) { return b - a; }),   // years with data (for the Year filter)
      // Names only (no figures): Brisi recognises them in questions to say "you cannot see X's data" instead of getting it wrong.
      directory: { agents: data.agents.map(function (a) { return a[1]; }), offices: data.offices.map(function (o) { return o[1]; }) },
      learned: learnedRules_() };   // what Brisi learned at night (BrisiLearn.gs): vocabulary only, never figures
  });
}

function getSummary(p) {
  return api_(function (user, data) { p = cleanParams_(p); return summary_(data, p, effectiveScope_(user, p, data), new Date()); });
}

function getRanking(p) {
  return api_(function (user, data) {
    p = cleanParams_(p);
    if (user.level === 'AGENT' && p.by === 'office') throw new Error('FORBIDDEN');   // an agent's "office" row would only hold their own figures
    return ranking_(data, p, effectiveScope_(user, p, data), new Date());
  });
}

function getTrend(p) {
  return api_(function (user, data) { p = cleanParams_(p); return trend_(data, p, effectiveScope_(user, p, data), new Date()); });
}

var API_ERRORS_ = ['NO_ACCESS', 'FORBIDDEN', 'UNKNOWN_AGENT', 'AGENT_NOT_IN_OFFICE', 'UNKNOWN_METRIC', 'RATE_LIMIT'];
/**
 * Common wrapper: user, data and readable errors. Expected errors return their code; unexpected ones go to the
 * execution log and the browser only gets INTERNAL (never sheet names, IDs or stack traces).
 */
function api_(fn) {
  try {
    var user = requireUser_(), data = loadData_(user);
    return fn(checkUserScope_(user, data), data);
  } catch (e) {
    var code = String((e && e.message) || e);
    if (API_ERRORS_.indexOf(code) >= 0) return { error: code };
    console.error(e);
    return { error: 'INTERNAL' };
  }
}
