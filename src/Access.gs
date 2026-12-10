/**
 * Control de acceso. El servidor es quien manda: cada función pública recorta la petición a lo que el usuario puede ver.
 * Brisi (en el navegador) replica estas reglas en su guard() solo para avisar antes, nunca como única barrera.
 *
 * Niveles: ALL (todo) · OFFICE (su oficina) · AGENT (sus cifras) · NONE (sin acceso)
 */
function currentUser_() {
  var cfg = getConfig_();
  var email = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  if (!email && cfg.DEMO_USER_EMAIL && cfg.DATA_SOURCE === 'sample') email = String(cfg.DEMO_USER_EMAIL).toLowerCase();   // solo demo con datos sintéticos
  if (!email) return { email: '', name: '', level: 'NONE' };
  var domain = email.split('@')[1] || '';
  if (cfg.ALLOWED_DOMAINS.length && cfg.ALLOWED_DOMAINS.indexOf(domain) < 0) return { email: email, name: '', level: 'NONE' };
  var a = cfg.ACCESS[email] || { level: cfg.DEFAULT_LEVEL };
  return { email: email, name: a.name || nameFromEmail_(email), level: a.level || 'NONE', office: a.office || null, agent: a.agent || null };
}

function requireUser_() {
  var u = currentUser_();
  if (!u.level || u.level === 'NONE') throw new Error('NO_ACCESS');
  return u;
}

/**
 * Funciones de mantenimiento: solo el propietario del script (o quien despliega) y los ADMINS de la configuración.
 * Necesario porque cualquier función global sin «_» final se puede llamar desde la consola del navegador
 * (google.script.run.x()) y, con «Ejecutar como: yo», corre con los permisos de quien despliega.
 */
function assertAdmin_() {
  var cfg = getConfig_();
  var active = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  var owner = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (active && (active === owner || cfg.ADMINS.map(function (e) { return String(e).toLowerCase(); }).indexOf(active) >= 0)) return active;
  throw new Error('NO_ADMIN');
}

/** «lucia.navarro@…» → «Lucia Navarro» (solo si no hay nombre en ACCESS). */
function nameFromEmail_(email) {
  return email.split('@')[0].split(/[._-]/).filter(Boolean).map(function (s) { return s.charAt(0).toUpperCase() + s.slice(1); }).join(' ');
}

/**
 * Ámbito efectivo de una petición: lo que pide (p.office, p.agent) recortado a lo que el usuario puede ver.
 * Si pide algo fuera de su alcance, error explícito (no se devuelve en silencio otra cosa).
 */
function effectiveScope_(user, p, data) {
  p = p || {};
  var agentOffice = {};
  data.agents.forEach(function (a) { agentOffice[a[0]] = a[2]; });
  var s = { office: p.office || null, agent: p.agent || null };
  if (s.agent && !agentOffice[s.agent]) throw new Error('UNKNOWN_AGENT');
  if (user.level === 'OFFICE') {
    if (s.office && s.office !== user.office) throw new Error('FORBIDDEN');
    if (s.agent && agentOffice[s.agent] !== user.office) throw new Error('FORBIDDEN');
    s.office = user.office;
  } else if (user.level === 'AGENT') {
    if (s.agent && s.agent !== user.agent) throw new Error('FORBIDDEN');
    if (s.office && s.office !== agentOffice[user.agent]) throw new Error('FORBIDDEN');
    s.agent = user.agent; s.office = null;
  }
  return s;
}

/** Oficinas y agentes que el usuario puede ver (para los filtros de la app y para que Brisi reconozca nombres). */
function visibleCatalog_(user, data) {
  var agents = data.agents.filter(function (a) {
    return user.level === 'ALL' || (user.level === 'OFFICE' && a[2] === user.office) || (user.level === 'AGENT' && a[0] === user.agent);
  });
  var offIds = {}; agents.forEach(function (a) { offIds[a[2]] = true; });
  return {
    offices: data.offices.filter(function (o) { return user.level === 'ALL' || offIds[o[0]]; }).map(function (o) { return { id: o[0], name: o[1] }; }),
    agents: agents.map(function (a) { return { id: a[0], name: a[1], office: a[2] }; }),
  };
}
