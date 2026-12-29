[English](../INTEGRATION.md) · **Español**

# Integrar Brisi en otra app de Apps Script

> Esta guía documenta el diseño. Usar Brisi en otra herramienta requiere permiso por escrito del autor: ver [LICENSE](../../LICENSE).

Resultado: tu app tiene a Brisi abajo a la derecha y responde **solo** sobre lo que tu app enseña, con sus mismos datos y permisos.

## 0. Reglas

1. **Solo información que la app ya enseña.** Cada cifra sale de la **misma función del servidor** que usa su pantalla, con el mismo payload.
2. **El servidor manda en los permisos.** El `guard()` de Brisi solo avisa antes; tus funciones del servidor deben filtrar siempre.
3. **Nada de datos personales** de clientes en las fichas, las respuestas ni las pruebas.
4. **No inventes definiciones.** El «cómo se calcula» de cada ficha describe tu código. Si no está claro, déjalo fuera.
5. **Nunca subas** configuración real, IDs, exportaciones de datos ni credenciales.

## 1. Conocer la app

Antes de escribir nada, haz esta tabla:

| Pantalla | Cifra / columna | Función del servidor + payload | Dónde está el valor en la respuesta | Definición (código) |
|---|---|---|---|---|
| Ventas | Pedidos | `getVentas({ year, months })` | `R.pedidos` (y `R.pedidos_ly`) | `Ventas.gs`, `sumarPedidos_()` |

Mira también cómo se cambia de pantalla, si hay un wrapper de `google.script.run` (como `App.run`) y qué niveles de acceso existen.

## 2. Copiar el núcleo

| Archivo | En Apps Script | Se toca |
|---|---|---|
| `src/BrisiNlu.html` | `BrisiNlu` | No |
| `src/BrisiCore.html` | `BrisiCore` | No |
| `src/BrisiMail.gs` | `BrisiMail.gs` | No (usa `getConfig_()`, `requireUser_()`, `loadData_()` y `checkUserScope_()`: adáptalos a tu control de acceso) |
| `src/BrisiLearn.gs` | `BrisiLearn.gs` | No. Opcional y apagado por defecto: no lo copies si no quieres aprendizaje nocturno ([APRENDIZAJE.md](APRENDIZAJE.md)) |
| `src/BrisiAdapter.html` | `BrisiAdapter` | Sí: es tu adaptador |
| `src/BrisiKb.html` | `BrisiKb` | Sí: son tus fichas |

En el HTML principal, después del script de tu app:

```html
<?!= include_('BrisiNlu'); ?>
<?!= include_('BrisiKb'); ?>
<?!= include_('BrisiCore'); ?>
<?!= include_('BrisiAdapter'); ?>
```

Si tu proyecto no tiene `include_`: `function include_(f) { return HtmlService.createHtmlOutputFromFile(f).getContent(); }` (con `_` final: los scriptlets la usan en el servidor y el navegador no puede llamarla), y sirve la página con `createTemplateFromFile(...).evaluate()`.

## 3. El adaptador

```js
Brisi.init({
  appName: 'Mi herramienta', companyName: 'Mi empresa', name: 'Brisi',
  mail: 'soporte@miempresa.example', supportName: 'Equipo de Datos', sendReport: 'sendBrisiReport',
  lang: () => MiApp.idioma,                    // idioma de la interfaz: 'en' o 'es'
  run: null,                                   // tu wrapper (App.run) si existe; si no, google.script.run con memoria de 10 min
  kb: () => window.BRISI_KB,
  tabs: [{ id: 'ventas', title: { es: 'Ventas', en: 'Sales' } }],
  currentTab: () => MiApp.pantallaActual,
  go: (tab, preset) => MiApp.mostrar(tab),     // preset = { k: métrica, scope: periodo entendido }
  metrics: [ /* una por cifra visible */ ],
  figure: (q, it, api) => false,               // opcional: respuestas avanzadas propias. true = respondida
  guard: (scope, metric, n, q) => null,        // texto si este usuario no puede ver eso
  isProper: w => false,                        // nombres propios que no se deben «corregir»
  vocab: { words: [], phrases: [] },           // vocabulario y sinónimos propios
  user: () => ({ email, name, level }),        // saludo por el nombre y contexto del correo
  context: () => ({ 'Filtros': '2026 · Norte' }),
  examples: { es: ['¿Cuántos pedidos llevamos este mes?'], en: ['How many orders do we have this month?'] },
  capabilities: { es: ['Cifras de ventas por periodo.', 'Qué es cada cifra y dónde está.'],
                  en: ['Sales figures by period.', 'What each figure is and where it is.'] },
});
```

Todos los textos que ve el usuario (`title`, `label`, `examples`, `capabilities`, fichas) llevan una entrada por idioma (`en`, `es`); Brisi usa la del idioma de la interfaz.

### Métricas

```js
{
  k: 'pedidos', tab: 'ventas', unit: 'int',                 // unit: int | eur | pct | dec | days
  label: { es: 'Pedidos', en: 'Orders' },
  rx: /\b(pedidos?|encargos?|ordenes|orders?)\b/,           // la pregunta llega en minúsculas, sin acentos y corregida; cubre los dos idiomas
  fetch: (s, api) => api.run('getVentas', { year: s.year, months: s.months, from: s.from, to: s.to })
    .then(R => { if (R.error) throw new Error(R.error); return { value: R.pedidos, compare: R.pedidos_ly }; }),
  lower: false,                                             // true si menos es mejor (colorea la variación al revés)
}
```

