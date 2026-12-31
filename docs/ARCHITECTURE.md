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
ask(q) → decide(q, context)                      pure: no screen, no server (tested in Node with hundreds of questions)
 ├─ small talk ("hi", "thanks", "are you a robot?", "ok", "jaja")      → a short friendly answer, no escalation offer
 ├─ "what can you do" / "help"                                          → capabilities + examples for this user's level
 ├─ adapter.plan(intent, context)                                       → { type: 'figure', mode, metric, people/offices, period… }
 │    modes: one · overview (key figures) · rank (top / bottom) · vs (people or offices) · pvs (two periods) · trend · best month
 │           · multi (several figures) · share (part of the total) · avg (per agent / per office) · record (best period ever)
 │    follow-ups: "and in October?", "and Hugo?", "and by office?" inherit what they do not say from the context
 │    { type: 'deny' } (permissions) · { type: 'future' } (a period that has not started) · null (it is a help question)
 └─ search() in the knowledge base               → article + "you may also be interested in" + "Is this what you were looking for?"
                                                   not confident enough → alternatives / rephrase / escalate
ask() then runs the decision: adapter.execute() calls the server and renders it with api.figureAnswer().
```

`plan()` sends to the knowledge base anything that is a help question even if it names a figure: "how is it calculated",
"where is it", "what does it mean / what counts as", "how do I…", forecasts, fixing data. "What is conversion?" is a definition;
"what is our conversion?", "what is the conversion this year?" and "what is Lucía's conversion?" are figures.

The **context** of each answer (figure, period, people, mode, order, top N) is kept for the next question. A short message
("in March?", "Hugo?") or one that starts with "and…", "what about…", "y…" inherits it; a complete new question starts from scratch.
After a help article about a figure, "and in March?" asks for that figure.

### Search scoring (`search()`)

For each article, the question is compared with its phrases (title + `terms`):

| Match | Points |
|---|---|
| The question is literally one of the phrases | 16 + 2 × words |
| The question has the same words as the phrase | 8 + 2 × words (11 + … if literal) |
| The phrase appears inside the question | 3 + 2 × words |
| All the words of the phrase are in the question | 2.5 + 2 × words |
| Partial match | proportional |

The best phrase counts in full and the next three at 25 %. Then it is adjusted:

- **Coverage with idf**: how much of the question's words (weighted by rarity) the article covers. Adds up to 3 points.
- **Context**: ×1.2 if the article belongs to the screen currently open; ×0.9 for general articles if the question isn't a what/how/where/how-to question.

Below 2.5 points, or with low coverage on a question that isn't a help question, Brisi doesn't answer blindly.

## 3. Figures (browser → Apps Script)

```
adapter: metric.fetch(scope, api)
  └─ api.run('getSummary', { year, months, from, to [, agent | office] })   10-minute memory + shared in-flight request
       └─ Code.gs api_() → requireUser_() → effectiveScope_() → loadData_() → Metrics.gs → { totals, totals_ly }
```

- **Periods** (the core's `period()`): no period = from 1 January to today (in the first two weeks of January, a question with no period, and the screens, use last year and say so). It understands today, yesterday, this/last week, weekends, last N days/weeks/months/years, "N weeks ago", this/last month, months by name and lists of months, "from November to February" (crossing the year), quarters (Q1–Q4, T1–T4, "third quarter", "last quarter"), halves, seasons, "since March", "until June", dates (15/03, 15/03/2025, 2025-03-15, "15 March", "between 1/3 and 15/3"), years, "last year" and "the year before last", in both languages. Months can be left out ("last year excluding August", "2025 without Q3"): the adapter takes those words out of the question and removes the months from every period of the answer (`planMonths()`). A month or date without a year is the most recent one that has already started. A period that has not started yet comes back with `future: true` (Brisi says there are no figures yet); a period word it does not understand, with `unknown: true` (Brisi says so). Impossible dates (31/4, 29/2 in a non-leap year) are not understood rather than moved to another day.
- **Server** (`periodRange_()`): never goes past today; with individual months only those months are added up; the previous year is the same dates one year earlier, except for periods of 7 days or fewer, which go back 364 days so the weekdays line up; before the first year with data the comparison is `null` (no "up from 0"). A period still in progress is compared with the same number of days of the other period.
- **Errors**: the server returns a readable `{ error }`, the adapter throws it and the core shows it with the option to send it to the Analytics Team.

## 4. Permissions

| Level | Sees | Brisi warns if they ask for |
|---|---|---|
| `ALL` (Management) | Everything | — |
| `OFFICE` (Office manager) | Their office and its agents | Comparing offices, another office, agents from another office |
| `AGENT` (Agent) | Their own figures | Rankings, offices, other agents |

The server is the barrier: `effectiveScope_()` trims the request or rejects it with `FORBIDDEN` (or `UNKNOWN_AGENT`). It is fail-closed: an unknown level, an `OFFICE` user without a valid office or an `AGENT` without a valid agent id get `NO_ACCESS`, never a wider scope; `DEFAULT_LEVEL` can only be `NONE` or `ALL`. Browser parameters go through `cleanParams_()` (types, sizes, valid dates and months) before use. `getBootstrap()` gives the browser only
the **names** of all agents and offices (no figures), so that Brisi recognises "Lucía's visits" and warns, instead of mistakenly returning the user's own figures.

## 5. Escalation to the Analytics Team

1. "Not this" or an error → "Send the question to the Analytics Team" button.
2. A card in the chat: what is going to be sent, with an optional comment.
3. `sendBrisiReport` (server): user from the Google session, fixed recipient, trimmed and escaped text, per-user hourly and daily limits and an app-wide daily one, copy to the user and Reply-To set to them. The e-mail keeps apart what the server checked (user, level, scope) and what the browser reported (question, answer, history), and links in the browser text are defanged (`hxxps://`, `example[.]com`) so they cannot be clicked.
4. If it fails: a plain-text Gmail draft with the same content (trimmed to fit in the URL).

