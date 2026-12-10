/**
 * CONFIGURACIÓN DE BRISI · EJEMPLO
 * ------------------------------------------------------------------------------------------------
 * Copia este archivo como  src/config.js  y cambia los valores. src/config.js está en .gitignore:
 * la configuración real (IDs de hojas, correos, accesos) NUNCA se sube al repositorio.
 *
 * Todos los valores de aquí son de ejemplo, de la empresa ficticia «Brisa Homes». Los dominios usan
 * .example (reservado por la IANA para documentación): no existen y no reciben correo.
 *
 * Valores sensibles: además de aquí, puedes ponerlos en «Propiedades del script» de Apps Script
 * (Configuración del proyecto › Propiedades del script). Si existen, mandan sobre este archivo:
 *   SPREADSHEET_ID, SUPPORT_EMAIL, DATA_SOURCE
 * ------------------------------------------------------------------------------------------------
 */
var BRISI_CONFIG = {
  // ---- Identidad (sale en la interfaz, en el saludo y en el correo de soporte)
  COMPANY_NAME: 'Brisa Homes',
  APP_NAME: 'Panel Comercial',
  BOT_NAME: 'Brisi',
  TIMEZONE: 'Etc/UTC',              // zona horaria para las fechas del correo, p. ej. 'Europe/Paris'

  // ---- Origen de los datos
  //   'sample' → datos sintéticos incluidos (src/SampleData.gs). Ideal para probar o hacer una demo.
  //   'sheet'  → una hoja de cálculo de Google con las pestañas de SHEETS (importa data/sample/*.csv como plantilla).
  DATA_SOURCE: 'sample',
  SPREADSHEET_ID: 'REEMPLAZA_CON_EL_ID_DE_TU_HOJA',   // solo con DATA_SOURCE 'sheet' (la parte de la URL entre /d/ y /edit)
  SHEETS: { offices: 'Oficinas', agents: 'Agentes', activity: 'Actividad' },
  CACHE_SECONDS: 21600,             // caché del servidor (CacheService, máx. 6 h). Las pantallas y Brisi comparten la lectura.
  SHIFT_SAMPLE_TO_CURRENT_YEAR: true, // la demo siempre «vive» en el año actual: los datos sintéticos se desplazan de año
  SHEET_READS_PER_USER_PER_HOUR: 30,   // lecturas de la hoja (fallos de caché) por usuario y hora: tope ante abuso

  // ---- Acceso: quién puede entrar y qué ve. El servidor filtra SIEMPRE (Brisi solo replica las reglas para avisar antes).
  //   ALL    → todo (dirección)
  //   OFFICE → solo su oficina (office: id de la oficina)
  //   AGENT  → solo sus propias cifras (agent: id del agente)
  ALLOWED_DOMAINS: ['brisahomes.example'],
  DEFAULT_LEVEL: 'NONE',            // usuarios del dominio que no estén en ACCESS: 'NONE' (sin acceso) o 'ALL', 'OFFICE'...
  ACCESS: {
    'direccion@brisahomes.example':   { level: 'ALL', name: 'Marina Solís' },
    'resp.ribera@brisahomes.example': { level: 'OFFICE', office: 'RIB', name: 'Raúl Ortega' },
    'noa.ferrer@brisahomes.example':  { level: 'AGENT', agent: 'A05', name: 'Noa Ferrer' },
  },
  // Demo pública: si Google no da el email del visitante (cuenta personal, despliegue para «Cualquiera»),
  // se usa este usuario de ACCESS. SOLO funciona con DATA_SOURCE 'sample'; con datos reales se ignora.
  DEMO_USER_EMAIL: '',              // p. ej. 'direccion@brisahomes.example'

  // ---- Soporte: «Enviar la pregunta al equipo de datos» (BrisiMail.gs)
  SUPPORT_NAME: 'Equipo de Datos',
  SUPPORT_EMAIL: 'datos@brisahomes.example',
  SUPPORT_MAX_PER_HOUR: 10,         // envíos por usuario y hora
  SUPPORT_MAX_PER_DAY: 20,          // envíos por usuario y día
  SUPPORT_MAX_GLOBAL_PER_DAY: 200,  // envíos de toda la app por día (protege la cuota de correo de quien despliega)

  // ---- Administración: quién puede ejecutar funciones de mantenimiento (p. ej. clearDataCache) desde la app.
  //      El propietario del script siempre puede. Cualquier función sin «_» final se puede llamar desde el navegador,
  //      así que las de mantenimiento comprueban esta lista.
  ADMINS: [],                       // p. ej. ['datos@brisahomes.example']

  // ---- Colores (interfaz y correo). Cambia la marca sin tocar el código.
  THEME: { brand: '#0e7c86', brandDark: '#0a5f67', accent: '#f2994a', ink: '#24323a', muted: '#6b7a83', line: '#e3e8eb' },
};
