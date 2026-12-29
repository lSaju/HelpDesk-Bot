**English** · [Español](es/INTEGRACION.md)

# Integrating Brisi into another Apps Script app

> This guide documents the design. Using Brisi in another tool needs the author’s written permission: see [LICENSE](../LICENSE).

Result: your app has Brisi in the bottom-right corner, and it answers **only** about what your app shows, with the same data and permissions.

## 0. Rules

1. **Only information the app already shows.** Every figure comes from the **same server function** its screen uses, with the same payload.
2. **The server is in charge of permissions.** Brisi's `guard()` only warns in advance; your server functions must always filter.
3. **No personal data** about customers in the articles, the answers or the tests.
4. **Don't invent definitions.** The "how it's calculated" part of each article describes your code. If it isn't clear, leave it out.
5. **Never commit** real configuration, IDs, data exports or credentials.

## 1. Get to know the app

Before writing anything, fill in this table:

| Screen | Figure / column | Server function + payload | Where the value is in the response | Definition (code) |
|---|---|---|---|---|
| Sales | Orders | `getSales({ year, months })` | `R.orders` (and `R.orders_ly`) | `Sales.gs`, `sumOrders_()` |

Also check how the app switches screens, whether there is a wrapper around `google.script.run` (such as `App.run`) and which access levels exist.

## 2. Copy the core

| File | In Apps Script | Edit it? |
|---|---|---|
| `src/BrisiNlu.html` | `BrisiNlu` | No |
| `src/BrisiCore.html` | `BrisiCore` | No |
| `src/BrisiMail.gs` | `BrisiMail.gs` | No (it uses `getConfig_()`, `requireUser_()`, `loadData_()` and `checkUserScope_()`: adapt them to your access control) |
| `src/BrisiLearn.gs` | `BrisiLearn.gs` | No. Optional and off by default: leave it out if you do not want nightly learning ([LEARNING.md](LEARNING.md)) |
| `src/BrisiAdapter.html` | `BrisiAdapter` | Yes: it is your adapter |
| `src/BrisiKb.html` | `BrisiKb` | Yes: these are your articles |

In the main HTML, after your app's script:

```html
<?!= include_('BrisiNlu'); ?>
<?!= include_('BrisiKb'); ?>
<?!= include_('BrisiCore'); ?>
<?!= include_('BrisiAdapter'); ?>
```