## 6. Data and cache

- `Data.gs` reads the sheet's three tabs once and stores the result in `CacheService` in 90 KB chunks (the limit is 100 KB per key), for at most 6 hours. Only one execution reads the sheet at a time (script lock); the others wait and take the copy.
- `clearDataCache()` empties it (for a trigger after the sheet is updated).
- With `DATA_SOURCE: 'sample'` it uses `SampleData.gs`: a deterministic generator (6 offices, 30 agents, the current year and the 3 before it, one row per agent and working day, no activity on Sundays, 1 January or 25 December, 29 February only in leap years). With `SHIFT_SAMPLE_TO_CURRENT_YEAR` the years follow today's date, so "last year" and "two years ago" always exist, also on 1 January. `tools/generate-sample-data.mjs` writes the same data to `data/sample/*.csv` (2023–2026) for importing into a sheet and for the tests.

## 7. Mascot

A single SVG stroke: 1 point + 6 cubic Bézier curves (38 numbers). It is a calligraphic "B": stem, top arch, upper bowl, waist and lower bowl; the last curve, the flourish that crosses underneath, acts as the arm.
`Mascot()` interpolates a numeric state (points, tilt, scale, eyelids, eyebrows, pupils, light bulb) on every frame with `requestAnimationFrame`,
only while it is visible. The poses (`MP`) move the last three points. The gaze follows the cursor and it respects `prefers-reduced-motion`.

## 8. Tests

`node tests/run.mjs` runs the real code in Node `vm` contexts, with the Google services mocked (`tools/gas-shim.js`) and, where needed, a fake "today":

- **Server**: every figure against an independent recalculation from the CSVs, periods, ratios (and `null` when they cannot be calculated), ranking, trend; the three access levels and the fail-closed rules (unknown level, missing or wrong office/agent, inherited keys such as `constructor`); request cleaning; email (escaping, trimming, one-line subject, error codes, quota refunded when sending fails); the synthetic data on 1 January, 2 March and 29 February.
- **Host app**: language switch, error texts, and the "Go to" button keeping the period, person and office of the answer (and ignoring what the user cannot see).
- **Periods**: dozens of questions on awkward dates (1 and 5 January, 2 March, 29 February, a Monday, a Sunday).
- **Assistant**: a regression suite (`tests/cases.mjs`) of question → expected decision for the three user levels, in English and Spanish, with typos, slang, follow-up conversations, small talk, permissions and help questions.
- **Showcase**: every example and capability Brisi advertises is run against the server on those awkward dates and must give a non-zero answer.

## 9. Nightly learning (optional, not enabled)

`BrisiLearn.gs` is off (`LEARN_ENABLED: false`) and no key is connected, neither here nor in the demo. When enabled:

```
browser: "I am not sure" / "Not this"
  └─ logBrisiMiss()   refuses the demo user · per-user hour/day caps · anonymises (names, codes, long numbers) · salted hash of the user
       └─ sheet LEARN_SHEET_ID, tab "Brisi misses" (kept LEARN_KEEP_DAYS)
time trigger (03:00) ── nightlyLearn()          by hand only the owner or ADMINS
  ├─ at most LEARN_MAX_QUESTIONS, at most 5 per person
  ├─ one request to the Claude API (no tools, structured output; one retry on network error / 429 / 5xx)
  ├─ validateProposal_()   auto only if it adds an unknown word, has enough confidence and was seen LEARN_AUTO_MIN_SIGHTINGS times
  └─ tab "Brisi learned" (auto · review · approved · off) ── getBootstrap().learned ── browser (validated again)
```

The full security model and the setup are in [LEARNING.md](LEARNING.md).
