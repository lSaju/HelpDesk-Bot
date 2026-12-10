# Brisi · asistente de ayuda para apps de Google Apps Script, sin IA y sin coste

<img src="assets/brisi-saludo.svg" alt="Brisi, la mascota" height="140" align="right">

Brisi es un chatbot que vive abajo a la derecha de un dashboard o herramienta interna hecha con **Google Apps Script** y responde a las dudas de quien la usa:
**qué significa** una cifra, **cómo se calcula**, **dónde está** y **cuánto es**. Entiende frases mal escritas, jerga y preguntas de seguimiento,
respeta los permisos de cada usuario y, cuando no sabe algo, envía la pregunta al equipo de datos con todo el contexto.

Funciona **en el navegador del usuario y en el propio Apps Script**: sin modelos de IA, sin APIs externas, sin servidores ni bases de datos nuevas y sin coste.

> **Nota:** basado en un proyecto que desarrollé para una empresa del sector inmobiliario. Este repositorio es una reimplementación con datos ficticios:
> «Brisa Homes», sus oficinas, agentes, cifras y procesos son inventados.

**Demo:** abre [`demo/index.html`](demo/index.html) en el navegador (no necesita servidor). Arriba puedes cambiar de usuario para ver cómo cambian los permisos.

![Panel Comercial de ejemplo con Brisi comparando a dos agentes en una pregunta escrita con faltas](assets/capturas/05-comparativa-con-faltas.png)

