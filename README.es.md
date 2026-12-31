[English](README.md) · **Español**

# Brisi · asistente de ayuda para apps de Google Apps Script, sin IA y sin coste

<img src="assets/brisi-saludo.svg" alt="Brisi, la mascota" height="140" align="right">

Brisi es un chatbot que vive abajo a la derecha de un dashboard o herramienta interna hecha con **Google Apps Script** y responde a las dudas de quien la usa:
**qué significa** una cifra, **cómo se calcula**, **dónde está** y **cuánto es**. Entiende frases mal escritas, jerga y preguntas de seguimiento,
en inglés y en español, respeta los permisos de cada usuario y, cuando no sabe algo, envía la pregunta al Equipo de Datos con todo el contexto.

Funciona **en el navegador del usuario y en el propio Apps Script**: sin modelos de IA, sin APIs externas, sin servidores ni bases de datos nuevas y sin coste.

> **Nota:** basado en un proyecto que desarrollé para una empresa del sector inmobiliario. Este repositorio es una reimplementación con datos ficticios:
> «Brisa Homes», sus oficinas, agentes, cifras y procesos son inventados.

**Demo en línea:** [lsaju.github.io/HelpDesk-Bot/demo](https://lsaju.github.io/HelpDesk-Bot/demo/) · o abre [`demo/index.html`](demo/index.html) en local (no necesita servidor). Arriba puedes cambiar de usuario para ver cómo cambian los permisos, y cambiar el idioma entre inglés y español.

![Panel Comercial de ejemplo con Brisi comparando a dos agentes en una pregunta escrita con una falta](assets/screenshots/05-comparison-with-typos.png)

Más capturas en [Cómo se ve](#cómo-se-ve).

---

## El problema

Las herramientas internas (dashboards, paneles comerciales, informes en Apps Script) generan siempre las mismas preguntas:
*¿qué cuenta exactamente como captación?*, *¿por qué esta cifra no coincide con la de ayer?*, *¿dónde veo la conversión?*, *¿cuánto facturamos el trimestre pasado?*.
Las respuestas están repartidas entre el código, la documentación y la cabeza del Equipo de Datos, que acaba resolviéndolas una a una por chat o correo.

Usar un chatbot con IA generativa tiene tres pegas en este contexto:

- **Privacidad**: las preguntas (y a veces los datos) saldrían a un servicio externo.
- **Coste y dependencias**: claves de API, facturación por uso, contratos con proveedores.
- **Exactitud**: una cifra de negocio no puede ser «aproximada» ni inventada; tiene que ser la misma que enseña la pantalla.

## La solución

Un asistente **determinista** que se integra en la app con cuatro `include` y responde con tres fuentes:

1. **Cifras**: llama a **las mismas funciones del servidor que usan las pantallas**, con el mismo payload. Hereda permisos y caché, y no lanza ninguna consulta nueva.
2. **Base de ayuda**: fichas de «qué es / cómo se calcula / dónde está», con un buscador que puntúa frases, palabras poco frecuentes (idf) y la pantalla abierta.
3. **Escalado humano**: si no está seguro, ofrece alternativas o envía la pregunta al Equipo de Datos con la respuesta, la pantalla, los filtros, el error técnico y el historial.

### Por qué sin coste y sin servicios externos

| | Brisi | Chatbot con IA generativa |
|---|---|---|
| Dónde se procesa la pregunta | En el navegador del usuario | En el servidor del proveedor |
| Datos que salen de Google Workspace | Ninguno (con el aprendizaje nocturno opcional, desactivado: solo las preguntas que no supo responder o cuya respuesta se rechazó, sin los datos personales que reconoce) | La pregunta y el contexto |
| Coste | 0 € (cuotas gratuitas de Apps Script) | Por uso |
| Cifras | Las mismas funciones que las pantallas | Riesgo de inventar |
| Mantenimiento | Fichas y expresiones regulares legibles | Prompts y evaluación |

La comprensión del lenguaje son reglas: diccionario del dominio, corrección fonética de faltas, abreviaturas de chat, palabras pegadas y sinónimos, en inglés y en español.
Es menos flexible que un modelo de lenguaje, pero es **predecible, auditable y comprobable con pruebas automáticas**.

**Opcional, no activado: podría aprender cada noche.** Con `LEARN_ENABLED`, las preguntas que Brisi no supo responder se guardan anonimizadas y,
por la noche, una petición a Claude propone palabras nuevas para cosas que Brisi ya sabe («pisos colocados» → cierres). La IA no
recibe herramientas ni datos; cada propuesta se valida en código y solo se aplica sola cuando no puede cambiar lo que ya funcionaba.
Coste: normalmente una petición por noche con, como mucho, 40 preguntas cortas y anonimizadas (`LEARN_MAX_QUESTIONS`); con el modelo por defecto (el más pequeño) suelen ser céntimos al mes, y menos de unos 20 USD incluso en el peor caso con un modelo Opus (consulta la lista de precios vigente antes de activarlo). Ver [docs/es/APRENDIZAJE.md](docs/es/APRENDIZAJE.md).
**No está activado ni en este repositorio ni en la demo: no hay ninguna clave ni cuenta conectada. Se incluye como opción preparada y documentada.**

---

## Arquitectura

```mermaid
flowchart LR
  U(["Usuario"]) -->|"pregunta"| CORE

  subgraph NAV["Navegador · sin IA, sin servicios externos"]
    CORE["BrisiCore<br/>chat, mascota, buscador, periodos"]
    NLU["BrisiNlu.canon()<br/>faltas, jerga, sinónimos (EN/ES)"]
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
    MAIL["BrisiMail.gs<br/>correo al Equipo de Datos"]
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
  B->>B: decide(): cifra · plan() del adaptador: visitas + agente Lucía · periodo: marzo (el más reciente)
  B->>B: guard(): ¿puede este usuario ver a Lucía?
  B->>S: getSummary({ year, months: [3], agent: "A01" })
  S->>S: requireUser_() + effectiveScope_() (el servidor vuelve a comprobar)
  S-->>B: { totals, totals_ly }
  B-->>U: 35 visitas · −12,5 % vs marzo de 2025 · [Ir a Resumen]
  B-->>U: ¿Es lo que buscabas? Sí / No es esto
```

| Archivo | Qué hace |
|---|---|
| `src/BrisiCore.html` | Núcleo portable (se copia sin cambios): mascota animada, chat como diálogo accesible, detector de intención, charla («hola», «gracias», «¿eres un robot?»…), buscador de la base de ayuda, periodos («el trimestre pasado», «desde marzo», «de noviembre a febrero», fechas…), un `decide()` puro con contexto para las preguntas encadenadas, «¿Es lo que buscabas?», escalado por correo, memoria de 10 min de las llamadas al servidor, textos de la interfaz en inglés y español |
| `src/BrisiNlu.html` | Comprensión de frases mal escritas en inglés y español: letras repetidas, abreviaturas (`q`, `xq`, `nº`, `pls`), coloquial (`facturao`), clave fonética (b/v, c/s/z, h muda, ll/y…) + distancia de Levenshtein, palabras pegadas y sinónimos. Ampliable con `extend()` |
| `src/BrisiAdapter.html` | Lo propio de cada app: métricas y sus sinónimos, personas y oficinas (también por apellido), permisos (`guard`) y las respuestas: cifra, resumen de cifras clave, ranking, comparativa de personas o de periodos, evolución y mejor mes (`plan()` + `execute()`) |
| `src/BrisiKb.html` | Base de ayuda (65 fichas, EN/ES): cada pantalla, cifra, filtro y permiso, actualización de los datos, privacidad, periodos, cómo funciona Brisi y resolución de problemas |
| `src/Code.gs` | `doGet`, `include_` (privada) y la API pública que usan pantallas y asistente |
| `src/Metrics.gs` | Definición única de cada cifra. Funciones puras: las usan Apps Script, la demo y las pruebas |
| `src/Access.gs` | Niveles de acceso (a prueba de fallos: una errata en la configuración significa sin acceso, nunca más acceso) y recorte de cada petición a lo que el usuario puede ver |
| `src/Data.gs` | Lectura de Google Sheets (o datos sintéticos) con caché troceada en `CacheService` |
| `src/BrisiLearn.gs` | Aprendizaje nocturno opcional con Claude (no activado): fallos anonimizados, una petición con salida estructurada, reglas validadas ([docs/es/APRENDIZAJE.md](docs/es/APRENDIZAJE.md)) |
| `src/BrisiMail.gs` | Correo HTML al Equipo de Datos: destinatario fijo, contenido escapado y recortado, límite por hora |
| `src/Index.html`, `src/App.html` | App anfitriona de ejemplo («Panel Comercial»: Resumen, Ranking, Evolución), con selector de idioma EN/ES |
| `config.example.js` | Toda la configuración (infraestructura, accesos, soporte, colores, idioma por defecto), documentada y con valores de ejemplo |
| `src/SampleData.gs`, `data/sample/*.csv` | Datos sintéticos deterministas: 6 oficinas, 30 agentes, tres años completos más el actual, día a día (unas 33.000 filas), con el calendario real: cerrado los domingos y festivos nacionales. La demo los genera en el navegador para el año en curso, así que nunca se queda sin datos el 1 de enero |
| `tests/run.mjs`, `tests/cases.mjs`, `tests/round3.mjs`, `tests/round4.mjs` | 1572 pruebas: cifras contra un recálculo independiente desde los CSV, permisos a prueba de fallos, limpieza de las peticiones, correo, el botón «Ir a», periodos en fechas difíciles (1 de enero, 29 de febrero, domingos…), una batería de 2367 preguntas en inglés y español para los tres niveles de usuario, y que cada ejemplo anunciado dé una respuesta distinta de cero |
| `demo/index.html` | Todo lo anterior en un único HTML, con el código real del servidor ejecutándose en el navegador |

Más detalle en [docs/es/ARQUITECTURA.md](docs/es/ARQUITECTURA.md).

## Funcionalidades

- **Cifras por periodo**: hoy, ayer, esta semana / la pasada, últimos N días/semanas/meses, este mes / el pasado, meses por nombre (el más reciente: en enero, «diciembre» es el diciembre pasado), rangos («de noviembre a febrero»), trimestres (T1–T4, Q1–Q4, «el trimestre pasado»), semestres, estaciones, «desde marzo», rangos de trimestres («del T1 al T3», «los últimos 2 trimestres»), quincenas («la primera quincena de septiembre»), fines de semana, días de la semana («desde el lunes»), festivos (Semana Santa, Pascua, puente de mayo, Black Friday), fechas (15/03, 2025-03-15, 11/2025, «nov '25», «marzo del 24», «15 de marzo», «entre el 1/3 y el 15/3»), años, y cualquiera de ellos sin algunos meses («el año pasado sin agosto», «2025 sin el T3»). Si el periodo aún no ha empezado lo dice; si no entiende el periodo lo avisa, nunca lo sustituye en silencio. Siempre con la comparación con el mismo periodo del año anterior (los ratios, en puntos porcentuales).
- **Respuestas avanzadas**: resumen de cifras clave («¿cómo voy?», «¿qué tal va Ribera?»), rankings y últimos puestos («top 3 en captaciones», «peor oficina en conversión»), comparativas de personas u oficinas («Lucía vs Hugo») y de periodos («2025 vs 2024»), evolución mes a mes, mejor y peor mes, cifras de un agente (por nombre, apellido o nombre completo) u oficina, «todos menos Centro», umbrales («agentes con más de 10 cierres», «oficinas por debajo del 20 % de conversión»), sumas y diferencias («Lucía y Hugo juntos», «la diferencia»), porcentajes («qué porcentaje de los honorarios es de Ribera») y crecimiento («¿cuánto hemos crecido?»). Los nombres mal escritos por una letra también valen («Rivera» es Ribera).
- **Seguimiento**: «captaciones de Noa en marzo» → «¿y en octubre?» → «¿y Hugo?» → «¿y los honorarios?»; «ranking de oficinas» → «¿y por agente?» → «¿y los peores?»; «visitas de Lucía» → «¿y sus captaciones?» → «compárala con Hugo» → «juntas» → «¿quién de los dos va mejor?»; «al revés»; «¿y el año pasado?» después del Black Friday es el Black Friday del año pasado. Cada pregunta encadenada conserva lo que no cambia.
- **Honesto con sus límites**: avisa cuando no ha reconocido un periodo en vez de suponer en silencio, responde a un año anterior a los datos con «el panel tiene datos desde…», enseña «baja desde 11» en vez de −100 %, avisa cuando un ratio se calcula sobre menos de 10 casos y explica lo que no sabe hacer (previsiones, «quién ha crecido más», «¿por qué han bajado los honorarios?») en vez de enseñar una cifra que parezca una respuesta.
- **Charla**: saludos, gracias, «¿qué tal?», «¿eres un robot?», chistes, «vale», «no», «jaja», «no entiendo»… reciben una respuesta corta y amable, no una oferta de escalado.
- **Ayuda**: qué es, cómo se calcula y dónde está cada cifra, con el orden de las secciones adaptado a la pregunta y un botón «Ir a la pantalla».
- **Bilingüe**: interfaz en inglés por defecto y en español con el selector EN/ES de la cabecera de la app (se recuerda en el navegador; el idioma por defecto se fija con `DEFAULT_LANG` en la configuración). Brisi entiende preguntas en los dos idiomas y responde en el idioma de la interfaz.
- **Entiende cómo escribe la gente**: faltas («balorasiones», «vistis»), palabras pegadas («cuantasvisitas», «howmany»), chat («q tal vamos xfa»), coloquial («facturao»), sinónimos («pisos captados» → captaciones), en inglés y en español.
- **Permisos**: dirección, responsable de oficina y agente. El servidor recorta cada petición; Brisi replica las reglas para avisar con un texto claro («No tienes permiso para ver las cifras de Lucía Navarro»).
- **Podría aprender de sus fallos (opcional, no activado)**: registro anonimizado de las preguntas sin respuesta, una petición nocturna a Claude con salida estructurada, reglas validadas en código, resumen por la mañana a los administradores y una hoja para aprobar o desactivar cualquier regla. [docs/es/APRENDIZAJE.md](docs/es/APRENDIZAJE.md)
- **«¿Es lo que buscabas?»**: tras cada respuesta. Si no, propone fichas parecidas, reformular o escalar.
- **Escalado al Equipo de Datos**: tarjeta de revisión en el chat con comentario opcional; correo HTML desde el servidor con copia al usuario; borrador de Gmail como alternativa.
- **Mascota animada**: una B caligráfica en SVG, de un solo trazo de curvas Bézier interpoladas en cada fotograma. Se dibuja, saluda con la floritura de la B, mira el cursor, parpadea y piensa. Respeta «reducir movimiento».
- **Errores visibles**: «Consultando…», aviso si tarda y error legible si falla, con la opción de enviarlo al Equipo de Datos.
- **Accesible**: el chat es un diálogo de verdad (el foco se queda dentro, Escape lo cierra y el foco vuelve a su sitio), el campo y los botones tienen etiqueta, los avisos de la mascota no se leen en voz alta, el gráfico de evolución tiene una tabla para lectores de pantalla, contraste AA y, en el móvil, una barra de pestañas en lugar del menú lateral.

## Cómo se ve

Capturas de la demo (`demo/index.html`) con los datos ficticios y la interfaz en inglés (la última, en español). Se regeneran con `npm run screenshots`.

| | |
|---|---|
| ![Panel con la mascota: saluda por el nombre](assets/screenshots/01-dashboard.png) | ![Bienvenida con ejemplos según el nivel del usuario](assets/screenshots/02-welcome.png) |
| Panel con la mascota: saluda por el nombre | Bienvenida con ejemplos según el nivel del usuario |
| ![Una cifra, con la comparación con el año anterior](assets/screenshots/03-figure.png) | ![Ranking: «who got the most listings last month»](assets/screenshots/04-ranking.png) |
| Una cifra, con la comparación con el año anterior: «how much did we bill last month» | Ranking: «who got the most listings last month» |
| ![Comparativa escrita con una falta («vistis»)](assets/screenshots/05-comparison-with-typos.png) | ![Palabras pegadas: «howmany visits did lucia do in march?»](assets/screenshots/06-glued-words.png) |
| Comparativa escrita con una falta: «lucia vs hugo in vistis this year» | Palabras pegadas: «howmany visits did lucia do in march?» |
| ![Seguimiento: «and hugo?» reutiliza la pregunta anterior](assets/screenshots/07-follow-up.png) | ![Evolución mes a mes](assets/screenshots/08-trend.png) |
| Seguimiento: «visits by lucia this year» y luego «and hugo?» reutiliza la pregunta anterior | Evolución mes a mes, junto al año anterior: «closings trend last year» |
| ![Ayuda: qué es, cómo se calcula y dónde está](assets/screenshots/09-knowledge.png) | ![Sin respuesta: propone alternativas y escalar al Equipo de Datos](assets/screenshots/10-escalation.png) |
| Ayuda: «what is the listing rate» (qué es, cómo se calcula y dónde está) | Sin respuesta para «I need to change the office logo on the website»: propone alternativas y escalar al Equipo de Datos |
| ![Responsable de oficina: el ranking se limita a su oficina](assets/screenshots/11-office-manager.png) | ![Agente: no puede ver rankings ni cifras de otros](assets/screenshots/12-agent-denied.png) |
| Responsable de oficina: el ranking se limita a su oficina | Agente: no puede ver rankings ni cifras de otros |
| ![Brisi en el móvil](assets/screenshots/13-mobile.png) | ![La misma app en español](assets/screenshots/14-spanish.png) |
| En el móvil, el chat ocupa la pantalla | La misma app en español con el selector EN/ES |
| ![Cifras clave de una oficina](assets/screenshots/15-overview.png) | ![Dos periodos lado a lado](assets/screenshots/16-periods.png) |
| Resumen: «how is the ribera office doing» | Dos periodos lado a lado: «2025 vs 2024», todas las cifras clave |

## Desplegarlo en Apps Script, paso a paso

> Estos pasos documentan cómo funciona el proyecto. Desplegarlo fuera de una evaluación requiere permiso por escrito del autor (ver [Licencia](#licencia)).

**Opción A · con [clasp](https://github.com/google/clasp) (recomendada)**

```bash
npm install -g @google/clasp
clasp login
git clone <este repositorio> && cd HelpDesk-Bot
cp config.example.js src/config.js         # y edítalo (ver abajo)
clasp create --type webapp --title "Panel Comercial" --rootDir src
clasp push
clasp open                                 # se abre el editor de Apps Script
```

`clasp create` genera el archivo de proyecto de clasp con el ID del script. No se sube a git: está en `.gitignore` (la plantilla es `.clasp.json.example`).

**Opción B · a mano**: crea un proyecto en [script.google.com](https://script.google.com) y copia cada archivo de `src/` con el mismo nombre
(`.gs` como Script y `.html` como HTML). Crea un archivo de script `config` con el contenido de `config.example.js` y activa «Mostrar el archivo de manifiesto» para pegar `appsscript.json`.

**Configurar** (`src/config.js`):

1. `DATA_SOURCE: 'sample'` para empezar con los datos sintéticos. Para usar tus datos: importa `data/sample/*.csv` en una hoja de Google como pestañas *Offices*, *Agents* y *Activity* (los nombres se cambian en `SHEETS`), pon `DATA_SOURCE: 'sheet'` y el `SPREADSHEET_ID`.
2. `ALLOWED_DOMAINS` y `ACCESS`: quién entra y con qué nivel (`ALL`, `OFFICE`, `AGENT`).
3. `SUPPORT_EMAIL`: a quién llegan las preguntas sin resolver.
4. `DEFAULT_LANG`: idioma de la interfaz la primera vez (`'en'` o `'es'`); cada usuario puede cambiarlo desde la cabecera.
5. Los valores sensibles (`SPREADSHEET_ID`, `SUPPORT_EMAIL`, `DATA_SOURCE`) también se pueden poner en *Configuración del proyecto › Propiedades del script*, que tienen prioridad: así no viven en ningún archivo.

**Desplegar**: *Implementar › Nueva implementación › Aplicación web*. La primera vez, autoriza los permisos (leer la hoja, saber tu email y enviar correo).

- En Google Workspace: «Ejecutar como: yo» y «Acceso: cualquier usuario del dominio» (valores de `appsscript.json`). Los usuarios no necesitan acceso a la hoja.
- Con una cuenta personal, Google no da el email del visitante: para una demo pública usa `DATA_SOURCE: 'sample'`, acceso «Cualquiera» y `DEMO_USER_EMAIL`.

**Probar**: `node tests/run.mjs` (Node 18 o superior, sin dependencias; 1572 pruebas) y `node tools/build-demo.mjs` para regenerar la demo. `npm run screenshots` rehace las capturas (Node 22 o superior y Edge o Chrome instalado).

## Integrarlo en otra herramienta de Apps Script

> Usar Brisi en otra herramienta requiere permiso por escrito del autor (ver [Licencia](#licencia)).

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
  tabs: [{ id: 'ventas', title: { es: 'Ventas', en: 'Sales' } }], go: tab => MiApp.mostrar(tab),
  metrics: [{
    k: 'pedidos', tab: 'ventas', unit: 'int', label: { es: 'Pedidos', en: 'Orders' },
    rx: /\b(pedidos?|encargos?|orders?)\b/,
    fetch: (s, api) => api.run('getVentas', { year: s.year, months: s.months }).then(R => ({ value: R.pedidos, compare: R.pedidos_ly })),
  }],
  guard: (scope, metric, n) => null,   // texto de aviso si este usuario no puede ver eso
});
// Rankings, comparativas, resúmenes y preguntas encadenadas: plan(it, ctx) (puro) + execute(decisión) — ver src/BrisiAdapter.html
```

Guía completa (adaptador, base de ayuda, permisos, correo y pruebas): [docs/es/INTEGRACION.md](docs/es/INTEGRACION.md).

## Decisiones técnicas

- **Reglas en vez de IA generativa.** La privacidad, el coste cero y las respuestas exactas pesan más que la flexibilidad. Las preguntas reales de un dashboard caben en un vocabulario acotado; lo que no cabe se escala a una persona y sirve para ampliar el vocabulario o las fichas.
- **Una cifra = una función del servidor ya existente.** Brisi no tiene consultas propias: llama a lo mismo que la pantalla. Así nunca discrepa de lo que ve el usuario, hereda los permisos y no añade coste.
- **Definiciones en un solo sitio.** `Metrics.gs` son funciones puras: las ejecutan Apps Script, la demo y las pruebas. La ficha «cómo se calcula» describe ese código.
- **El servidor manda en los permisos.** `effectiveScope_()` recorta o rechaza cada petición; el `guard()` del navegador es solo una mejora de experiencia, nunca la barrera. En la demo estática no hay servidor, así que el mismo código corre en el navegador y el selector de usuario solo sirve para probar los tres niveles.
- **Los nombres no son secretos.** Todos los usuarios ven la lista de oficinas y agentes (es el directorio con el que las pantallas y Brisi entienden los nombres); lo que protegen los permisos son las cifras.
- **Topes ante abuso (orientativos).** Lo que consume cuota está limitado: las lecturas de la hoja que no salen de la caché (por usuario y hora, y una sola a la vez) y los correos (por usuario y hora y día, y por día para toda la app). Las llamadas que salen de la caché no gastan cuota, pero cuentan para los límites de ejecución por usuario de Apps Script, que aplica Google. Los contadores viven en `CacheService`, que Google puede vaciar antes de tiempo, así que son un freno y no una cuota exacta.
- **Caché en dos niveles.** `CacheService` troceado (límite de 100 KB por clave) en el servidor, y memoria de 10 min en el navegador compartida entre pantallas y asistente (Brisi envía exactamente la misma petición que la pantalla, así que una cifra que ya está en pantalla se responde al instante), reutilizando peticiones idénticas en curso. Las respuestas de error nunca se guardan. Al abrir el chat, Brisi precarga el resumen del año en segundo plano.
- **Núcleo portable + adaptador.** El núcleo no sabe nada de la app; el adaptador declara métricas, vocabulario, permisos y respuestas avanzadas. Integrarlo en otra herramienta es escribir un adaptador y unas fichas.
- **`decide()` y `plan()` puros y comprobables.** La decisión de qué responder está separada de la pantalla y del servidor, así que se prueban cientos de preguntas en Node sin navegador, con cualquier «hoy».
- **Periodos relativos y honestos.** Un mes sin año es el más reciente que ya ha empezado; en las dos primeras semanas de enero, una pregunta sin periodo y las pantallas usan el año pasado (y lo dicen); un periodo que aún no ha empezado se explica en vez de mostrarse a cero; un periodo en curso se compara con los mismos días del otro; los periodos que no entiende se avisan.
- **Acceso a prueba de fallos.** Niveles desconocidos, códigos de oficina o agente ausentes o erróneos, claves heredadas de objeto: sin acceso. Los parámetros del navegador se limpian (tipos, tamaños, rangos) antes de usarlos.
- **Bilingüe con tablas, no con traducción.** Cada idioma tiene sus propias tablas de normalización y su vocabulario; la pregunta se compara con los dos y la respuesta se pinta en el idioma de la interfaz.
- **Configuración fuera del código.** Todo lo que identifica una instalación (IDs, correos, dominios, accesos, colores, idioma por defecto) vive en `config.js` (ignorado por git) o en las Propiedades del script.
- **Correo seguro por diseño.** Destinatario fijo en el servidor; todo lo que llega del navegador se recorta y se escapa; el remitente sale de la sesión de Google, no del navegador; límites por usuario (hora y día) y de toda la app (día) con `LockService`, para que ni llamadas en paralelo desde la consola agoten la cuota de correo.
- **Demo estática blindada.** `demo/index.html` lleva una Content Security Policy (solo se ejecutan sus propios scripts, cada uno fijado por su hash SHA-256; sin conexiones de red, sin scripts externos ni inyectados, sin secuestro de `<base>` ni de formularios) y `no-referrer`.
- **Superficie pública mínima.** En Apps Script, cualquier función global sin `_` final se puede llamar desde el navegador. Por eso las internas acaban en `_` (también `include_()`, que además solo sirve una lista blanca de archivos), las de mantenimiento (`clearDataCache`) exigen ser propietario o administrador, y los errores imprevistos llegan al navegador como un mensaje genérico (los detalles quedan en el registro de ejecuciones).
- **Sin dependencias.** Ni frameworks ni paquetes: HTML, CSS y JavaScript que Apps Script sirve tal cual. Las herramientas (`tools/`, `tests/`) solo usan Node.

## Estructura

```
HelpDesk-Bot/
├── config.example.js        configuración documentada (cópiala a src/config.js)
├── src/                     proyecto de Apps Script (rootDir de clasp)
├── data/sample/             datos sintéticos en CSV
├── demo/index.html          demo autocontenida
├── tests/                   pruebas (node tests/run.mjs) y la batería de preguntas (cases.mjs)
├── tools/                   generador de datos, montaje de la demo, capturas, simulación de servicios de Google
├── docs/                    arquitectura e integración (en inglés; en español en docs/es/)
└── assets/                  mascota en SVG y capturas (assets/screenshots/)
```

## Licencia

**Todos los derechos reservados.** Este código se publica para que se puedan revisar su diseño y su calidad. Puedes leerlo y ejecutar la demo en local para evaluarlo. Cualquier otro uso —copiarlo, modificarlo, desplegarlo, redistribuirlo o usarlo en un producto o servicio, comercial o no— requiere permiso previo y por escrito del autor. Ver [LICENSE](LICENSE).
