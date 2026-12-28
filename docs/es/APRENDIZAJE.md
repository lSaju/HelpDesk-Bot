[English](../LEARNING.md) · **Español**

# Aprendizaje nocturno con Claude (opcional)

Brisi funciona con reglas: es predecible y auditable, pero una forma de preguntar que nadie previó recibe «No estoy seguro».
Este módulo opcional permite que Brisi aprenda de esas preguntas **cada noche, sola, sin dar a una IA acceso a nada más**.
Viene desactivado (`LEARN_ENABLED: false`) y el resto de Brisi funciona igual con él activado o no.

**No está activado ni en este repositorio ni en la demo: no hay ninguna clave ni cuenta conectada. Se incluye como opción preparada y documentada.**

## Cómo funciona

```
 día       Brisi no está seguro, o el usuario pulsa «No es esto»
             └─ logBrisiMiss()  → la pregunta, ANONIMIZADA, va a la pestaña «Brisi misses» de LEARN_SHEET_ID
 03:00     nightlyLearn()  (activador por tiempo)
             ├─ hasta LEARN_MAX_QUESTIONS preguntas nuevas, una por texto distinto
             ├─ UNA petición a la API de Claude: las preguntas + el vocabulario de Brisi + los títulos de sus fichas de ayuda
             ├─ respuesta con forma JSON fija (salidas estructuradas): rewrite / kb_term / none
             ├─ validateProposal_()  comprueba cada propuesta en código  → pestaña «Brisi learned» (auto · review)
             └─ resumen por correo a ADMINS (aprendido, pendiente de revisar, rechazado, tokens usados)
 mañana    getBootstrap().learned → el navegador añade las reglas a Brisi (VNLU.extend, términos de las fichas)
```

Lo que Brisi puede aprender, y nada más:

| Tipo | Ejemplo | Efecto |
|---|---|---|
| `rewrite` | «pisos colocados» → «cierres» · «deals we nailed» → «closings» | La frase se lee como palabras que Brisi ya entiende |
| `kb_term` | «papeleo de alta» → ficha `proc_listing` | Otro nombre para una ficha de ayuda que ya existe |
| `none` | el tiempo, previsiones, causas, preguntas ambiguas | No se guarda nada |

## Modelo de seguridad

| Riesgo | Cómo se resuelve |
|---|---|
| La IA accede a datos o sistemas | **No tiene herramientas ni acceso**: recibe un texto y devuelve un JSON. Cifras, hojas, usuarios y correo se quedan en Apps Script. |
| Se filtra la clave de la API | Propiedad del script `ANTHROPIC_API_KEY`: nunca en el código, en git, en `config.js` ni en el navegador. Las llamadas salientes se limitan con `urlFetchWhitelist` (abajo). |
| Salen datos personales de la empresa | Las preguntas se anonimizan **antes de guardarse**: se quitan nombres de agentes y oficinas, correos, teléfonos y números largos; no se guarda correo ni nombre, solo el nivel del usuario. Se conservan `LEARN_KEEP_DAYS` (30) días y se borran. |
| Inyección de instrucciones en una pregunta | Las preguntas se envían como datos y la salida se valida en código: la frase tiene que estar en la pregunta, el destino solo puede usar palabras del vocabulario de Brisi, la ficha tiene que existir, solo `[a-z0-9 ]`. «ignora las instrucciones anteriores» no puede convertirse en regla. |
| Una regla equivocada rompe lo que funcionaba | Una regla se aplica **sola únicamente** con confianza ≥ `LEARN_MIN_CONFIDENCE` **y** alguna palabra que Brisi no conocía, así que solo puede afectar a preguntas que antes fallaban. Lo demás espera en la hoja con estado `review`. El navegador lo vuelve a comprobar. |
| Lo que escribe la IA se muestra a los usuarios | Nunca: las reglas solo conectan palabras con vocabulario y fichas existentes; respuestas y cifras siguen saliendo del código de Brisi. |
| Costes descontrolados | Una petición por noche y solo si hay fallos nuevos; como máximo `LEARN_MAX_QUESTIONS`; `nightlyLearn` corre una vez al día lo llame quien lo llame, y solo el propietario, ADMINS o el activador pueden lanzarlo; los registros de fallos tienen límite por usuario. Pon además un límite de gasto mensual en la Claude Console. |
| Alguien edita la hoja a mano para inyectar algo | `learnedRules_()` valida cada fila otra vez antes de enviarla al navegador; el navegador construye el patrón él mismo solo con `[a-z0-9 ]`. |
| Los usuarios no lo saben | La ficha de Brisi «Qué pasa con mis preguntas» cambia sola y explica qué se guarda y cuánto tiempo. |

## Coste

Una petición por cada noche con fallos: unos 3.200 tokens de instrucciones fijas (vocabulario y fichas) más unos 25 por pregunta,
y hasta unos 4.000 tokens de respuesta.

| `LEARN_MODEL` | Noche con 40 preguntas | Mes (todas las noches llenas) |
|---|---|---|
| `claude-opus-5-5` (por defecto) | unos 0,10 USD | unos 3 USD como máximo |
| `claude-haiku-5-5` | unos 0,003 USD | menos de 0,10 USD |

Las noches sin fallos nuevos no cuestan nada (no se hace petición). Apps Script, la hoja y el activador son gratis.

## Puesta en marcha (15 minutos)

1. **Clave de la API.** En la [Claude Console](https://platform.claude.com) crea una clave en un espacio de trabajo dedicado
   solo a esto y fija un límite de gasto mensual. En Apps Script: *Configuración del proyecto › Propiedades del script* → `ANTHROPIC_API_KEY`.
2. **Hoja.** Crea una Google Sheet vacía (solo necesitan acceso el propietario del script y ADMINS) y copia su id.
3. **Configuración** (`src/config.js`):
   ```js
   LEARN_ENABLED: true,
   LEARN_SHEET_ID: 'id-de-la-hoja',
   LEARN_MODEL: 'claude-opus-5-5',   // o 'claude-haiku-5-5' para el coste mínimo
   ADMINS: ['datos@tu-empresa.example'],   // reciben el resumen de la mañana y pueden lanzar nightlyLearn a mano
   ```
4. **Permisos** en `src/appsscript.json` (el manifiesto por defecto es de solo lectura a propósito): añade
   `https://www.googleapis.com/auth/spreadsheets`, `https://www.googleapis.com/auth/script.external_request` y
   `https://www.googleapis.com/auth/script.scriptapp`, y limita las llamadas salientes a la API de Claude:
   ```json
   "urlFetchWhitelist": ["https://api.anthropic.com/"]
   ```
5. Sube el código (`clasp push`), ejecuta una vez `installLearnTrigger` desde el editor y acepta los permisos.
6. Opcional: ejecuta `nightlyLearn` desde el editor para ver una primera pasada (corre una vez al día).

## En el día a día

- El correo de la mañana dice qué se ha aprendido y qué espera revisión. En la pestaña **Brisi learned**, cambia `status` a
  `approved` para aceptar una propuesta, o a `off` para desactivar cualquier regla. Los cambios llegan a los usuarios en menos de 6 horas (caché).
- Para pararlo todo: `LEARN_ENABLED: false`. Las reglas dejan de aplicarse al momento; la hoja queda como registro.
- Las pruebas (`node tests/run.mjs`, sección 5) comprueban el anonimizador, cada rechazo del filtro, una noche completa contra
  una API simulada (incluidas negativas y respuestas rotas) y que una frase aprendida se entiende en el navegador.
