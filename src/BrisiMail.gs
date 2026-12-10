/**
 * Brisi · «Enviar la pregunta al equipo de datos». Brisi.init({ ..., sendReport: 'sendBrisiReport' }).
 * - El usuario revisa el envío en el chat y puede añadir un comentario; el correo (HTML) sale desde el servidor.
 * - El destinatario es fijo (SUPPORT_EMAIL de la configuración): el navegador no puede elegirlo.
 * - El remitente sale de la sesión de Google, no del navegador; recibe copia (CC) y las respuestas van a él (Reply-To).
 * - Todo lo que llega del navegador se recorta y se escapa (nunca se pinta HTML ajeno).
 * - Límites por usuario (hora y día) y de toda la app (día), con bloqueo: protegen la cuota de correo de quien despliega
 *   incluso ante llamadas en paralelo desde la consola del navegador.
 * Necesita el permiso https://www.googleapis.com/auth/script.send_mail (appsscript.json): la primera vez se autoriza.
 */
function sendBrisiReport(rep) {
  var cfg = getConfig_(), user = requireUser_();
  if (!cfg.SUPPORT_EMAIL) throw new Error('El envío al equipo de datos no está configurado.');
  var R = sanitizeReport_(rep, user, Utilities.formatDate(new Date(), cfg.TIMEZONE, 'dd/MM/yyyy, HH:mm'));
  if (!R.q) throw new Error('Falta la consulta.');
  if (!takeQuota_('h', cfg.SUPPORT_MAX_PER_HOUR, 3600, user.email) || !takeQuota_('d', cfg.SUPPORT_MAX_PER_DAY, 86400, user.email) ||
      !takeQuota_('all', cfg.SUPPORT_MAX_GLOBAL_PER_DAY, 86400, 'all'))
    throw new Error('Has enviado muchas consultas en poco tiempo. Prueba dentro de un rato.');
  MailApp.sendEmail({
    to: cfg.SUPPORT_EMAIL, cc: user.email, replyTo: user.email, name: cfg.BOT_NAME + ' · ' + cfg.APP_NAME,
    subject: cfg.BOT_NAME + ' · ' + cfg.APP_NAME + ' · Consulta sin resolver: «' + (R.q.length > 70 ? R.q.slice(0, 70) + '…' : R.q) + '»',
    htmlBody: reportHtml_(R, cfg), body: reportText_(R, cfg),
  });
  return { ok: true, to: cfg.SUPPORT_EMAIL, cc: user.email };
}

/**
 * Cuenta un uso en una ventana fija de `seconds` si queda cupo. LockService evita que dos llamadas simultáneas
 * lean el mismo contador y se salten el límite. La clave lleva un hash, no el email en claro.
 */
function takeQuota_(bucket, max, seconds, who) {
  var slot = Math.floor(Date.now() / 1000 / seconds);
  var hash = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(who))).slice(0, 16);
  var key = 'brisi_rl:' + bucket + ':' + slot + ':' + hash, cache = CacheService.getScriptCache(), lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return false;
  try {
    var n = Number(cache.get(key) || 0);
    if (n >= max) return false;
    cache.put(key, String(n + 1), seconds + 60);
    return true;
  } finally { lock.releaseLock(); }
}

/** Recorta y normaliza lo que manda el navegador (función pura: se prueba en Node). */
function sanitizeReport_(rep, user, when) {
  rep = rep || {};
  var cut = function (s, m) { return String(s == null ? '' : s).slice(0, m); };
  return {
    q: cut(rep.q, 300).trim(), answer: cut(rep.answer, 1500), comment: cut(rep.comment, 1000).trim(), err: cut(rep.err, 600),
    ctx: (Array.isArray(rep.ctx) ? rep.ctx : []).slice(0, 15).map(function (r) { return [cut(r && r[0], 60), cut(r && r[1], 300)]; }),
    history: (Array.isArray(rep.history) ? rep.history : []).slice(-60).map(function (h) {
      return { t: cut(h && h.t, 5), who: h && h.who === 'user' ? 'user' : 'bot', text: cut(h && h.text, 700) };
    }),
    user: { email: user.email, name: user.name || user.email.split('@')[0], level: user.level || '' },
    when: when,
  };
}

