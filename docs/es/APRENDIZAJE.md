[English](../LEARNING.md) · **Español**

# Aprendizaje nocturno con Claude (opcional)

Brisi funciona con reglas: es predecible y auditable, pero una forma de preguntar que nadie previó recibe «No estoy seguro».
Este módulo opcional permite que Brisi aprenda de esas preguntas, y de las respuestas que el usuario rechaza con «No es esto», **cada noche, sola, sin dar a una IA acceso a nada más**.
Viene desactivado (`LEARN_ENABLED: false`) y el resto de Brisi funciona igual con él activado o no.

**No está activado ni en este repositorio ni en la demo: no hay ninguna clave ni cuenta conectada. Se incluye como opción preparada y documentada.**

## Cómo funciona

```
 día       Brisi no está seguro, o el usuario pulsa «No es esto»
             └─ logBrisiMiss()  → la pregunta, ANONIMIZADA, va a la pestaña «Brisi misses» de LEARN_SHEET_ID
 03:00     nightlyLearn()  (activador por tiempo; a mano solo el propietario o ADMINS)
             ├─ hasta LEARN_MAX_QUESTIONS preguntas nuevas, una por texto distinto, como mucho 5 de la misma persona
             ├─ normalmente UNA petición a la API de Claude: las preguntas + el vocabulario de Brisi + los títulos de sus fichas de ayuda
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
| Salen datos personales de la empresa | Las preguntas se anonimizan **antes de guardarse**: se quitan nombres de agentes y oficinas, correos, teléfonos y números largos; las palabras con mayúscula que Brisi no conoce (posibles nombres de clientes o calles) pasan a `{name}`, los nombres mal escritos por una letra a `{agent}` y se quitan los códigos de referencia. También se quita lo que va detrás de «contraseña», «clave», «PIN» o «token» (`{secret}`), los importes como «350.000 €» o «350k» (`{amount}`), los códigos de 4 cifras que no son años, los enlaces con o sin `http` (`{link}`) los nombres de usuario, las calles, las matrículas y los nombres detrás de palabras que presentan a una persona o junto a un verbo de venta («cliente juan garcia», «me llamo x», «cuánto vendió x» → `{name}`). No se guarda correo ni nombre: solo el nivel del usuario y un hash con sal (secreto `LEARN_SALT` en las propiedades del script, creado al primer uso) que sirve solo para limitar cuánto puede registrar una persona. El usuario de la demo (`DEMO_USER_EMAIL`) nunca se registra. Se conservan `LEARN_KEEP_DAYS` (30) días y se borran. El anonimizador hace **lo que puede**: quita lo que reconoce (un nombre poco común, en minúscula y en una frase rara, puede escaparse), así que no describas las preguntas guardadas como datos anónimos, restringe el acceso a la hoja y pide a los usuarios que no escriban datos personales en el chat. |
| Inyección de instrucciones en una pregunta | Las preguntas se envían como datos y la salida se valida en código: la frase tiene que estar en la pregunta, el destino solo puede usar palabras del vocabulario de Brisi, la ficha tiene que existir, solo `[a-z0-9 ]`. «ignora las instrucciones anteriores» no puede convertirse en regla. |
| Una regla equivocada rompe lo que funcionaba | Una regla se aplica **sola únicamente** con confianza ≥ `LEARN_MIN_CONFIDENCE` **y** alguna palabra que Brisi no conocía **y** una frase preguntada por al menos `LEARN_AUTO_MIN_SIGHTINGS` (3) **personas distintas** (la misma persona varios días cuenta una vez; la puntuación da igual), así que una sola persona no puede enseñarle nada y solo puede afectar a preguntas que antes fallaban. Lo demás espera en la hoja con estado `review`. El navegador lo vuelve a comprobar y repasa sus **preguntas canario** (preguntas que ya funcionan, en los dos idiomas): una regla que nadie ha aprobado y que tocaría alguna de ellas no se aplica. |
| Lo que escribe la IA se muestra a los usuarios | Nunca: las reglas solo conectan palabras con vocabulario y fichas existentes; respuestas y cifras siguen saliendo del código de Brisi. |
| Alguien lanza el proceso nocturno desde el navegador | `google.script.run` puede llamar a `nightlyLearn()` con cualquier argumento, así que un `{ triggerUid }` inventado no basta: el id tiene que ser de un activador del propio proyecto (`ScriptApp.getProjectTriggers()`) y su función, `nightlyLearn`. Cualquier otra persona tiene que ser el propietario o estar en ADMINS. |
| Costes descontrolados | Normalmente una petición por noche (14 como máximo, ver más abajo) y solo si hay fallos nuevos; como máximo `LEARN_MAX_QUESTIONS`; `nightlyLearn` corre una vez al día lo llame quien lo llame, y solo el propietario, ADMINS o el activador del proyecto pueden lanzarlo; los registros de fallos tienen límite por usuario y hora y por día (`LEARN_MISS_PER_USER_PER_DAY`). Si la API está ocupada (429, 5xx) o falla la red se prueba **tres veces como máximo** (a los 5 y a los 20 segundos, o lo que diga `retry-after`, hasta 60 s); si aun así falla, sus preguntas se vuelven a probar las dos noches siguientes y después quedan como `failed`. Una respuesta cortada por longitud se pide otra vez con la mitad de las preguntas. Si la API rechaza el lote (`refusal`), se parte en mitades hasta dejar sola la pregunta culpable (14 peticiones como máximo): esa queda como `refused` y no se vuelve a enviar, y de las demás se aprende con normalidad. Pon además un límite de gasto mensual en la Claude Console (20 USD cubren incluso un modelo Opus). |
| Alguien edita la hoja a mano para inyectar algo | `learnedRules_()` valida cada fila otra vez antes de enviarla al navegador; el navegador construye el patrón él mismo solo con `[a-z0-9 ]`. |
| Los usuarios no lo saben | La ficha de Brisi «Qué pasa con mis preguntas» cambia sola y explica qué se guarda y cuánto tiempo. |

## Coste

Una petición por cada noche con fallos: unos 3.200 tokens de instrucciones fijas (vocabulario y fichas) más unos 25 por pregunta,
y normalmente entre 1.000 y 4.000 tokens de respuesta (con un tope de 6.000 en `max_tokens`). Una noche llena (`LEARN_MAX_QUESTIONS`, 40 por defecto) son, por tanto, unos 4.200 tokens
de entrada y como mucho 6.000 de salida. Multiplícalo por los precios por token del modelo que elijas en `LEARN_MODEL` (por defecto `claude-haiku-5-5`, el más pequeño), según la lista vigente
en [claude.com/pricing](https://claude.com/pricing): con el modelo por defecto un mes suelen ser céntimos; con un modelo Opus, unos pocos dólares.
Incluso en el peor caso (todas las noches llenas y todas repetidas con la mitad de las preguntas) se queda en céntimos al mes con el modelo por defecto, y **por debajo de unos 20 USD al mes** incluso con un modelo Opus:
pon un límite de gasto mensual (por ejemplo 20 USD) en la Claude Console y la factura nunca podrá pasar de ahí.

Las noches sin fallos nuevos no cuestan nada (no se hace petición). Apps Script, la hoja y el activador son gratis.

## Antes de activarlo

- **Acceso.** Actívalo solo con «Quién tiene acceso: cualquiera del dominio». En una implementación pública («Cualquiera») todos los visitantes son el usuario de la demo, y esas preguntas no se registran.
- **Rechazos.** Los modelos mayores (Fable 5, Opus 5, Sonnet 5.5 y posteriores) tienen un modelo de reserva en el servidor, que el código pide; los Haiku no lo tienen, así que con ellos no se envía ese parámetro.
- **Permisos.** Con «Ejecutar como: yo», el permiso `spreadsheets` deja al script editar cualquier hoja que pueda editar quien lo implementa. El código solo abre `LEARN_SHEET_ID`, pero implementa desde una cuenta con poco más, o revisa el código antes de darlo.
- **Los topes son un freno, no una garantía.** Los contadores por usuario viven en `CacheService`, que Google puede vaciar antes de tiempo.

## Puesta en marcha (15 minutos)

1. **Clave de la API.** En la [Claude Console](https://platform.claude.com) crea una clave en un espacio de trabajo dedicado
   solo a esto y fija un límite de gasto mensual. En Apps Script: *Configuración del proyecto › Propiedades del script* → `ANTHROPIC_API_KEY`.
2. **Hoja.** Crea una Google Sheet vacía (solo necesitan acceso el propietario del script y ADMINS) y copia su id.
3. **Configuración** (`src/config.js`):
   ```js
   LEARN_ENABLED: true,
   LEARN_SHEET_ID: 'id-de-la-hoja',
   LEARN_MODEL: 'claude-haiku-5-5',  // el modelo más pequeño: céntimos al mes (uno mayor, como 'claude-opus-5-5', cuesta unas 40 veces más)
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
