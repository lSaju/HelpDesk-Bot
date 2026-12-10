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
*what exactly counts as a listing?*, *why doesn't this figure match yesterday's?*, *where do I see the conversion rate?*, *how much have we billed this quarter?*.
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
| Data leaving Google Workspace | None | The question and its context |
| Cost | €0 (free Apps Script quotas) | Pay per use |
| Figures | The same functions as the screens | Risk of making things up |
| Maintenance | Readable articles and regular expressions | Prompts and evaluation |

Language understanding is rule-based: a domain dictionary, phonetic typo correction, chat abbreviations, glued words and synonyms, for both English and Spanish.
It is less flexible than a language model, but it is **predictable, auditable and verifiable with automated tests**.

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
  B->>B: intentOf(): figure · adapter: visits + agent Lucía · period: March
  B->>B: guard(): can this user see Lucía?
  B->>S: getSummary({ year, months: [3], agent: "A01" })
  S->>S: requireUser_() + effectiveScope_() (the server checks again)
  S-->>B: { totals, totals_ly }
  B-->>U: 87 visits · +12 % vs last year · [Go to Summary]
  B-->>U: Is this what you were looking for? Yes / Not this
```

| File | What it does |
|---|---|
| `src/BrisiCore.html` | Portable core (copied unchanged): animated mascot, chat, intent detector, knowledge-base search, periods ("last week", "from January to June"…), figures engine with follow-ups ("and in October?"), "Is this what you were looking for?", email escalation, 10-minute memory of server calls, EN/ES UI texts |
| `src/BrisiNlu.html` | Understanding of misspelled sentences in English and Spanish: repeated letters, abbreviations (`pls`, `thx`, `howmany`, `q`, `xq`, `nº`), colloquialisms, phonetic key + Levenshtein distance, glued words and synonyms. Extensible with `extend()` |
| `src/BrisiAdapter.html` | What is specific to each app: metrics, screens, vocabulary, permissions (`guard`) and advanced answers (`plan()` + `figure()`) |
| `src/BrisiKb.html` | Help knowledge base: one article per screen, figure, filter and rule |
| `src/Code.gs` | `doGet`, `include_` (private) and the public API used by screens and assistant |
| `src/Metrics.gs` | Single definition of each figure. Pure functions, used by Apps Script, the demo and the tests |
| `src/Access.gs` | Access levels, and trimming each request down to what the user is allowed to see |
| `src/Data.gs` | Reads Google Sheets (or synthetic data) with a chunked cache in `CacheService` |
| `src/BrisiMail.gs` | HTML email to the Analytics Team: fixed recipient, escaped and trimmed content, hourly limit |
| `src/Index.html`, `src/App.html` | Sample host app ("Sales Dashboard": Summary, Ranking, Trend) with an EN/ES language switch |
| `config.example.js` | All configuration (infrastructure, access, support, colours, default language), documented and with sample values |
| `data/sample/*.csv` | Synthetic data (3 offices, 12 agents, 2 years of daily activity), generated with `tools/generate-sample-data.mjs` |
| `tests/run.mjs` | 124 tests: figures against an independent recalculation from the CSVs, permissions, email, and how Brisi understands each question |
| `demo/index.html` | All of the above in a single HTML file, with the real server code running in the browser |

More detail in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Features

- **Figures by period**: today, yesterday, this week, last week, last N days, this month, last month, months by name, ranges ("from March to June"), years. Always compared with the same period of the previous year.
- **Advanced answers**: rankings ("top 3 in listings", "which office billed the most"), comparisons ("Lucía vs Hugo in visits"), month-by-month trend, best and worst month, figures for an agent or office.
- **Follow-ups**: "Noa's listings in March" → "and in October?" → "and Hugo?".
- **Help**: what each figure is, how it's calculated and where it is, with the order of the sections adapted to the question and a "Go to screen" button.
- **Bilingual**: English UI by default and Spanish available with the EN/ES switch in the app header (remembered in the browser; default set with `DEFAULT_LANG` in the configuration). Brisi understands questions in both languages and answers in the language of the UI.
- **Understands how people actually write**: typos ("vistis"), glued words ("howmany"), chat abbreviations ("pls", "xfa"), slang and synonyms for each metric, in English and in Spanish.
- **Permissions**: management, office manager and agent. The server trims every request; Brisi mirrors the rules to warn with a clear message ("You don't have permission to see Lucía Navarro's figures").
- **"Is this what you were looking for?"**: after every answer. If not, it suggests similar articles, rephrasing or escalating.
- **Escalation to the Analytics Team**: a review card in the chat with an optional comment; HTML email from the server with a copy to the user; a Gmail draft as a fallback.
- **Animated mascot**: a calligraphic "B" in SVG, drawn with a single stroke of Bézier curves interpolated on every frame. It draws itself, waves with the B's final flourish (which acts as its arm), follows the cursor, blinks and thinks. Respects "reduce motion".
- **Visible errors**: "Checking…", a notice if it takes long and a readable error if it fails, with the option to send it to the Analytics Team.

## What it looks like

Screenshots of the demo (`demo/index.html`) with the fictitious data. Regenerate them with `npm run screenshots`.

| | |
|---|---|
| ![Dashboard with the mascot greeting the user by name](assets/screenshots/01-dashboard.png) | ![Welcome message with examples tailored to the user's level](assets/screenshots/02-welcome.png) |
| Dashboard with the mascot: it greets the user by name | Welcome message with examples tailored to the user's level |
| ![A figure, compared with the previous year](assets/screenshots/03-figure.png) | ![Ranking: "who got the most listings in october"](assets/screenshots/04-ranking.png) |
| A figure, compared with the previous year: "how much have we billed this year" | Ranking: "who got the most listings in october" |
| ![Comparison written with a typo ("vistis")](assets/screenshots/05-comparison-with-typos.png) | ![Glued words: "howmany visits did lucia do in march?"](assets/screenshots/06-glued-words.png) |
| Comparison written with a typo: "lucia vs hugo in vistis this year" | Glued words: "howmany visits did lucia do in march?" |
| ![Follow-up: "and hugo?" reuses the previous question](assets/screenshots/07-follow-up.png) | ![Month-by-month trend](assets/screenshots/08-trend.png) |
| Follow-up: "visits by lucia this year", then "and hugo?" reuses the previous question | Month-by-month trend: "closings trend" |
| ![Help: what it is, how it's calculated and where it is](assets/screenshots/09-knowledge.png) | ![No answer: suggests alternatives and escalating to the Analytics Team](assets/screenshots/10-escalation.png) |
| Help: "what is the listing rate" (what it is, how it's calculated and where it is) | No answer for "I need to change the office logo on the website": suggests alternatives and escalating to the Analytics Team |
| ![Office manager: the ranking is limited to their office](assets/screenshots/11-office-manager.png) | ![Agent: cannot see rankings or other people's figures](assets/screenshots/12-agent-denied.png) |
| Office manager: the ranking is limited to their office | Agent: cannot see rankings or other people's figures |
| ![Brisi on a phone](assets/screenshots/13-mobile.png) | ![The same app switched to Spanish](assets/screenshots/14-spanish.png) |
| On a phone, the chat takes over the screen | The same app switched to Spanish with the EN/ES switch |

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

**Test**: `node tests/run.mjs` (Node 18 or later, no dependencies) and `node tools/build-demo.mjs` to rebuild the demo. `npm run screenshots` regenerates the screenshots (Node 22 or later and Edge or Chrome installed).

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
```

Full guide (adapter, knowledge base, permissions, email and tests): [docs/INTEGRATION.md](docs/INTEGRATION.md).

## Technical decisions

- **Rules instead of generative AI.** Privacy, zero cost and exact answers outweigh flexibility. The real questions asked about a dashboard fit within a bounded vocabulary; whatever doesn't fit is escalated to a person and used to extend the vocabulary or the articles.
- **One figure = one existing server function.** Brisi has no queries of its own: it calls the same thing as the screen. So it never disagrees with what the user sees, it inherits permissions and it adds no cost.
- **Definitions in a single place.** `Metrics.gs` is pure functions, run by Apps Script, the demo and the tests. The "how it's calculated" article describes that code.
- **The server is in charge of permissions.** `effectiveScope_()` trims or rejects every request; the browser's `guard()` is only a user-experience improvement, never the barrier.
- **Abuse limits.** Sheet reads that miss the cache have a per-user hourly limit (`LockService`): normal use never notices it, and a loop from the console can't exhaust the quotas.
- **Two-level cache.** Chunked `CacheService` (100 KB limit per key) on the server, and a 10-minute in-browser memory shared between screens and assistant, reusing identical in-flight requests. When the chat opens, Brisi preloads the year's summary in the background.
- **Portable core + adapter.** The core knows nothing about the app; the adapter declares metrics, vocabulary, permissions and advanced answers. Integrating it into another tool means writing an adapter and some articles.
- **Pure, testable `plan()`.** Deciding what to answer is separate from the UI and the server, so it is tested in Node without a browser.
- **Bilingual by tables, not by translation.** Each language has its own normalisation tables and vocabulary; a question is matched against both, and the answer is rendered in the UI language.
- **Configuration outside the code.** Everything that identifies an installation (IDs, emails, domains, access, colours, default language) lives in `config.js` (ignored by git) or in Script Properties.
- **Email secure by design.** Fixed recipient on the server; everything coming from the browser is trimmed and escaped; the sender comes from the Google session, not from the browser; per-user (hourly and daily) and app-wide (daily) limits with `LockService`, so not even parallel calls from the console can exhaust the email quota.
- **Minimal public surface.** In Apps Script, any global function without a trailing `_` can be called from the browser. So internal functions end in `_` (including `include_()`, which also only serves a whitelist of files), maintenance functions (`clearDataCache`) require being the owner or an admin, and unexpected errors reach the browser as a generic message (the details stay in the execution log).
- **No dependencies.** No frameworks or packages: HTML, CSS and JavaScript that Apps Script serves as-is. The tooling (`tools/`, `tests/`) only uses Node.

## Structure

```
HelpDesk-Bot/
├── config.example.js        documented configuration (copy it to src/config.js)
├── src/                     Apps Script project (clasp rootDir)
├── data/sample/             synthetic data in CSV
├── demo/index.html          self-contained demo
├── tests/run.mjs            tests (node tests/run.mjs)
├── tools/                   data generator, demo build, screenshots, Google services mock
├── docs/                    architecture and integration (Spanish versions in docs/es/)
└── assets/                  SVG mascot and screenshots (assets/screenshots/)
```

## License

**All rights reserved.** This code is published so that its design and quality can be reviewed. You may read it and run the demo locally to evaluate it. Any other use — copying, modifying, deploying, redistributing or using it in a product or service, commercial or not — requires prior written permission from the author. See [LICENSE](LICENSE).
