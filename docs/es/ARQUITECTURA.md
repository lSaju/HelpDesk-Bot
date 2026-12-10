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
ask(q)
 ├─ «qué sabes hacer»                    → capacidades + ejemplos
 ├─ adaptador.figure()  ← plan(it, ctx)  → ranking / comparativa / evolución / mejor mes / agente u oficina
 ├─ runMetric()                          → métrica registrada (rx) + periodo + guard → fetch → respuesta
 │                                         seguimiento: «¿y en octubre?» reutiliza la métrica anterior
 └─ search() en la base de ayuda         → ficha + «también te puede interesar» + «¿Es lo que buscabas?»
                                           sin confianza suficiente → alternativas / reformular / escalar
```

`plan()` es una función pura: recibe la intención y el contexto anterior y devuelve `null`, `{ deny }` o el plan (modo, métrica, entidades, orden, top N).
Por eso se prueba en Node sin navegador ni servidor.

### Puntuación del buscador (`search()`)

Para cada ficha se comparan la pregunta y sus frases (título + `terms`):

| Coincidencia | Puntos |
|---|---|
| La pregunta es exactamente la frase | 8 + 2 × palabras (11 + … si es literal) |
| La frase aparece dentro de la pregunta | 3 + 2 × palabras |
| Todas las palabras de la frase están en la pregunta | 2,5 + 2 × palabras |
| Coincidencia parcial | proporcional |

La mejor frase cuenta entera y las tres siguientes al 25 %. Después se ajusta:

- **Cobertura con idf**: qué parte de las palabras de la pregunta (ponderadas por rareza) cubre la ficha. Suma hasta 3 puntos.
- **Contexto**: ×1,2 si la ficha es de la pantalla abierta; ×0,9 las generales si la pregunta no es de tipo qué/cómo/dónde.

Por debajo de 2,5 puntos, o con poca cobertura en una pregunta que no es de ayuda, Brisi no responde a ciegas.

## 3. Cifras (navegador → Apps Script)

```
adaptador: metric.fetch(scope, api)
  └─ api.run('getSummary', { year, months, from, to [, agent | office] })   memoria de 10 min + petición en curso compartida
       └─ Code.gs api_() → requireUser_() → effectiveScope_() → loadData_() → Metrics.gs → { totals, totals_ly }
```

- **Periodos** (`period()` del núcleo): sin periodo = del 1 de enero a hoy. Entiende hoy, ayer, esta semana, la semana pasada, últimos N días, este mes, mes pasado, meses por nombre, «de X a Y», años y «año pasado», en los dos idiomas.
- **Servidor** (`periodRange_()`): nunca pasa de hoy; con meses sueltos solo suman esos meses; el año anterior son las mismas fechas un año antes.
- **Errores**: el servidor devuelve `{ error }` legible, el adaptador lo lanza y el núcleo lo enseña con la opción de enviarlo al Equipo de Datos.

## 4. Permisos

| Nivel | Ve | Brisi avisa si pide |
|---|---|---|
| `ALL` (Dirección) | Todo | — |
| `OFFICE` (Responsable de oficina) | Su oficina y sus agentes | Comparar oficinas, otra oficina, agentes de otra oficina |
| `AGENT` (Agente) | Sus cifras | Rankings, oficinas, otros agentes |

El servidor es la barrera: `effectiveScope_()` recorta la petición o la rechaza con `FORBIDDEN`. `getBootstrap()` da al navegador solo
los **nombres** de todos los agentes y oficinas (sin cifras), para que Brisi reconozca «visitas de Lucía» y avise en vez de devolver por error las cifras propias.

## 5. Escalado al Equipo de Datos

1. «No es esto» o un error → botón «Enviar la pregunta al Equipo de Datos».
2. Tarjeta en el chat: qué se va a enviar, con un comentario opcional.
3. `sendBrisiReport` (servidor): usuario de la sesión de Google, destinatario fijo, texto recortado y escapado, como máximo 10 envíos por hora, copia al usuario y Reply-To a él.
4. Si falla: borrador de Gmail en texto plano con el mismo contenido (recortado para caber en la URL).

## 6. Datos y caché

- `Data.gs` lee las tres pestañas de la hoja una vez y guarda el resultado en `CacheService` en trozos de 90 KB (el límite es 100 KB por clave), con un máximo de 6 horas.
- `clearDataCache()` la vacía (para un activador tras actualizar la hoja).
- Con `DATA_SOURCE: 'sample'` usa `SampleData.gs`, desplazado al año actual para que la demo siempre tenga «este año».

## 7. Mascota

Un solo trazo SVG: 1 punto + 6 curvas Bézier cúbicas (38 números). Es una B caligráfica: asta, arco superior, seno de arriba, cintura y seno de abajo; la última curva, la floritura que cruza por debajo, hace de brazo.
`Mascot()` interpola un estado numérico (puntos, inclinación, escala, párpados, cejas, pupilas, bombilla) en cada fotograma con `requestAnimationFrame`,
solo mientras se ve. Las posturas (`MP`) mueven los tres últimos puntos. La mirada sigue al cursor y respeta `prefers-reduced-motion`.

## 8. Pruebas

`node tests/run.mjs` ejecuta el código real en contextos `vm` de Node, con los servicios de Google simulados (`tools/gas-shim.js`):

- **Servidor**: cada cifra contra un recálculo independiente desde los CSV, periodos, ratios, ranking, evolución, los tres niveles de acceso y el correo (escapado, recorte y límite).
- **Asistente**: más de 50 preguntas reales con faltas, jerga, chat y periodos, comprobando la métrica, el periodo, el modo avanzado, la ficha de ayuda y los avisos de permisos.
