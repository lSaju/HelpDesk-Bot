**English** · [Español](es/ARQUITECTURA.md)

# Brisi's architecture

Brisi answers from three sources, in this order: the adapter's **advanced answers**, registered **figures** and the **help knowledge base**.
If nothing matches with enough confidence, it says so and offers alternatives or escalating the question.

## 1. Understanding the question (browser)

```
question
  │  intentOf()          protects dates ("3/10" → token), norm(): lower case, no accents, no punctuation
  │  BrisiNlu.canon()    1. repeated letters ("sooooo", "cuantoooos")    2. abbreviations ("pls", "q", "xq", "nº", "xfa")
  │                      3. colloquialisms ("facturao" → "facturado")    4. glued words ("howmany", "cuantasvisitas")
  │                      5. typos: phonetic key + Levenshtein against the domain vocabulary
  │                         (known proper names are left alone: isProper)
  │                      6. synonyms and set phrases → the word the metrics understand
  ▼
  { n: canonical text, what, how, where, data, hello, caps, thanks, bye }
```

**Two languages.** Each language (English and Spanish) has its own normalisation tables: abbreviations, colloquialisms, glued words, synonyms and domain vocabulary.
A question is normalised and matched against both, so it can be asked in either language regardless of the UI language. The answer is always rendered in the **UI language**, chosen with the EN/ES switch in the app header
(English by default, `DEFAULT_LANG` in the configuration, remembered in the browser).

**Typo correction** (`correct()`): a known word is left alone. Otherwise it tries:
1. a transposition of two letters ("cpatacion" → "captacion");
2. the same phonetic key (for Spanish: b=v, c/z=s before e/i, silent h, ll=y, qu=k, g=j before e/i, double letters);
3. Levenshtein distance on the phonetic key (1 error, 2 if the word is long), preferring words with the same beginning.

Short words are only corrected if they sound exactly the same, so that "hacer" doesn't become "ayer".

## 2. Choosing the answer

```
ask(q)
 ├─ "what can you do"                    → capabilities + examples
 ├─ adapter.figure()  ← plan(it, ctx)    → ranking / comparison / trend / best month / agent or office
 ├─ runMetric()                          → registered metric (rx) + period + guard → fetch → answer
 │                                         follow-up: "and in October?" reuses the previous metric
 └─ search() in the knowledge base       → article + "you may also be interested in" + "Is this what you were looking for?"
                                           not confident enough → alternatives / rephrase / escalate
```

`plan()` is a pure function: it takes the intent and the previous context and returns `null`, `{ deny }` or the plan (mode, metric, entities, order, top N).
That is why it can be tested in Node without a browser or a server.

### Search scoring (`search()`)

For each article, the question is compared with its phrases (title + `terms`):

| Match | Points |
|---|---|
| The question is exactly the phrase | 8 + 2 × words (11 + … if literal) |
| The phrase appears inside the question | 3 + 2 × words |
| All the words of the phrase are in the question | 2.5 + 2 × words |
| Partial match | proportional |

The best phrase counts in full and the next three at 25 %. Then it is adjusted:

- **Coverage with idf**: how much of the question's words (weighted by rarity) the article covers. Adds up to 3 points.
- **Context**: ×1.2 if the article belongs to the screen currently open; ×0.9 for general articles if the question isn't a what/how/where question.

Below 2.5 points, or with low coverage on a question that isn't a help question, Brisi doesn't answer blindly.

## 3. Figures (browser → Apps Script)

```
adapter: metric.fetch(scope, api)
  └─ api.run('getSummary', { year, months, from, to [, agent | office] })   10-minute memory + shared in-flight request
       └─ Code.gs api_() → requireUser_() → effectiveScope_() → loadData_() → Metrics.gs → { totals, totals_ly }
```

- **Periods** (the core's `period()`): no period = from 1 January to today. It understands today, yesterday, this week, last week, last N days, this month, last month, months by name, "from X to Y", years and "last year", in both languages.
- **Server** (`periodRange_()`): never goes past today; with individual months only those months are added up; the previous year is the same dates one year earlier.
- **Errors**: the server returns a readable `{ error }`, the adapter throws it and the core shows it with the option to send it to the Analytics Team.

## 4. Permissions

| Level | Sees | Brisi warns if they ask for |
|---|---|---|
| `ALL` (Management) | Everything | — |
| `OFFICE` (Office manager) | Their office and its agents | Comparing offices, another office, agents from another office |
| `AGENT` (Agent) | Their own figures | Rankings, offices, other agents |

The server is the barrier: `effectiveScope_()` trims the request or rejects it with `FORBIDDEN`. `getBootstrap()` gives the browser only
the **names** of all agents and offices (no figures), so that Brisi recognises "Lucía's visits" and warns, instead of mistakenly returning the user's own figures.

## 5. Escalation to the Analytics Team

1. "Not this" or an error → "Send the question to the Analytics Team" button.
2. A card in the chat: what is going to be sent, with an optional comment.
3. `sendBrisiReport` (server): user from the Google session, fixed recipient, trimmed and escaped text, at most 10 sends per hour, copy to the user and Reply-To set to them.
4. If it fails: a plain-text Gmail draft with the same content (trimmed to fit in the URL).

## 6. Data and cache

- `Data.gs` reads the sheet's three tabs once and stores the result in `CacheService` in 90 KB chunks (the limit is 100 KB per key), for at most 6 hours.
- `clearDataCache()` empties it (for a trigger after the sheet is updated).
- With `DATA_SOURCE: 'sample'` it uses `SampleData.gs`, shifted to the current year so the demo always has "this year".

## 7. Mascot

A single SVG stroke: 1 point + 6 cubic Bézier curves (38 numbers). It is a calligraphic "B": stem, top arch, upper bowl, waist and lower bowl; the last curve, the flourish that crosses underneath, acts as the arm.
`Mascot()` interpolates a numeric state (points, tilt, scale, eyelids, eyebrows, pupils, light bulb) on every frame with `requestAnimationFrame`,
only while it is visible. The poses (`MP`) move the last three points. The gaze follows the cursor and it respects `prefers-reduced-motion`.

## 8. Tests

`node tests/run.mjs` runs the real code in Node `vm` contexts, with the Google services mocked (`tools/gas-shim.js`):

- **Server**: every figure against an independent recalculation from the CSVs, periods, ratios, ranking, trend, the three access levels and email (escaping, trimming and limit).
- **Assistant**: more than 50 real questions with typos, slang, chat abbreviations and periods, checking the metric, the period, the advanced mode, the help article and the permission warnings.