/** Correo HTML compatible con clientes de correo: tablas, estilos en línea, colores del tema de la configuración. */
function reportHtml_(R, cfg) {
  var T = cfg.THEME;
  var e = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var nl = function (s) { return e(s).replace(/\n/g, '<br>'); };
  var F = 'font-family:Arial,Helvetica,sans-serif;';
  var zebra = function (i) { return i % 2 ? 'background:#f7f9fa;' : ''; };
  var th = function (t) { return '<th align="left" style="' + F + 'background:' + T.ink + ';color:#fff;font-size:10px;letter-spacing:1.5px;text-transform:uppercase;padding:10px 12px">' + t + '</th>'; };
  var td = function (t, x) { return '<td valign="top" style="' + F + 'font-size:12px;line-height:18px;color:' + T.ink + ';padding:10px 12px;border-bottom:1px solid ' + T.line + ';' + (x || '') + '">' + t + '</td>'; };
  var h3 = function (t) { return '<p style="' + F + 'margin:26px 0 8px;font-size:10px;letter-spacing:2px;text-transform:uppercase;color:' + T.muted + ';font-weight:700">' + t + '</p>'; };
  var first = String(R.user.name).split(/[\s,]+/)[0];
  var ctxRows = [['Usuario', R.user.name + ' · ' + R.user.email + (R.user.level ? ' (acceso ' + R.user.level + ')' : '')], ['Fecha y hora', R.when]]
    .concat(R.ctx, R.err ? [['Error técnico', R.err]] : [])
    .map(function (r, i) { return '<tr>' + td('<b>' + e(r[0]) + '</b>', 'width:150px;' + zebra(i)) + td(e(r[1]), zebra(i)) + '</tr>'; }).join('');
  var histRows = R.history.map(function (h, i) {
    return '<tr>' + td(e(h.t), 'width:44px;color:' + T.muted + ';' + zebra(i)) +
      td(h.who === 'user' ? '<b>' + e(first) + '</b>' : '<b style="color:' + T.brand + '">' + e(cfg.BOT_NAME) + '</b>', 'width:70px;' + zebra(i)) +
      td(nl(h.text), zebra(i)) + '</tr>';
  }).join('');
  var table = function (head, rows) { return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ' + T.line + ';border-collapse:collapse"><tr>' + head + '</tr>' + rows + '</table>'; };

  return '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#eef2f4">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f4"><tr><td align="center" style="padding:28px 12px">' +
    '<table role="presentation" width="620" cellpadding="0" cellspacing="0" style="max-width:620px;width:100%;background:#fff;border-top:4px solid ' + T.brand + '">' +
    '<tr><td style="padding:26px 30px 16px;border-bottom:1px solid ' + T.line + '">' +
    '<div style="' + F + 'font-size:18px;font-weight:700;color:' + T.ink + '">' + e(cfg.COMPANY_NAME || cfg.APP_NAME) + '</div>' +
    '<div style="' + F + 'margin-top:6px;font-size:10px;letter-spacing:2px;color:' + T.muted + ';text-transform:uppercase">' + e(cfg.APP_NAME) + ' · ' + e(cfg.BOT_NAME) + '</div></td></tr>' +
    '<tr><td style="padding:24px 30px 8px">' +
    '<p style="' + F + 'margin:0 0 8px;font-size:14px;color:' + T.ink + ';font-weight:700">Hola, ' + e(cfg.SUPPORT_NAME) + ':</p>' +
    '<p style="' + F + 'margin:0;font-size:12px;line-height:19px;color:#4a5960">' + e(R.user.name) + ' ha preguntado a ' + e(cfg.BOT_NAME) + ' en ' + e(cfg.APP_NAME) +
    ' y la respuesta no le ha servido. Abajo tenéis la consulta, la respuesta, el contexto y el historial para revisarlo y mejorar la base de ayuda.</p>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 4px;width:100%"><tr><td style="border-left:4px solid ' + T.accent + ';background:#fdf4ec;padding:14px 18px">' +
    '<div style="' + F + 'font-size:17px;line-height:24px;color:' + T.ink + ';font-weight:700">«' + e(R.q) + '»</div>' +
    '<div style="' + F + 'margin-top:4px;font-size:11px;color:#4a5960">Consulta de ' + e(R.user.name) + ' · ' + e(R.when) + '</div></td></tr></table>' +
    (R.comment ? h3('Comentario de ' + e(first)) + '<p style="' + F + 'margin:0;font-size:12px;line-height:19px;color:' + T.ink + '">' + nl(R.comment) + '</p>' : '') +
    h3('Respuesta de ' + e(cfg.BOT_NAME)) +
    '<div style="' + F + 'background:#f7f9fa;border:1px solid ' + T.line + ';padding:12px 14px;font-size:12px;line-height:19px;color:' + T.ink + '">' +
    (R.answer ? nl(R.answer) : '<i style="color:' + T.muted + '">No encontró una respuesta.</i>') + '</div>' +
    h3('Contexto') + table(th('Dato') + th('Valor'), ctxRows) +
    h3('Historial de la conversación') + (histRows ? table(th('Hora') + th('Quién') + th('Mensaje'), histRows) : '<p style="' + F + 'font-size:12px;color:' + T.muted + '">Sin mensajes.</p>') +
    '<p style="' + F + 'margin:24px 0 0;font-size:11px;line-height:17px;color:' + T.muted + '">Para contestar a ' + e(R.user.name) + ', responde a este correo (tiene una copia).</p>' +
    '</td></tr>' +
    '<tr><td style="padding:16px 30px 24px"><div style="' + F + 'border-top:1px solid ' + T.line + ';padding-top:12px;font-size:10px;color:' + T.muted + '">' +
    'Correo generado por ' + e(cfg.BOT_NAME) + ' a petición del usuario · ' + e(cfg.APP_NAME) + ' · ' + e(R.when) + '</div></td></tr>' +
    '</table></td></tr></table></body></html>';
}

/** Versión en texto plano (clientes de correo sin HTML). */
function reportText_(R, cfg) {
  var L = ['Hola, ' + cfg.SUPPORT_NAME + ':', '', R.user.name + ' ha preguntado a ' + cfg.BOT_NAME + ' (' + cfg.APP_NAME + ') y la respuesta no le ha servido.', '',
    'CONSULTA: «' + R.q + '»'];
  if (R.comment) L.push('', 'COMENTARIO: ' + R.comment);
  L.push('', 'RESPUESTA:', R.answer || '(sin respuesta)', '', 'CONTEXTO:',
    '- Usuario: ' + R.user.name + ' · ' + R.user.email + (R.user.level ? ' (acceso ' + R.user.level + ')' : ''), '- Fecha y hora: ' + R.when);
  R.ctx.forEach(function (r) { L.push('- ' + r[0] + ': ' + r[1]); });
  if (R.err) L.push('- Error técnico: ' + R.err);
  L.push('', 'HISTORIAL:');
  R.history.forEach(function (h) { L.push('[' + h.t + '] ' + (h.who === 'user' ? 'Usuario' : cfg.BOT_NAME) + ': ' + h.text); });
  L.push('', [cfg.COMPANY_NAME, cfg.APP_NAME].filter(Boolean).join(' · '));
  return L.join('\n');
}
