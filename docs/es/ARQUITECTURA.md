[English](../ARCHITECTURE.md) · **Español**

# Arquitectura de Brisi

Brisi responde con tres fuentes, en este orden: **respuestas avanzadas** del adaptador, **cifras** registradas y **base de ayuda**.
Si nada encaja con suficiente seguridad, lo dice y ofrece alternativas o escalar la pregunta.

## 1. Entender la pregunta (navegador)

```
pregunta
  │  intentOf()          protege las fechas («3/10» → token), norm(): minúsculas, sin acentos, sin signos
  │  BrisiNlu.canon()    1. letras repetidas («cuantoooos»)       2. abreviaturas («q», «xq», «nº», «xfa», «pls»)
  │                      3. coloquial («facturao» → «facturado»)  4. palabras pegadas («cuantasvisitas», «howmany»)
  │                      5. faltas: clave fonética + Levenshtein contra el vocabulario del dominio
  │                         (nombres propios conocidos no se tocan: isProper)
  │                      6. sinónimos y frases hechas → la palabra que entienden las métricas
  ▼
  { n: texto canónico, what, how, where, data, hello, caps, thanks, bye }
```

**Dos idiomas.** Cada idioma (inglés y español) tiene sus propias tablas de normalización: abreviaturas, coloquial, palabras pegadas, sinónimos y vocabulario del dominio.
La pregunta se normaliza y se compara con los dos, así que se puede preguntar en cualquiera de ellos sea cual sea el idioma de la interfaz. La respuesta se pinta
siempre en el **idioma de la interfaz**, que se elige con el selector EN/ES de la cabecera de la app (inglés por defecto, `DEFAULT_LANG` en la configuración, se recuerda en el navegador).

**Corrección de faltas** (`correct()`): una palabra conocida no se toca. Si no, se prueba:
1. una transposición de letras («cpatacion» → «captacion»);
2. la misma clave fonética (en español: b=v, c/z=s ante e/i, h muda, ll=y, qu=k, g=j ante e/i, letras dobles);
3. Levenshtein sobre la clave fonética (1 error, 2 si la palabra es larga), prefiriendo palabras que empiezan igual.

Las palabras cortas solo se corrigen si suenan exactamente igual, para no convertir «hacer» en «ayer».

## 2. Decidir la respuesta

```
ask(q) → decide(q, contexto)                     puro: sin pantalla ni servidor (se prueba en Node con cientos de preguntas)
 ├─ charla («hola», «gracias», «¿eres un robot?», «vale», «jaja»)       → respuesta corta y amable, sin ofrecer escalado
 ├─ «qué sabes hacer» / «ayuda»                                         → capacidades + ejemplos según el nivel del usuario
 ├─ adapter.plan(intención, contexto)                                   → { type: 'figure', mode, cifra, personas/oficinas, periodo… }
 │    modos: one · overview (cifras clave) · rank (top / últimos) · vs (personas u oficinas) · pvs (dos periodos) · trend · best (mejor mes)
 │           · multi (varias cifras) · share (parte del total) · avg (por agente / por oficina) · record (mejor periodo de siempre)
 │    encadenadas: «¿y en octubre?», «¿y Hugo?», «¿y por oficina?» heredan del contexto lo que no dicen
 │    { type: 'deny' } (permisos) · { type: 'future' } (un periodo que no ha empezado) · null (es una pregunta de ayuda)
 └─ search() en la base de ayuda                 → ficha + «también te puede interesar» + «¿Es lo que buscabas?»
                                                   poca confianza → alternativas / reformular / escalar
Después ask() ejecuta la decisión: adapter.execute() llama al servidor y lo pinta con api.figureAnswer().
```

`plan()` manda a la base de ayuda todo lo que es una pregunta de ayuda aunque nombre una cifra: «cómo se calcula»,
«dónde está», «qué significa / qué cuenta como», «cómo hago…», previsiones, corregir datos. «¿Qué es la conversión?» es una
definición; «¿cuál es nuestra conversión?», «la conversión de este año» y «la conversión de Lucía» son cifras.

El **contexto** de cada respuesta (cifra, periodo, personas, modo, orden, top N) se guarda para la siguiente pregunta. Un mensaje
corto («¿en marzo?», «¿Hugo?») o que empieza por «y…», «and…», «what about…» lo hereda; una pregunta completa nueva empieza de cero.
Tras una ficha de ayuda sobre una cifra, «¿y en marzo?» pide esa cifra.

### Puntuación de la búsqueda (`search()`)

Para cada ficha se compara la pregunta con sus frases (título + `terms`):

