/**
 * Access control. The server is in charge: every public function trims the request to what the user may see.
 * Brisi (in the browser) mirrors these rules in its guard() only to warn early, never as the only barrier.
 *
 * Levels: ALL (everything) · OFFICE (their office) · AGENT (their own figures) · NONE (no access)
 * Fail-closed: an unknown level, an OFFICE user without a valid office or an AGENT without a valid agent id get NO access
 * (a typo in the configuration must never widen what someone sees).
 */
var LEVELS_ = ['ALL', 'OFFICE', 'AGENT'];

function currentUser_() {
  var cfg = getConfig_();
  var email = String(Session.getActiveUser().getEmail() || '').toLowerCase().trim();
  if (!email && cfg.DEMO_USER_EMAIL && cfg.DATA_SOURCE === 'sample') email = String(cfg.DEMO_USER_EMAIL).toLowerCase();   // demo with synthetic data only
  if (!email) return { email: '', name: '', level: 'NONE' };
  var domain = email.split('@')[1] || '';
  if (cfg.ALLOWED_DOMAINS.length && cfg.ALLOWED_DOMAINS.indexOf(domain) < 0) return { email: email, name: '', level: 'NONE' };
  var a = Object.prototype.hasOwnProperty.call(cfg.ACCESS, email) ? cfg.ACCESS[email] : { level: cfg.DEFAULT_LEVEL };
  var level = String((a && a.level) || 'NONE').toUpperCase();
  if (LEVELS_.indexOf(level) < 0) level = 'NONE';
  var u = { email: email, name: (a && a.name) || nameFromEmail_(email), level: level, office: (a && a.office) || null, agent: (a && a.agent) || null };
  if ((level === 'OFFICE' && !u.office) || (level === 'AGENT' && !u.agent)) u.level = 'NONE';
  return u;
}

function requireUser_() {
  var u = currentUser_();
  if (!u.level || u.level === 'NONE') throw new Error('NO_ACCESS');
  return u;
}

/** With the data loaded: the user's office or agent must exist (otherwise NO_ACCESS, never "everything"). */
function checkUserScope_(user, data) {
  if (user.level === 'OFFICE' && !data.offices.some(function (o) { return o[0] === user.office; })) throw new Error('NO_ACCESS');
  if (user.level === 'AGENT' && !data.agents.some(function (a) { return a[0] === user.agent; })) throw new Error('NO_ACCESS');
  return user;
}

/**
 * Maintenance functions: only the script owner (or deployer) and the ADMINS in the configuration.
 * Needed because any global function without a trailing "_" can be called from the browser console
 * (google.script.run.x()) and, with "Execute as: me", runs with the deployer's permissions.
 */
function assertAdmin_() {
  var cfg = getConfig_();
  var active = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  var owner = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (active && (active === owner || cfg.ADMINS.map(function (e) { return String(e).toLowerCase(); }).indexOf(active) >= 0)) return active;
  throw new Error('NO_ADMIN');
}

/** "lucia.navarro@…" → "Lucia Navarro" (only if ACCESS has no name). */
function nameFromEmail_(email) {
  return email.split('@')[0].split(/[._-]/).filter(Boolean).map(function (s) { return s.charAt(0).toUpperCase() + s.slice(1); }).join(' ');
}

/**
 * Effective scope of a request: what it asks for (p.office, p.agent) trimmed to what the user may see.
 * Asking for something out of reach is an explicit error (nothing else is silently returned).
 * Agents never ask for an office: their figures are their own, so an office request is FORBIDDEN (it would be mislabelled).
 */
function effectiveScope_(user, p, data) {
  p = p && typeof p === 'object' ? p : {};
  checkUserScope_(user, data);
  var agentOffice = {}, offices = {};
  data.agents.forEach(function (a) { agentOffice[a[0]] = a[2]; });
  data.offices.forEach(function (o) { offices[o[0]] = true; });
  var s = { office: typeof p.office === 'string' && p.office ? p.office : null, agent: typeof p.agent === 'string' && p.agent ? p.agent : null };
  if (user.level === 'AGENT') {
    if (s.office || (s.agent && s.agent !== user.agent)) throw new Error('FORBIDDEN');
    return { office: null, agent: user.agent };
  }
  if (s.agent && !Object.prototype.hasOwnProperty.call(agentOffice, s.agent)) throw new Error('UNKNOWN_AGENT');
  if (s.office && !Object.prototype.hasOwnProperty.call(offices, s.office)) throw new Error('FORBIDDEN');
  if (user.level === 'OFFICE') {
    if (s.office && s.office !== user.office) throw new Error('FORBIDDEN');
    if (s.agent && agentOffice[s.agent] !== user.office) throw new Error('FORBIDDEN');
    s.office = user.office;
  }
  if (s.agent && s.office && agentOffice[s.agent] !== s.office) throw new Error('AGENT_NOT_IN_OFFICE');   // an agent and an office that do not match: an error, never a row of zeros
  return s;
}

/** Offices and agents the user may see (for the app filters and so Brisi recognises names). */
function visibleCatalog_(user, data) {
  var agents = data.agents.filter(function (a) {
    return user.level === 'ALL' || (user.level === 'OFFICE' && a[2] === user.office) || (user.level === 'AGENT' && a[0] === user.agent);
  });
  return {
    offices: data.offices.filter(function (o) { return user.level === 'ALL' || (user.level === 'OFFICE' && o[0] === user.office); })
      .map(function (o) { return { id: o[0], name: o[1] }; }),
    agents: agents.map(function (a) { return { id: a[0], name: a[1], office: a[2] }; }),
  };
}
