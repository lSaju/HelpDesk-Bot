**English** · [Español](README.es.md)

# Brisi · a help-desk assistant for Google Apps Script tools, with no AI and no cost

<img src="assets/brisi-saludo.svg" alt="Brisi, the mascot" height="140" align="right">

Brisi is a chatbot that lives in the bottom-right corner of a dashboard or internal tool built with **Google Apps Script** and answers its users' questions:
**what a figure means**, **how it is calculated**, **where to find it** and **what its value is**. It understands misspelled sentences, slang and follow-up questions,
in English and in Spanish, respects each user's permissions and, when it doesn't know something, forwards the question to the Analytics Team with all the context.

It runs **in the user's browser and in Apps Script itself**: no AI models, no external APIs, no new servers or databases, and no cost.

> **Note:** based on a project I built for a real-estate company. This repository is a reimplementation with fictitious data:
> "Brisa Homes", its offices, agents, figures and processes are all made up.

**Live demo:** [lsaju.github.io/HelpDesk-Bot/demo](https://lsaju.github.io/HelpDesk-Bot/demo/) · or open [`demo/index.html`](demo/index.html) locally (no server needed). At the top you can switch users to see how permissions change, and switch the language between English and Spanish.

![Sample Sales Dashboard with Brisi comparing two agents in a question written with a typo](assets/screenshots/05-comparison-with-typos.png)

More screenshots in [What it looks like](#what-it-looks-like).

---

## The problem

Internal tools (dashboards, sales panels, Apps Script reports) always generate the same questions:
*what exactly counts as a listing?*, *why doesn't this figure match yesterday's?*, *where do I see the conversion rate?*, *how much did we bill last quarter?*.
The answers are scattered across the code, the documentation and the heads of the Analytics Team, who end up answering them one by one over chat or email.

A generative-AI chatbot has three drawbacks in this context:

- **Privacy**: the questions (and sometimes the data) would leave for an external service.
- **Cost and dependencies**: API keys, usage-based billing, vendor contracts.
- **Accuracy**: a business figure can't be "approximate" or made up; it has to be exactly what the screen shows.

## The solution

A **deterministic** assistant that plugs into the app with four `include`s and answers from three sources:

1. **Figures**: it calls **the same server functions the screens use**, with the same payload. It inherits permissions and cache, and runs no new queries.
2. **Help knowledge base**: "what it is / how it's calculated / where it is" articles, with a search engine that scores phrases, rare words (idf) and the screen currently open.
3. **Human escalation**: when it isn't sure, it offers alternatives or sends the question to the Analytics Team along with the answer, the screen, the filters, the technical error and the conversation history.

### Why no cost and no external services

| | Brisi | Generative-AI chatbot |
|---|---|---|
| Where the question is processed | In the user's browser | On the provider's servers |
| Data leaving Google Workspace | None (with the optional nightly learning, off by default: only the questions it could not answer or whose answer was rejected, with the personal data it recognises removed) | The question and its context |
| Cost | €0 (free Apps Script quotas) | Pay per use |
| Figures | The same functions as the screens | Risk of making things up |
| Maintenance | Readable articles and regular expressions | Prompts and evaluation |

Language understanding is rule-based: a domain dictionary, phonetic typo correction, chat abbreviations, glued words and synonyms, for both English and Spanish.
It is less flexible than a language model, but it is **predictable, auditable and verifiable with automated tests**.

**Optional, not enabled: it could learn every night.** With `LEARN_ENABLED`, the questions Brisi could not answer are stored anonymised and,
at night, one request to Claude proposes new words for things Brisi already knows ("pisos colocados" → closings). The AI gets
no tools and no data; every proposal is validated in code and only applies on its own when it cannot change what already worked.
Cost: normally one request a night with at most 40 short, anonymised questions (`LEARN_MAX_QUESTIONS`); with the default (smallest) model that is usually cents a month, and under about 20 USD even in the worst case with an Opus model (check the current price list before enabling it). See [docs/LEARNING.md](docs/LEARNING.md).
**Not enabled in this repository or in the demo: no API key or account is connected. It is included as a ready, documented option.**

---

## Architecture

```mermaid
flowchart LR
  U(["User"]) -->|"question"| CORE

  subgraph NAV["Browser · no AI, no external services"]
    CORE["BrisiCore<br/>chat, mascot, search, periods"]
    NLU["BrisiNlu.canon()<br/>typos, slang, synonyms (EN/ES)"]
    AD["BrisiAdapter<br/>figures, permissions, rankings"]
    KB[("BrisiKb<br/>help articles")]
    APP["Host app<br/>screens"]
    CORE --> NLU --> CORE
    CORE --> AD
    CORE --> KB
  end

  subgraph GAS["Google Apps Script"]
    API["Code.gs<br/>getSummary · getRanking · getTrend"]
    ACC["Access.gs<br/>who sees what"]
    MET["Metrics.gs<br/>single definition of each figure"]
    DATA["Data.gs<br/>reading + CacheService"]
    MAIL["BrisiMail.gs<br/>email to the Analytics Team"]
    API --> ACC
    API --> MET
    API --> DATA
  end

  AD -->|"google.script.run<br/>same function and payload as the screen"| API
  APP -->|"google.script.run"| API
  CORE -->|"I don't know"| MAIL
  DATA --> SH[("Google Sheets<br/>or sample data")]
  MAIL --> GM["MailApp"]
```

### How a question flows

```mermaid
sequenceDiagram
  participant U as User
  participant B as Brisi (browser)
  participant S as Apps Script
  U->>B: «howmany visits did lucia do in march?»
  B->>B: canon() → «how many visits did lucia do in march»
  B->>B: decide(): figure · adapter plan(): visits + agent Lucía · period: March (the most recent one)
  B->>B: guard(): can this user see Lucía?
  B->>S: getSummary({ year, months: [3], agent: "A01" })
  S->>S: requireUser_() + effectiveScope_() (the server checks again)
  S-->>B: { totals, totals_ly }
  B-->>U: 35 visits · −12.5 % vs March 2025 · [Go to Summary]
  B-->>U: Is this what you were looking for? Yes / Not this
```

| File | What it does |
|---|---|
| `src/BrisiCore.html` | Portable core (copied unchanged): animated mascot, accessible chat dialog, intent detector, small talk, knowledge-base search, periods ("last quarter", "since March", "from November to February", dates…), a pure `decide()` with follow-up context, "Is this what you were looking for?", email escalation, 10-minute memory of server calls, EN/ES UI texts |
| `src/BrisiNlu.html` | Understanding of misspelled sentences in English and Spanish: repeated letters, abbreviations (`pls`, `thx`, `howmany`, `q`, `xq`, `nº`), colloquialisms, phonetic key + Levenshtein distance, glued words and synonyms. Extensible with `extend()` |
| `src/BrisiAdapter.html` | What is specific to each app: metrics and their synonyms, people and offices (also by surname), permissions (`guard`) and the answers: figure, key-figure overview, ranking, comparison of people or periods, trend and best month (`plan()` + `execute()`) |
| `src/BrisiKb.html` | Help knowledge base (65 articles, EN/ES): every screen, figure, filter and permission, data freshness, privacy, periods, how Brisi works and troubleshooting |
| `src/Code.gs` | `doGet`, `include_` (private) and the public API used by screens and assistant |
| `src/Metrics.gs` | Single definition of each figure. Pure functions, used by Apps Script, the demo and the tests |
| `src/Access.gs` | Access levels (fail-closed: a typo in the configuration means no access, never more access), and trimming each request down to what the user is allowed to see |
| `src/Data.gs` | Reads Google Sheets (or synthetic data) with a chunked cache in `CacheService` |
| `src/BrisiLearn.gs` | Optional nightly learning with Claude (not enabled): anonymised misses, one request with structured output, validated rules ([docs/LEARNING.md](docs/LEARNING.md)) |
| `src/BrisiMail.gs` | HTML email to the Analytics Team: fixed recipient, escaped and trimmed content, hourly limit |
| `src/Index.html`, `src/App.html` | Sample host app ("Sales Dashboard": Summary, Ranking, Trend) with an EN/ES language switch |
| `config.example.js` | All configuration (infrastructure, access, support, colours, default language), documented and with sample values |
| `src/SampleData.gs`, `data/sample/*.csv` | Deterministic synthetic data: 6 offices, 30 agents, three full years plus the current one, day by day (about 33,000 rows), on the real calendar: closed on Sundays and national public holidays. The demo generates it in the browser for the current year, so it never runs out of data on 1 January |
| `tests/run.mjs`, `tests/cases.mjs`, `tests/round3.mjs`, `tests/round4.mjs` | 1572 tests: figures against an independent recalculation from the CSVs, fail-closed permissions, request cleaning, email, the "Go to" button, periods on awkward dates (1 January, 29 February, Sundays…), a regression suite of 2367 questions in English and Spanish for the three user levels, and every advertised example giving a non-zero answer |
| `demo/index.html` | All of the above in a single HTML file, with the real server code running in the browser |

More detail in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Features

- **Figures by period**: today, yesterday, this/last week, last N days/weeks/months, this/last month, months by name (the most recent one: in January, "December" is last December), ranges ("from November to February"), quarters (Q1–Q4, T1–T4, "last quarter"), halves, seasons, "since March", quarter ranges ("Q1 to Q3", "the last 2 quarters"), half-months ("the first half of September"), weekends, weekdays ("since Monday"), holidays (Easter, Holy Week, Black Friday, Boxing Day, the May bank holiday), dates (15/03, 2025-03-15, 11/2025, "Nov '25", "15 March", "between 1/3 and 15/3"), years, and any of them without some months ("last year excluding August", "2025 without Q3"). A period that has not started yet says so; a period it does not understand is reported, never silently replaced. Always compared with the same period of the previous year (ratios in percentage points).
- **Advanced answers**: key-figure overview ("how am I doing?", "how is Ribera doing?"), rankings and bottoms ("top 3 in listings", "worst office in conversion"), comparisons of people or offices ("Lucía vs Hugo") and of periods ("2025 vs 2024"), month-by-month trend, best and worst month, figures for an agent (by first name, surname or full name, even one letter off: "Rivera" is Ribera) or office, "everyone except Centro", thresholds ("agents with more than 10 closings", "offices under 20 % conversion"), sums and differences ("Lucía and Hugo together", "the difference"), shares ("what percentage of fees is Ribera") and growth ("how much have we grown?").
- **Follow-ups**: "Noa's listings in March" → "and in October?" → "and Hugo?" → "and fees?"; "office ranking" → "and by agent?" → "and the worst?"; "Lucía's visits" → "and her listings?" → "compare with Hugo" → "together" → "who did better?"; "reverse it"; "and last year?" after Black Friday is last year's Black Friday. Each follow-up keeps what it does not change.
- **Honest about its limits**: it says when it did not recognise a period instead of guessing silently, answers a year before the data starts with "the dashboard has data from …", shows "down from 11" instead of −100 %, warns when a ratio rests on fewer than 10 cases, and explains what it cannot do (forecasts, "who grew the most", "why did fees drop?") instead of showing a figure that looks like an answer.
- **Small talk**: greetings, thanks, "how are you", "are you a robot?", jokes, "ok", "no", "jaja", "I don't understand"… get a short, friendly answer, not an escalation offer.
- **Help**: what each figure is, how it's calculated and where it is, with the order of the sections adapted to the question and a "Go to screen" button.
- **Bilingual**: English UI by default and Spanish available with the EN/ES switch in the app header (remembered in the browser; default set with `DEFAULT_LANG` in the configuration). Brisi understands questions in both languages and answers in the language of the UI.
- **Understands how people actually write**: typos ("vistis"), glued words ("howmany"), chat abbreviations ("pls", "xfa"), slang and synonyms for each metric, in English and in Spanish.
- **Permissions**: management, office manager and agent. The server trims every request; Brisi mirrors the rules to warn with a clear message ("You don't have permission to see Lucía Navarro's figures").
- **Could learn from its misses (optional, not enabled)**: anonymised log of unanswered questions, one nightly request to Claude with structured output, rules validated in code, morning summary to the admins and a sheet to approve or switch off any rule. [docs/LEARNING.md](docs/LEARNING.md)
- **"Is this what you were looking for?"**: after every answer. If not, it suggests similar articles, rephrasing or escalating.
- **Escalation to the Analytics Team**: a review card in the chat with an optional comment; HTML email from the server with a copy to the user; a Gmail draft as a fallback.
- **Animated mascot**: a calligraphic "B" in SVG, drawn with a single stroke of Bézier curves interpolated on every frame. It draws itself, waves with the B's final flourish (which acts as its arm), follows the cursor, blinks and thinks. Respects "reduce motion".
- **Visible errors**: "Looking it up…", a notice if it takes long and a readable error if it fails, with the option to send it to the Analytics Team.
- **Accessible**: the chat is a proper dialog (focus stays inside, Escape closes it and focus goes back), the input and buttons are labelled, the mascot's nudges are never read aloud, the trend chart has a table for screen readers, AA contrast, and a tab bar instead of the side menu on phones.

## What it looks like

Screenshots of the demo (`demo/index.html`) with the fictitious data. Regenerate them with `npm run screenshots`.

| | |
|---|---|
| ![Dashboard with the mascot greeting the user by name](assets/screenshots/01-dashboard.png) | ![Welcome message with examples tailored to the user's level](assets/screenshots/02-welcome.png) |
| Dashboard with the mascot: it greets the user by name | Welcome message with examples tailored to the user's level |
| ![A figure, compared with the previous year](assets/screenshots/03-figure.png) | ![Ranking: "who got the most listings last month"](assets/screenshots/04-ranking.png) |
| A figure, compared with the previous year: "how much did we bill last month" | Ranking: "who got the most listings last month" |
| ![Comparison written with a typo ("vistis")](assets/screenshots/05-comparison-with-typos.png) | ![Glued words: "howmany visits did lucia do in march?"](assets/screenshots/06-glued-words.png) |
| Comparison written with a typo: "lucia vs hugo in vistis this year" | Glued words: "howmany visits did lucia do in march?" |
| ![Follow-up: "and hugo?" reuses the previous question](assets/screenshots/07-follow-up.png) | ![Month-by-month trend](assets/screenshots/08-trend.png) |
| Follow-up: "visits by lucia this year", then "and hugo?" reuses the previous question | Month-by-month trend, with last year alongside: "closings trend last year" |
| ![Help: what it is, how it's calculated and where it is](assets/screenshots/09-knowledge.png) | ![No answer: suggests alternatives and escalating to the Analytics Team](assets/screenshots/10-escalation.png) |
| Help: "what is the listing rate" (what it is, how it's calculated and where it is) | No answer for "I need to change the office logo on the website": suggests alternatives and escalating to the Analytics Team |
| ![Office manager: the ranking is limited to their office](assets/screenshots/11-office-manager.png) | ![Agent: cannot see rankings or other people's figures](assets/screenshots/12-agent-denied.png) |
| Office manager: the ranking is limited to their office | Agent: cannot see rankings or other people's figures |
| ![Brisi on a phone](assets/screenshots/13-mobile.png) | ![The same app switched to Spanish](assets/screenshots/14-spanish.png) |
| On a phone, the chat takes over the screen | The same app switched to Spanish with the EN/ES switch |
| ![Key figures of an office](assets/screenshots/15-overview.png) | ![Two periods side by side](assets/screenshots/16-periods.png) |
| Overview: "how is the ribera office doing" | Two periods side by side: "2025 vs 2024", every key figure |

## Deploying to Apps Script, step by step

> These steps document how the project works. Deploying it outside an evaluation needs the author’s written permission (see [License](#license)).

**Option A · with [clasp](https://github.com/google/clasp) (recommended)**

```bash
npm install -g @google/clasp
clasp login
git clone <this repository> && cd HelpDesk-Bot
cp config.example.js src/config.js         # then edit it (see below)
clasp create --type webapp --title "Sales Dashboard" --rootDir src
clasp push
clasp open                                 # opens the Apps Script editor
```

`clasp create` generates the clasp project file with the script ID. It isn't committed to git: it's in `.gitignore` (the template is `.clasp.json.example`).

**Option B · by hand**: create a project at [script.google.com](https://script.google.com) and copy each file in `src/` with the same name
(`.gs` as Script and `.html` as HTML). Create a script file `config` with the contents of `config.example.js`, and enable "Show appsscript.json manifest file" to paste `appsscript.json`.

**Configure** (`src/config.js`):

1. `DATA_SOURCE: 'sample'` to start with the synthetic data. To use your own data: import `data/sample/*.csv` into a Google Sheet as the tabs *Offices*, *Agents* and *Activity* (names configurable in `SHEETS`), then set `DATA_SOURCE: 'sheet'` and the `SPREADSHEET_ID`.
2. `ALLOWED_DOMAINS` and `ACCESS`: who gets in and with which level (`ALL`, `OFFICE`, `AGENT`).
3. `SUPPORT_EMAIL`: who receives unresolved questions.
4. `DEFAULT_LANG`: the UI language on first visit (`'en'` or `'es'`); each user can switch it from the header.
5. Sensitive values (`SPREADSHEET_ID`, `SUPPORT_EMAIL`, `DATA_SOURCE`) can also be set in *Project Settings › Script Properties*, which take precedence: that way they don't live in any file.

**Deploy**: *Deploy › New deployment › Web app*. The first time, authorise the permissions (read the sheet, know your email and send email).

- On Google Workspace: "Execute as: Me" and "Who has access: anyone in the domain" (the values in `appsscript.json`). Users don't need access to the sheet.
- With a personal account, Google doesn't provide the visitor's email: for a public demo use `DATA_SOURCE: 'sample'`, access "Anyone" and `DEMO_USER_EMAIL`.

**Test**: `node tests/run.mjs` (Node 18 or later, no dependencies; 1572 tests) and `node tools/build-demo.mjs` to rebuild the demo. `npm run screenshots` regenerates the screenshots (Node 22 or later and Edge or Chrome installed).

## Integrating it into another Apps Script tool

> Using Brisi in another tool needs the author’s written permission (see [License](#license)).

Brisi doesn't depend on the Sales Dashboard: the core is copied unchanged and whatever is specific to each app goes into two files. In short:

```html
<!-- In your app's main HTML, before </body> -->
<?!= include_('BrisiNlu'); ?>
<?!= include_('BrisiKb'); ?>        <!-- your help articles -->
<?!= include_('BrisiCore'); ?>
<?!= include_('BrisiAdapter'); ?>   <!-- your figures and permissions -->
```

```js
// BrisiAdapter: one metric per figure your app ALREADY shows, using the same server function as its screen
Brisi.init({
  appName: 'My tool', mail: 'support@mycompany.example', sendReport: 'sendBrisiReport',
  tabs: [{ id: 'sales', title: { en: 'Sales', es: 'Ventas' } }], go: tab => MyApp.show(tab),
  metrics: [{
    k: 'orders', tab: 'sales', unit: 'int', label: { en: 'Orders', es: 'Pedidos' },
    rx: /\b(orders?|pedidos?)\b/,
    fetch: (s, api) => api.run('getSales', { year: s.year, months: s.months }).then(R => ({ value: R.orders, compare: R.orders_ly })),
  }],
  guard: (scope, metric, n) => null,   // warning text if this user can't see that
});
// Rankings, comparisons, overviews and follow-ups: plan(it, ctx) (pure) + execute(decision) — see src/BrisiAdapter.html
```

Full guide (adapter, knowledge base, permissions, email and tests): [docs/INTEGRATION.md](docs/INTEGRATION.md).

## Technical decisions

- **Rules instead of generative AI.** Privacy, zero cost and exact answers outweigh flexibility. The real questions asked about a dashboard fit within a bounded vocabulary; whatever doesn't fit is escalated to a person and used to extend the vocabulary or the articles.
- **One figure = one existing server function.** Brisi has no queries of its own: it calls the same thing as the screen. So it never disagrees with what the user sees, it inherits permissions and it adds no cost.
- **Definitions in a single place.** `Metrics.gs` is pure functions, run by Apps Script, the demo and the tests. The "how it's calculated" article describes that code.
- **The server is in charge of permissions.** `effectiveScope_()` trims or rejects every request; the browser's `guard()` is only a user-experience improvement, never the barrier. In the static demo there is no server, so the same code runs in the browser and the user picker is only a way to try the three levels.
- **Names are not secret.** Every user can see the list of offices and agents (it is the directory the screens and Brisi use to understand names); figures are what permissions protect.
- **Abuse limits (best effort).** What costs quota is limited: sheet reads that miss the cache (per user and hour, with one read at a time) and emails (per user per hour and day, and app-wide per day). Calls answered from the cache cost no quota but still count against Apps Script's own per-user execution limits, which Google enforces. The counters live in `CacheService`, which Google may evict early, so they are a brake rather than an exact quota.
- **Two-level cache.** Chunked `CacheService` (100 KB limit per key) on the server, and a 10-minute in-browser memory shared between screens and assistant (Brisi sends exactly the same request as the screen, so a figure already on screen is answered instantly), reusing identical in-flight requests. Error answers are never kept. When the chat opens, Brisi preloads the year's summary in the background.
- **Portable core + adapter.** The core knows nothing about the app; the adapter declares metrics, vocabulary, permissions and advanced answers. Integrating it into another tool means writing an adapter and some articles.
- **Pure, testable `decide()` and `plan()`.** Deciding what to answer is separate from the UI and the server, so hundreds of questions are tested in Node without a browser, on any "today".
- **Relative, honest periods.** A month without a year is the most recent one that has started; the first two weeks of January fall back to last year (and say so) when no period is given, on the screens too; a period that has not started yet is explained instead of shown as zeros; a period still in progress is compared with the same number of days of the other one; unknown periods are reported.
- **Fail-closed access.** Unknown levels, missing or wrong office/agent ids, inherited object keys: no access. The browser's parameters are cleaned (types, sizes, ranges) before use.
- **Bilingual by tables, not by translation.** Each language has its own normalisation tables and vocabulary; a question is matched against both, and the answer is rendered in the UI language.
- **Configuration outside the code.** Everything that identifies an installation (IDs, emails, domains, access, colours, default language) lives in `config.js` (ignored by git) or in Script Properties.
- **Email secure by design.** Fixed recipient on the server; everything coming from the browser is trimmed and escaped; the sender comes from the Google session, not from the browser; per-user (hourly and daily) and app-wide (daily) limits with `LockService`, so not even parallel calls from the console can exhaust the email quota.
- **Static demo locked down.** `demo/index.html` carries a Content Security Policy (only its own scripts run, each pinned by its SHA-256 hash; no network connections, no external or injected scripts, no `<base>` or form hijacking) and `no-referrer`.
- **Minimal public surface.** In Apps Script, any global function without a trailing `_` can be called from the browser. So internal functions end in `_` (including `include_()`, which also only serves a whitelist of files), maintenance functions (`clearDataCache`) require being the owner or an admin, and unexpected errors reach the browser as a generic message (the details stay in the execution log).
- **No dependencies.** No frameworks or packages: HTML, CSS and JavaScript that Apps Script serves as-is. The tooling (`tools/`, `tests/`) only uses Node.

## Structure

```
HelpDesk-Bot/
├── config.example.js        documented configuration (copy it to src/config.js)
├── src/                     Apps Script project (clasp rootDir)
├── data/sample/             synthetic data in CSV
├── demo/index.html          self-contained demo
├── tests/                   tests (node tests/run.mjs) and the question suite (cases.mjs)
├── tools/                   data generator, demo build, screenshots, Google services mock
├── docs/                    architecture and integration (Spanish versions in docs/es/)
└── assets/                  SVG mascot and screenshots (assets/screenshots/)
```

## License

**All rights reserved.** This code is published so that its design and quality can be reviewed. You may read it and run the demo locally to evaluate it. Any other use — copying, modifying, deploying, redistributing or using it in a product or service, commercial or not — requires prior written permission from the author. See [LICENSE](LICENSE).