| Coincidencia | Puntos |
|---|---|
| La pregunta es literalmente una de las frases | 16 + 2 × palabras |
| La pregunta tiene las mismas palabras que la frase | 8 + 2 × palabras (11 + … si es literal) |
| La frase aparece dentro de la pregunta | 3 + 2 × palabras |
| Todas las palabras de la frase están en la pregunta | 2,5 + 2 × palabras |
| Coincidencia parcial | proporcional |

La mejor frase cuenta entera y las tres siguientes al 25 %. Después se ajusta:

- **Cobertura con idf**: cuánto de las palabras de la pregunta (ponderadas por lo raras que son) cubre la ficha. Suma hasta 3 puntos.
- **Contexto**: ×1,2 si la ficha es de la pantalla abierta; ×0,9 para las generales si la pregunta no es de qué/cómo/dónde/cómo hago.

Por debajo de 2,5 puntos, o con poca cobertura en una pregunta que no es de ayuda, Brisi no responde a ciegas.

## 3. Cifras (navegador → Apps Script)

```
adaptador: metric.fetch(scope, api)
  └─ api.run('getSummary', { year, months, from, to [, agent | office] })   memoria de 10 min + petición en curso compartida
       └─ Code.gs api_() → requireUser_() → effectiveScope_() → loadData_() → Metrics.gs → { totals, totals_ly }
```

- **Periodos** (`period()` del núcleo): sin periodo = del 1 de enero a hoy (en las dos primeras semanas de enero, una pregunta sin periodo y las pantallas usan el año pasado y lo dicen). Entiende hoy, ayer, esta semana / la pasada, fines de semana, últimos N días/semanas/meses/años, «hace N semanas», este mes / el pasado, meses por nombre y listas de meses, «de noviembre a febrero» (cruzando el año), trimestres (T1–T4, Q1–Q4, «tercer trimestre», «el trimestre pasado»), semestres, estaciones, «desde marzo», «hasta junio», fechas (15/03, 15/03/2025, 2025-03-15, «15 de marzo», «entre el 1/3 y el 15/3»), años, «el año pasado» y «el antepasado», en los dos idiomas. Se pueden quitar meses («el año pasado sin agosto», «2025 sin el T3»): el adaptador saca esas palabras de la pregunta y quita los meses de todos los periodos de la respuesta (`planMonths()`). Un mes o una fecha sin año es el más reciente que ya ha empezado. Un periodo que aún no ha empezado vuelve con `future: true` (Brisi dice que todavía no hay cifras); una palabra de periodo que no entiende, con `unknown: true` (Brisi lo avisa). Las fechas imposibles (31/4, 29/2 en un año no bisiesto) no se entienden en vez de moverse a otro día.
- **Servidor** (`periodRange_()`): nunca pasa de hoy; con meses sueltos solo suman esos meses; el año anterior son las mismas fechas un año antes, salvo en periodos de 7 días o menos, que retroceden 364 días para que coincidan los días de la semana; antes del primer año con datos la comparación es `null` (nada de «sube desde 0»). Un periodo en curso se compara con los mismos días del otro periodo.
- **Errores**: el servidor devuelve `{ error }` legible, el adaptador lo lanza y el núcleo lo enseña con la opción de enviarlo al Equipo de Datos.

## 4. Permisos

| Nivel | Ve | Brisi avisa si pide |
|---|---|---|
| `ALL` (Dirección) | Todo | — |
| `OFFICE` (Responsable de oficina) | Su oficina y sus agentes | Comparar oficinas, otra oficina, agentes de otra oficina |
| `AGENT` (Agente) | Sus cifras | Rankings, oficinas, otros agentes |

El servidor es la barrera: `effectiveScope_()` recorta la petición o la rechaza con `FORBIDDEN` (o `UNKNOWN_AGENT`). Es a prueba de fallos: un nivel desconocido, un usuario `OFFICE` sin oficina válida o un `AGENT` sin código de agente válido reciben `NO_ACCESS`, nunca un ámbito mayor; `DEFAULT_LEVEL` solo puede ser `NONE` o `ALL`. Los parámetros del navegador pasan por `cleanParams_()` (tipos, tamaños, fechas y meses válidos) antes de usarse. `getBootstrap()` da al navegador solo
los **nombres** de todos los agentes y oficinas (sin cifras), para que Brisi reconozca «visitas de Lucía» y avise en vez de devolver por error las cifras propias.

## 5. Escalado al Equipo de Datos

1. «No es esto» o un error → botón «Enviar la pregunta al Equipo de Datos».
2. Tarjeta en el chat: qué se va a enviar, con un comentario opcional.
3. `sendBrisiReport` (servidor): usuario de la sesión de Google, destinatario fijo, texto recortado y escapado, límites por usuario por hora y por día y uno diario para toda la app, copia al usuario y Reply-To a él. El correo separa lo que comprobó el servidor (usuario, nivel, alcance) de lo que contó el navegador (pregunta, respuesta, historial), y los enlaces del texto del navegador se desactivan (`hxxps://`, `ejemplo[.]com`) para que no se puedan pulsar.
4. Si falla: borrador de Gmail en texto plano con el mismo contenido (recortado para caber en la URL).