- Pon primero las métricas más específicas: el núcleo usa la primera cuyo `rx` encaja.
- `fetch` puede devolver un número, `{ value, compare, note }` o `{ rows: [[nombre, valor], …] }` para listas.
- `s` es el periodo entendido: `{ year, months | null, from, to, label }`.

### Respuestas avanzadas

Si tu app tiene rankings, comparativas o evolución, sigue el patrón de `src/BrisiAdapter.html`:

- `plan(it, ctx, api)`, pura: devuelve `null` (pregunta de ayuda: el núcleo busca en la base de ayuda), `{ type: 'deny', text }`, `{ type: 'future', text }` o `{ type: 'figure', mode, m, ent, scope, … , ctx }` con el modo (`one`, `overview`, `rank`, `vs`, `pvs`, `trend`, `best`), la métrica, las personas u oficinas, el periodo y el contexto para la siguiente pregunta (encadenadas).
- `execute(decisión, q, api)` la ejecuta: llama a la función del servidor de esa pantalla y pinta con `api.figureAnswer(m, scope, { value, compare | table | rows, note }, { title, scope, preset })`.
- `hasEntity(n)` (para que «¿Lucía?» no se tome por charla) y `kbContext(ficha)` (para que «¿y en marzo?» tras una ficha de ayuda pida esa cifra) son opcionales.
- Exporta `plan` y tus ejemplos para probarlos: `Brisi.decide(q, ctx)` da la decisión completa (ver `tests/run.mjs` y `tests/cases.mjs`).

### Permisos

`guard()` replica en el navegador lo que la app no deja ver a cada nivel, solo para dar un mensaje claro. Quita también de `examples` y `capabilities` lo que ese usuario no puede pedir.

## 4. La base de ayuda

Una ficha por pantalla, cifra, gráfico, filtro y regla, más las generales: qué es la app, quién ve qué, cuándo se actualizan los datos, qué periodo cuenta y cifras que se llaman igual pero miden distinto.

```js
{ id: 'm_pedidos', tab: 'ventas', title: { es: 'Pedidos', en: 'Orders' },
  terms: { es: ['pedidos', 'encargos', 'ordenes de compra'], en: ['orders', 'purchase orders'] },   // cómo lo dice la gente, con sus errores típicos
  what: { es: 'Qué es, en 1-2 frases.', en: '…' },
  how: { es: 'Cómo lo calcula el código (cita la función).', en: '…' },
  where: { es: 'Ventas › KPI Pedidos.', en: 'Sales › Orders KPI.' } }
```

## 5. Correo al Equipo de Datos

1. Copia `BrisiMail.gs` y adapta `requireUser_()`, `getConfig_()`, `loadData_()` y `checkUserScope_()` a tu proyecto (o copia también `Config.gs` y `Access.gs`).
2. Añade `https://www.googleapis.com/auth/script.send_mail` a `oauthScopes` de `appsscript.json`.
3. En el adaptador: `sendReport: 'sendBrisiReport'`. Sin él, Brisi abre un borrador de Gmail.

## 6. Seguridad (obligatorio)

En Apps Script, **cualquier función global sin `_` al final se puede llamar desde la consola del navegador** (`google.script.run.miFuncion()`),
y con «Ejecutar como: yo» corre con los permisos de quien despliega. Antes de entregar:

1. Las funciones que solo usa el servidor terminan en `_` (también `include_` de las plantillas).
2. Las de mantenimiento (vaciar cachés, `setup`, reconstrucciones, depuración) empiezan con `assertAdmin_()` (propietario o `ADMINS`).
3. El usuario sale siempre de `Session.getActiveUser()`, nunca de un parámetro del navegador. Los filtros que llegan del navegador solo pueden **estrechar** el alcance (`effectiveScope_()`).
4. Si consultas una base de datos: siempre con parámetros (nunca texto del usuario dentro de la consulta), y el orden y los tamaños de página validados con una lista cerrada.
5. Limita con `LockService` lo que cuesta dinero o cuota: lecturas que no salen de la caché y correos (`takeQuota_()`).
6. En la interfaz, el texto del usuario y de los datos se pinta con `textContent` o escapado; los enlaces solo pueden ser `http(s)` o `mailto`.
7. No devuelvas al navegador mensajes de error internos (nombres de hojas, IDs, trazas): al registro de ejecuciones, y al usuario un texto genérico.

## 7. Probar

1. Escribe un banco de pruebas como `tests/run.mjs`: pregunta → métrica, periodo, modo o ficha esperados. Cientos de preguntas (este repositorio tiene 2285), en todos los idiomas que admitas y para cada nivel de usuario, con faltas, jerga, seguimiento y preguntas que **no** debe responder.
2. En la consola del navegador: `Brisi.parse('pregunta')` enseña cómo la entiende.
3. En una implementación de prueba: cada cifra coincide con su pantalla con los mismos filtros, cada nivel ve solo lo suyo, los errores se enseñan y el correo llega.

## Lista de comprobación

- [ ] Tabla pantalla → cifra → función → valor → definición
- [ ] Núcleo copiado sin cambios
- [ ] Una métrica por cifra visible, con la misma función y payload que su pantalla
- [ ] Fichas de todas las pantallas, cifras y filtros, más las generales, en cada idioma de la interfaz
- [ ] Permisos comprobados con cada nivel
- [ ] Seguridad: funciones internas con `_`, mantenimiento con `assertAdmin_()`, límites con `LockService`, errores genéricos
- [ ] Banco de pruebas pasando
- [ ] Configuración real fuera de git (`config.js`, Propiedades del script)