Más capturas en [Cómo se ve](#cómo-se-ve).

---

## El problema

Las herramientas internas (dashboards, paneles comerciales, informes en Apps Script) generan siempre las mismas preguntas:
*¿qué cuenta exactamente como captación?*, *¿por qué esta cifra no coincide con la de ayer?*, *¿dónde veo la conversión?*, *¿cuánto hemos facturado este trimestre?*.
Las respuestas están repartidas entre el código, la documentación y la cabeza del equipo de datos, que acaba resolviéndolas una a una por chat o correo.

Usar un chatbot con IA generativa tiene tres pegas en este contexto:

- **Privacidad**: las preguntas (y a veces los datos) saldrían a un servicio externo.
- **Coste y dependencias**: claves de API, facturación por uso, contratos con proveedores.
- **Exactitud**: una cifra de negocio no puede ser «aproximada» ni inventada; tiene que ser la misma que enseña la pantalla.

## La solución

Un asistente **determinista** que se integra en la app con cuatro `include` y responde con tres fuentes:

1. **Cifras**: llama a **las mismas funciones del servidor que usan las pantallas**, con el mismo payload. Hereda permisos y caché, y no lanza ninguna consulta nueva.
2. **Base de ayuda**: fichas de «qué es / cómo se calcula / dónde está», con un buscador que puntúa frases, palabras poco frecuentes (idf) y la pantalla abierta.
3. **Escalado humano**: si no está seguro, ofrece alternativas o envía la pregunta al equipo de datos con la respuesta, la pantalla, los filtros, el error técnico y el historial.

### Por qué sin coste y sin servicios externos

| | Brisi | Chatbot con IA generativa |
|---|---|---|
| Dónde se procesa la pregunta | En el navegador del usuario | En el servidor del proveedor |
| Datos que salen de Google Workspace | Ninguno | La pregunta y el contexto |
| Coste | 0 € (cuotas gratuitas de Apps Script) | Por uso |
| Cifras | Las mismas funciones que las pantallas | Riesgo de inventar |
| Mantenimiento | Fichas y expresiones regulares legibles | Prompts y evaluación |

La comprensión del lenguaje son reglas: diccionario del dominio, corrección fonética de faltas, abreviaturas de chat, palabras pegadas y sinónimos.
Es menos flexible que un modelo de lenguaje, pero es **predecible, auditable y comprobable con pruebas automáticas**.

---

## Arquitectura

```mermaid
flowchart LR
  U(["Usuario"]) -->|"pregunta"| CORE

  subgraph NAV["Navegador · sin IA, sin servicios externos"]
    CORE["BrisiCore<br/>chat, mascota, buscador, periodos"]
    NLU["BrisiNlu.canon()<br/>faltas, jerga, sinónimos"]
    AD["BrisiAdapter<br/>cifras, permisos, rankings"]
    KB[("BrisiKb<br/>fichas de ayuda")]
    APP["App anfitriona<br/>pantallas"]
    CORE --> NLU --> CORE
    CORE --> AD
    CORE --> KB
  end

  subgraph GAS["Google Apps Script"]
    API["Code.gs<br/>getSummary · getRanking · getTrend"]
    ACC["Access.gs<br/>quién ve qué"]
    MET["Metrics.gs<br/>definición única de cada cifra"]
    DATA["Data.gs<br/>lectura + CacheService"]
    MAIL["BrisiMail.gs<br/>correo al equipo de datos"]
    API --> ACC
    API --> MET
    API --> DATA
  end

  AD -->|"google.script.run<br/>misma función y payload que la pantalla"| API
  APP -->|"google.script.run"| API
  CORE -->|"no lo sé"| MAIL
  DATA --> SH[("Google Sheets<br/>o datos de ejemplo")]
  MAIL --> GM["MailApp"]
```

### Recorrido de una pregunta

```mermaid
sequenceDiagram
  participant U as Usuario
  participant B as Brisi (navegador)
  participant S as Apps Script
  U->>B: «cuantasvisitas a echo lucia en marzo?»
  B->>B: canon() → «cuantas visitas ha hecho lucia en marzo»
  B->>B: intentOf(): cifra · adaptador: visitas + agente Lucía · periodo: marzo
  B->>B: guard(): ¿puede este usuario ver a Lucía?
  B->>S: getSummary({ year, months: [3], agent: "A01" })
  S->>S: requireUser_() + effectiveScope_() (el servidor vuelve a comprobar)
  S-->>B: { totals, totals_ly }
  B-->>U: 87 visitas · +12 % vs año anterior · [Ir a Resumen]
  B-->>U: ¿Es lo que buscabas? Sí / No es esto
```

| Archivo | Qué hace |
|---|---|
| `src/BrisiCore.html` | Núcleo portable (se copia sin cambios): mascota animada, chat, detector de intención, buscador de la base de ayuda, periodos («la semana pasada», «de enero a junio»…), motor de cifras con seguimiento («¿y en octubre?»), «¿Es lo que buscabas?», escalado por correo, memoria de 10 min de las llamadas al servidor |
| `src/BrisiNlu.html` | Comprensión de frases mal escritas: letras repetidas, abreviaturas (`q`, `xq`, `nº`), coloquial (`facturao`), clave fonética (b/v, c/s/z, h muda, ll/y…) + distancia de Levenshtein, palabras pegadas y sinónimos. Ampliable con `extend()` |
| `src/BrisiAdapter.html` | Lo propio de cada app: métricas, pantallas, vocabulario, permisos (`guard`) y respuestas avanzadas (`plan()` + `figure()`) |
| `src/BrisiKb.html` | Base de ayuda: una ficha por pantalla, cifra, filtro y regla |
| `src/Code.gs` | `doGet`, `include_` (privada) y la API pública que usan pantallas y asistente |
| `src/Metrics.gs` | Definición única de cada cifra. Funciones puras: las usan Apps Script, la demo y las pruebas |
| `src/Access.gs` | Niveles de acceso y recorte de cada petición a lo que el usuario puede ver |
| `src/Data.gs` | Lectura de Google Sheets (o datos sintéticos) con caché troceada en `CacheService` |
| `src/BrisiMail.gs` | Correo HTML al equipo de datos: destinatario fijo, contenido escapado y recortado, límite por hora |
| `src/Index.html`, `src/App.html` | App anfitriona de ejemplo («Panel Comercial»: Resumen, Ranking, Evolución) |
| `config.example.js` | Toda la configuración (infraestructura, accesos, soporte, colores), documentada y con valores de ejemplo |
| `data/sample/*.csv` | Datos sintéticos (3 oficinas, 12 agentes, 2 años de actividad diaria), generados con `tools/generate-sample-data.mjs` |
| `tests/run.mjs` | 71 pruebas: cifras contra un recálculo independiente desde los CSV, permisos, correo, y cómo entiende Brisi cada pregunta |
| `demo/index.html` | Todo lo anterior en un único HTML, con el código real del servidor ejecutándose en el navegador |

Más detalle en [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md).

## Funcionalidades

- **Cifras por periodo**: hoy, ayer, esta semana, la semana pasada, últimos N días, este mes, mes pasado, meses por nombre, rangos («de marzo a junio»), años. Siempre con la comparación con el mismo periodo del año anterior.
- **Respuestas avanzadas**: rankings («top 3 en captaciones», «qué oficina ha facturado más»), comparativas («Lucía vs Hugo en visitas»), evolución mes a mes, mejor y peor mes, cifras de un agente u oficina.
- **Seguimiento**: «captaciones de Noa en marzo» → «¿y en octubre?» → «¿y Hugo?».
- **Ayuda**: qué es, cómo se calcula y dónde está cada cifra, con el orden de las secciones adaptado a la pregunta y un botón «Ir a la pantalla».
- **Entiende cómo escribe la gente**: faltas («balorasiones»), palabras pegadas («cuantasvisitas»), chat («q tal vamos xfa»), coloquial («facturao»), sinónimos («pisos captados» → captaciones).
- **Permisos**: dirección, responsable de oficina y agente. El servidor recorta cada petición; Brisi replica las reglas para avisar con un texto claro («No tienes permiso para ver las cifras de Lucía Navarro»).
- **«¿Es lo que buscabas?»**: tras cada respuesta. Si no, propone fichas parecidas, reformular o escalar.
- **Escalado al equipo de datos**: tarjeta de revisión en el chat con comentario opcional; correo HTML desde el servidor con copia al usuario; borrador de Gmail como alternativa.
- **Mascota animada**: una B caligráfica en SVG, de un solo trazo de curvas Bézier interpoladas en cada fotograma. Se dibuja, saluda con la floritura de la B, mira el cursor, parpadea y piensa. Respeta «reducir movimiento».
- **Errores visibles**: «Consultando…», aviso si tarda y error legible si falla, con la opción de enviarlo al equipo de datos.

## Cómo se ve

Capturas de la demo (`demo/index.html`) con los datos ficticios. Se regeneran con `npm run capturas`.

| | |
|---|---|
| ![Panel con la mascota: saluda por el nombre](assets/capturas/01-panel.png) | ![Bienvenida con ejemplos según el nivel del usuario](assets/capturas/02-bienvenida.png) |
| Panel con la mascota: saluda por el nombre | Bienvenida con ejemplos según el nivel del usuario |
| ![Una cifra, con la comparación con el año anterior](assets/capturas/03-cifra.png) | ![Ranking: «quien ha captado mas en octubre»](assets/capturas/04-ranking.png) |
| Una cifra, con la comparación con el año anterior | Ranking: «quien ha captado mas en octubre» |
| ![Comparativa escrita con faltas («bisitas»)](assets/capturas/05-comparativa-con-faltas.png) | ![Palabras pegadas y faltas: «cuantasvisitas a echo lucia»](assets/capturas/06-texto-pegado.png) |
| Comparativa escrita con faltas («bisitas») | Palabras pegadas y faltas: «cuantasvisitas a echo lucia» |
| ![Seguimiento: «¿y de hugo?» reutiliza la pregunta anterior](assets/capturas/07-seguimiento.png) | ![Evolución mes a mes](assets/capturas/08-evolucion.png) |
| Seguimiento: «¿y de hugo?» reutiliza la pregunta anterior | Evolución mes a mes |
| ![Ayuda: qué es, cómo se calcula y dónde está](assets/capturas/09-conocimiento.png) | ![Sin respuesta: propone alternativas y escalar al equipo de datos](assets/capturas/10-soporte.png) |
| Ayuda: qué es, cómo se calcula y dónde está | Sin respuesta: propone alternativas y escalar al equipo de datos |
| ![Responsable de oficina: el ranking se limita a su oficina](assets/capturas/11-responsable-oficina.png) | ![Agente: no puede ver rankings ni cifras de otros](assets/capturas/12-agente-sin-permiso.png) |
| Responsable de oficina: el ranking se limita a su oficina | Agente: no puede ver rankings ni cifras de otros |

<p align="center"><img src="assets/capturas/13-movil.png" alt="Brisi en el móvil" width="300"><br>En el móvil, el chat ocupa la pantalla.</p>

## Desplegarlo en Apps Script, paso a paso

**Opción A · con [clasp](https://github.com/google/clasp) (recomendada)**

```bash
npm install -g @google/clasp
clasp login
git clone <este repositorio> && cd brisi-helpdesk-bot
cp config.example.js src/config.js         # y edítalo (ver abajo)
clasp create --type webapp --title "Panel Comercial" --rootDir src
clasp push
clasp open                                 # se abre el editor de Apps Script
```

`clasp create` genera el archivo de proyecto de clasp con el ID del script. No se sube a git: está en `.gitignore` (la plantilla es `.clasp.json.example`).

**Opción B · a mano**: crea un proyecto en [script.google.com](https://script.google.com) y copia cada archivo de `src/` con el mismo nombre
(`.gs` como Script y `.html` como HTML). Crea un archivo de script `config` con el contenido de `config.example.js` y activa «Mostrar el archivo de manifiesto» para pegar `appsscript.json`.

**Configurar** (`src/config.js`):

1. `DATA_SOURCE: 'sample'` para empezar con los datos sintéticos. Para usar tus datos: importa `data/sample/*.csv` en una hoja de Google como pestañas *Oficinas*, *Agentes* y *Actividad*, pon `DATA_SOURCE: 'sheet'` y el `SPREADSHEET_ID`.
2. `ALLOWED_DOMAINS` y `ACCESS`: quién entra y con qué nivel (`ALL`, `OFFICE`, `AGENT`).
3. `SUPPORT_EMAIL`: a quién llegan las preguntas sin resolver.
4. Los valores sensibles (`SPREADSHEET_ID`, `SUPPORT_EMAIL`, `DATA_SOURCE`) también se pueden poner en *Configuración del proyecto › Propiedades del script*, que tienen prioridad: así no viven en ningún archivo.

**Desplegar**: *Implementar › Nueva implementación › Aplicación web*. La primera vez, autoriza los permisos (leer la hoja, saber tu email y enviar correo).

- En Google Workspace: «Ejecutar como: yo» y «Acceso: cualquier usuario del dominio» (valores de `appsscript.json`). Los usuarios no necesitan acceso a la hoja.
- Con una cuenta personal, Google no da el email del visitante: para una demo pública usa `DATA_SOURCE: 'sample'`, acceso «Cualquiera» y `DEMO_USER_EMAIL`.

**Probar**: `node tests/run.mjs` (Node 18 o superior, sin dependencias) y `node tools/build-demo.mjs` para regenerar la demo. `npm run capturas` rehace las capturas (Node 22 o superior y Edge o Chrome instalado).

## Integrarlo en otra herramienta de Apps Script

Brisi no depende del Panel Comercial: el núcleo se copia sin cambios y lo propio de cada app va en dos archivos. Resumen:

```html
<!-- En el HTML principal de tu app, antes de </body> -->
<?!= include_('BrisiNlu'); ?>
<?!= include_('BrisiKb'); ?>        <!-- tus fichas de ayuda -->
<?!= include_('BrisiCore'); ?>
<?!= include_('BrisiAdapter'); ?>   <!-- tus cifras y permisos -->
```

```js
// BrisiAdapter: una métrica por cifra que tu app YA enseña, con la misma función del servidor que su pantalla
Brisi.init({
  appName: 'Mi herramienta', mail: 'soporte@miempresa.example', sendReport: 'sendBrisiReport',
  tabs: [{ id: 'ventas', title: { es: 'Ventas' } }], go: tab => MiApp.mostrar(tab),
  metrics: [{
    k: 'pedidos', tab: 'ventas', unit: 'int', label: { es: 'Pedidos' },
    rx: /\b(pedidos?|encargos?)\b/,
    fetch: (s, api) => api.run('getVentas', { year: s.year, months: s.months }).then(R => ({ value: R.pedidos, compare: R.pedidos_ly })),
  }],
  guard: (scope, metric, n) => null,   // texto de aviso si este usuario no puede ver eso
});
```

Guía completa (adaptador, base de ayuda, permisos, correo y pruebas): [docs/INTEGRACION.md](docs/INTEGRACION.md).

## Decisiones técnicas

- **Reglas en vez de IA generativa.** La privacidad, el coste cero y las respuestas exactas pesan más que la flexibilidad. Las preguntas reales de un dashboard caben en un vocabulario acotado; lo que no cabe se escala a una persona y sirve para ampliar el vocabulario o las fichas.
- **Una cifra = una función del servidor ya existente.** Brisi no tiene consultas propias: llama a lo mismo que la pantalla. Así nunca discrepa de lo que ve el usuario, hereda los permisos y no añade coste.
- **Definiciones en un solo sitio.** `Metrics.gs` son funciones puras: las ejecutan Apps Script, la demo y las pruebas. La ficha «cómo se calcula» describe ese código.
- **El servidor manda en los permisos.** `effectiveScope_()` recorta o rechaza cada petición; el `guard()` del navegador es solo una mejora de experiencia, nunca la barrera.
- **Topes ante abuso.** Las lecturas de la hoja que no salen de la caché tienen un límite por usuario y hora (`LockService`): el uso normal no lo nota, y un bucle desde la consola no agota las cuotas.
- **Caché en dos niveles.** `CacheService` troceado (límite de 100 KB por clave) en el servidor, y memoria de 10 min en el navegador compartida entre pantallas y asistente, reutilizando peticiones idénticas en curso. Al abrir el chat, Brisi precarga el resumen del año en segundo plano.
- **Núcleo portable + adaptador.** El núcleo no sabe nada de la app; el adaptador declara métricas, vocabulario, permisos y respuestas avanzadas. Integrarlo en otra herramienta es escribir un adaptador y unas fichas.
- **`plan()` puro y comprobable.** La decisión de qué responder está separada de la pantalla y del servidor, así que se prueba en Node sin navegador.
- **Configuración fuera del código.** Todo lo que identifica una instalación (IDs, correos, dominios, accesos, colores) vive en `config.js` (ignorado por git) o en las Propiedades del script.
- **Correo seguro por diseño.** Destinatario fijo en el servidor; todo lo que llega del navegador se recorta y se escapa; el remitente sale de la sesión de Google, no del navegador; límites por usuario (hora y día) y de toda la app (día) con `LockService`, para que ni llamadas en paralelo desde la consola agoten la cuota de correo.
- **Superficie pública mínima.** En Apps Script, cualquier función global sin `_` final se puede llamar desde el navegador. Por eso las internas acaban en `_` (también `include_()`, que además solo sirve una lista blanca de archivos), las de mantenimiento (`clearDataCache`) exigen ser propietario o administrador, y los errores imprevistos llegan al navegador como un mensaje genérico (los detalles quedan en el registro de ejecuciones).
- **Sin dependencias.** Ni frameworks ni paquetes: HTML, CSS y JavaScript que Apps Script sirve tal cual. Las herramientas (`tools/`, `tests/`) solo usan Node.

## Estructura

```
brisi-helpdesk-bot/
├── config.example.js        configuración documentada (cópiala a src/config.js)
├── src/                     proyecto de Apps Script (rootDir de clasp)
├── data/sample/             datos sintéticos en CSV
├── demo/index.html          demo autocontenida
├── tests/run.mjs            pruebas (node tests/run.mjs)
├── tools/                   generador de datos, montaje de la demo, capturas, simulación de servicios de Google
├── docs/                    arquitectura e integración
└── assets/                  mascota en SVG y capturas (assets/capturas/)
```

## Licencia

[MIT](LICENSE).

---

## English summary

**Brisi** is a help-desk chatbot for internal tools built on **Google Apps Script** (dashboards, sales panels, reports). It answers *what a figure means*,
*how it is calculated*, *where to find it* and *what its value is*, understands typos, slang and follow-up questions, enforces per-user permissions,
and escalates unanswered questions to the analytics team by email with the full context.

- **No AI, no external services, no cost.** Language understanding is rule-based (domain dictionary, phonetic typo correction, Levenshtein distance,
  chat abbreviations, glued words, synonyms) and runs in the user's browser. Nothing leaves Google Workspace.
- **Same numbers as the screens.** Every figure calls the *same* server function and payload as the screen that shows it: same permissions, same cache, no new queries.
- **Help knowledge base** with a ranked search (phrase matching, idf-weighted term coverage, current-screen boost) and "was this helpful?" feedback.
- **Advanced answers**: rankings, comparisons, monthly trends, best month, per-agent and per-office figures, and context-aware follow-ups.
- **Security**: server-side access control (`Access.gs`), escaped and size-limited email reports with a fixed recipient and per-user rate limit, configuration and secrets kept out of git.
- **Portable**: a core you copy unchanged plus a per-app adapter and knowledge base. Zero dependencies.
- **Tested**: 71 Node tests (figures checked against an independent CSV recomputation, permissions, email escaping, and how 50+ real-world phrasings are understood),
  plus a self-contained demo that runs the real server code in the browser with mocked Google services.

*Based on a project I built for a real-estate company; this is a re-implementation with fictitious data ("Brisa Homes" and everything in it is made up).*
Try it: open `demo/index.html` in a browser. Deploy: copy `config.example.js` to `src/config.js`, then `clasp create --rootDir src && clasp push`.