If your project has no `include_`: `function include_(f) { return HtmlService.createHtmlOutputFromFile(f).getContent(); }` (with a trailing `_`: scriptlets use it on the server and the browser can't call it), and serve the page with `createTemplateFromFile(...).evaluate()`.

## 3. The adapter

```js
Brisi.init({
  appName: 'My tool', companyName: 'My company', name: 'Brisi',
  mail: 'support@mycompany.example', supportName: 'Analytics Team', sendReport: 'sendBrisiReport',
  lang: () => MyApp.lang,                      // UI language: 'en' or 'es'
  run: null,                                   // your wrapper (App.run) if there is one; otherwise google.script.run with a 10-minute memory
  kb: () => window.BRISI_KB,
  tabs: [{ id: 'sales', title: { en: 'Sales', es: 'Ventas' } }],
  currentTab: () => MyApp.currentScreen,
  go: (tab, preset) => MyApp.show(tab),        // preset = { k: metric, scope: understood period }
  metrics: [ /* one per visible figure */ ],
  figure: (q, it, api) => false,               // optional: your own advanced answers. true = answered
  guard: (scope, metric, n, q) => null,        // text if this user can't see that
  isProper: w => false,                        // proper names that must not be "corrected"
  vocab: { words: [], phrases: [] },           // your own vocabulary and synonyms
  user: () => ({ email, name, level }),        // greeting by name and context for the email
  context: () => ({ 'Filters': '2026 · North' }),
  examples: { en: ['How many orders do we have this month?'], es: ['¿Cuántos pedidos llevamos este mes?'] },
  capabilities: { en: ['Sales figures by period.', 'What each figure is and where it is.'],
                  es: ['Cifras de ventas por periodo.', 'Qué es cada cifra y dónde está.'] },
});
```

Every user-facing text (`title`, `label`, `examples`, `capabilities`, articles) takes one entry per language (`en`, `es`); Brisi uses the one for the current UI language.

### Metrics

```js
{
  k: 'orders', tab: 'sales', unit: 'int',                   // unit: int | eur | pct | dec | days
  label: { en: 'Orders', es: 'Pedidos' },
  rx: /\b(orders?|purchase orders?|pedidos?|encargos?)\b/,   // the question arrives lower-cased, without accents and corrected; cover both languages
  fetch: (s, api) => api.run('getSales', { year: s.year, months: s.months, from: s.from, to: s.to })
    .then(R => { if (R.error) throw new Error(R.error); return { value: R.orders, compare: R.orders_ly }; }),
  lower: false,                                             // true if lower is better (colours the change the other way round)
}
```

- Put the most specific metrics first: the core uses the first one whose `rx` matches.
- `fetch` can return a number, `{ value, compare, note }` or `{ rows: [[name, value], …] }` for lists.
- `s` is the understood period: `{ year, months | null, from, to, label }`.

### Advanced answers

If your app has rankings, comparisons or trends, follow the pattern in `src/BrisiAdapter.html`:

- `plan(it, ctx, api)`, pure: returns `null` (a help question: the core searches the knowledge base), `{ type: 'deny', text }`, `{ type: 'future', text }` or `{ type: 'figure', mode, m, ent, scope, … , ctx }` with the mode (`one`, `overview`, `rank`, `vs`, `pvs`, `trend`, `best`), the metric, the people or offices, the period and the context for the next question (follow-ups).
- `execute(decision, q, api)` runs it: it calls that screen's server function and renders with `api.figureAnswer(m, scope, { value, compare | table | rows, note }, { title, scope, preset })`.
- `hasEntity(n)` (so that "Lucía?" is not small talk) and `kbContext(card)` (so that "and in March?" after a help article asks for that figure) are optional.
- Export `plan` and your examples to test them: `Brisi.decide(q, ctx)` gives the full decision (see `tests/run.mjs` and `tests/cases.mjs`).

### Permissions

`guard()` mirrors in the browser what the app doesn't let each level see, only to give a clear message. Also remove from `examples` and `capabilities` whatever that user can't ask for.

## 4. The knowledge base

One article per screen, figure, chart, filter and rule, plus the general ones: what the app is, who sees what, when the data is updated, which period counts, and figures that share a name but measure different things.

```js
{ id: 'm_orders', tab: 'sales', title: { en: 'Orders', es: 'Pedidos' },
  terms: { en: ['orders', 'purchase orders'], es: ['pedidos', 'encargos'] },   // how people say it, with their usual mistakes
  what: { en: 'What it is, in 1-2 sentences.', es: '…' },
  how: { en: 'How the code calculates it (cite the function).', es: '…' },
  where: { en: 'Sales › Orders KPI.', es: 'Ventas › KPI Pedidos.' } }
```

## 5. Email to the Analytics Team

1. Copy `BrisiMail.gs` and adapt `requireUser_()`, `getConfig_()`, `loadData_()` and `checkUserScope_()` to your project (or copy `Config.gs` and `Access.gs` as well).
2. Add `https://www.googleapis.com/auth/script.send_mail` to `oauthScopes` in `appsscript.json`.
3. In the adapter: `sendReport: 'sendBrisiReport'`. Without it, Brisi opens a Gmail draft.

## 6. Security (mandatory)

In Apps Script, **any global function without a trailing `_` can be called from the browser console** (`google.script.run.myFunction()`),
and with "Execute as: Me" it runs with the deployer's permissions. Before shipping:

1. Functions used only by the server end in `_` (including the templates' `include_`).
2. Maintenance functions (clearing caches, `setup`, rebuilds, debugging) start with `assertAdmin_()` (owner or `ADMINS`).
3. The user always comes from `Session.getActiveUser()`, never from a browser parameter. Filters coming from the browser can only **narrow** the scope (`effectiveScope_()`).
4. If you query a database: always with parameters (never user text inside the query), and with sort order and page sizes validated against a closed list.
5. Use `LockService` to limit whatever costs money or quota: reads that miss the cache and emails (`takeQuota_()`).
6. In the UI, user and data text is rendered with `textContent` or escaped; links can only be `http(s)` or `mailto`.
7. Don't return internal error messages to the browser (sheet names, IDs, stack traces): send them to the execution log, and give the user a generic message.

## 7. Testing

1. Write a test suite like `tests/run.mjs`: question → expected metric, period, mode or article. Hundreds of questions (this repository has 2285), in every language you support and for every user level, with typos, slang, follow-ups and questions it must **not** answer.
2. In the browser console: `Brisi.parse('question')` shows how it is understood.
3. On a test deployment: every figure matches its screen with the same filters, each level sees only its own data, errors are shown and the email arrives.

## Checklist

- [ ] Table screen → figure → function → value → definition
- [ ] Core copied unchanged
- [ ] One metric per visible figure, with the same function and payload as its screen
- [ ] Articles for every screen, figure and filter, plus the general ones, in every UI language
- [ ] Permissions checked with each level
- [ ] Security: internal functions with `_`, maintenance with `assertAdmin_()`, limits with `LockService`, generic errors
- [ ] Test suite passing
- [ ] Real configuration kept out of git (`config.js`, Script Properties)