## 6. Datos y caché

- `Data.gs` lee las tres pestañas de la hoja una vez y guarda el resultado en `CacheService` en trozos de 90 KB (el límite es 100 KB por clave), durante 6 horas como máximo. Solo una ejecución lee la hoja a la vez (bloqueo del script); las demás esperan y toman la copia.
- `clearDataCache()` la vacía (para un activador tras actualizar la hoja).
- Con `DATA_SOURCE: 'sample'` usa `SampleData.gs`: un generador determinista (6 oficinas, 30 agentes, el año actual y los 3 anteriores, una fila por agente y día laborable, sin actividad los domingos, el 1 de enero ni el 25 de diciembre, 29 de febrero solo en años bisiestos). Con `SHIFT_SAMPLE_TO_CURRENT_YEAR` los años siguen a la fecha de hoy, así que «el año pasado» y «hace dos años» siempre existen, también el 1 de enero. `tools/generate-sample-data.mjs` escribe los mismos datos en `data/sample/*.csv` (2023–2026) para importarlos a una hoja y para las pruebas.

## 7. Mascota

Un solo trazo SVG: 1 punto + 6 curvas Bézier cúbicas (38 números). Es una B caligráfica: asta, arco superior, seno de arriba, cintura y seno de abajo; la última curva, la floritura que cruza por debajo, hace de brazo.
`Mascot()` interpola un estado numérico (puntos, inclinación, escala, párpados, cejas, pupilas, bombilla) en cada fotograma con `requestAnimationFrame`,
solo mientras se ve. Las posturas (`MP`) mueven los tres últimos puntos. La mirada sigue al cursor y respeta `prefers-reduced-motion`.

## 8. Pruebas

`node tests/run.mjs` ejecuta el código real en contextos `vm` de Node, con los servicios de Google simulados (`tools/gas-shim.js`) y, cuando hace falta, un «hoy» falso:

- **Servidor**: cada cifra contra un recálculo independiente desde los CSV, periodos, ratios (y `null` cuando no se pueden calcular), ranking, evolución; los tres niveles de acceso y las reglas a prueba de fallos (nivel desconocido, oficina o agente ausente o erróneo, claves heredadas como `constructor`); la limpieza de las peticiones; el correo (escapado, recorte, asunto en una línea, códigos de error, cupo devuelto si falla el envío); los datos sintéticos el 1 de enero, el 2 de marzo y el 29 de febrero.
- **App anfitriona**: cambio de idioma, textos de error, y el botón «Ir a» conservando el periodo, la persona y la oficina de la respuesta (e ignorando lo que el usuario no puede ver).
- **Periodos**: decenas de preguntas en fechas difíciles (1 y 5 de enero, 2 de marzo, 29 de febrero, un lunes, un domingo).
- **Asistente**: una batería de regresión (`tests/cases.mjs`) de pregunta → decisión esperada para los tres niveles de usuario, en inglés y español, con faltas, jerga, conversaciones encadenadas, charla, permisos y preguntas de ayuda.
- **Escaparate**: cada ejemplo y capacidad que anuncia Brisi se ejecuta contra el servidor en esas fechas difíciles y tiene que dar una respuesta distinta de cero.

## 9. Aprendizaje nocturno (opcional, no activado)

`BrisiLearn.gs` está apagado (`LEARN_ENABLED: false`) y no hay ninguna clave conectada, ni aquí ni en la demo. Si se activa:

```
navegador: «No estoy seguro» / «No es esto»
  └─ logBrisiMiss()   rechaza al usuario de la demo · topes por usuario hora/día · anonimiza (nombres, códigos, números largos) · hash con sal del usuario
       └─ hoja LEARN_SHEET_ID, pestaña «Brisi misses» (se guarda LEARN_KEEP_DAYS)
activador (03:00) ── nightlyLearn()          a mano solo el propietario o ADMINS
  ├─ como mucho LEARN_MAX_QUESTIONS, como mucho 5 por persona
  ├─ una petición a la API de Claude (sin herramientas, salida estructurada; un reintento ante error de red / 429 / 5xx)
  ├─ validateProposal_()   automática solo si añade una palabra desconocida, con confianza suficiente y vista LEARN_AUTO_MIN_SIGHTINGS veces
  └─ pestaña «Brisi learned» (auto · review · approved · off) ── getBootstrap().learned ── navegador (lo vuelve a validar)
```

El modelo de seguridad completo y la puesta en marcha están en [APRENDIZAJE.md](APRENDIZAJE.md).
