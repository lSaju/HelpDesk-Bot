**English** · [Español](es/APRENDIZAJE.md)

# Nightly learning with Claude (optional)

Brisi is rule-based: predictable and auditable, but a phrasing nobody foresaw gets "I am not sure". This optional module
lets Brisi learn from those questions **every night, on its own, without giving an AI access to anything else**.
It is off by default (`LEARN_ENABLED: false`) and the rest of Brisi works the same with it on or off.

**Not enabled in this repository or in the demo: no API key or account is connected. It is included as a ready, documented option.**

## How it works

```
 day       Brisi is not sure, or the user presses "Not this"
             └─ logBrisiMiss()  → the question, ANONYMISED, goes to the tab "Brisi misses" of LEARN_SHEET_ID
 03:00     nightlyLearn()  (time trigger)
             ├─ up to LEARN_MAX_QUESTIONS new questions, one per distinct text
             ├─ ONE request to the Claude API: the questions + Brisi's vocabulary + the titles of its help cards
             ├─ answer in a fixed JSON shape (structured outputs): rewrite / kb_term / none
             ├─ validateProposal_()  checks every proposal in code  → "Brisi learned" tab (auto · review)
             └─ summary e-mail to ADMINS (learned, waiting for review, rejected, tokens used)
 morning   getBootstrap().learned → the browser adds the rules to Brisi (VNLU.extend, help-card terms)
```

What Brisi can learn, and nothing else:

| Kind | Example | Effect |
|---|---|---|
| `rewrite` | "pisos colocados" → "cierres" · "deals we nailed" → "closings" | The phrase is read as words Brisi already understands |
| `kb_term` | "papeleo de alta" → card `proc_listing` | Another name for an existing help card |
| `none` | weather, forecasts, causes, ambiguous questions | Nothing is stored |

## Security model

| Risk | How it is handled |
|---|---|
| The AI reaches data or systems | It has **no tools and no access**: it receives one text and returns JSON. Figures, sheets, users and e-mail stay in Apps Script. |
| The API key leaks | Script property `ANTHROPIC_API_KEY`: never in the code, in git, in `config.js` or in the browser. Restrict outbound calls with `urlFetchWhitelist` (below). |
| Personal data leaves the company | Questions are anonymised **before they are stored**: names of agents and offices, e-mails, phone numbers and long numbers are removed; no e-mail or name is kept, only the user's level. Kept `LEARN_KEEP_DAYS` (30) and then deleted. |
| Prompt injection in a question | Questions are sent as data and the output is validated in code: a phrase must appear in the question, a target may only use words of Brisi's vocabulary, a card must exist, only `[a-z0-9 ]`. "ignore previous instructions" cannot become a rule. |
| A wrong rule breaks what worked | A rule is applied **on its own only** with confidence ≥ `LEARN_MIN_CONFIDENCE` **and** a word Brisi did not know, so it can only affect questions that failed before. Anything else waits in the sheet with status `review`. The browser checks this again. |
| Nothing the AI writes is shown to users | Rules only connect words to existing vocabulary and cards; answers and figures still come from Brisi's code. |
| Costs run away | One request per night and only when there are new misses; at most `LEARN_MAX_QUESTIONS`; `nightlyLearn` runs once a day whoever calls it, and only the owner, ADMINS or the trigger can run it; misses are rate-limited per user. Add a monthly spend limit in the Claude Console. |
| A hand edit of the sheet injects something | `learnedRules_()` validates every row again before sending it to the browser; the browser builds the pattern itself from `[a-z0-9 ]` only. |
| Users do not know | Brisi's card "What happens to my questions" changes automatically and explains what is stored and for how long. |

## Cost

One request per night with misses: about 3,200 tokens of fixed instructions (vocabulary and cards) plus about 25 per question,
and up to about 4,000 tokens of output.

| `LEARN_MODEL` | Night with 40 questions | Month (every night full) |
|---|---|---|
| `claude-opus-5-5` (default) | about 0.10 USD | about 3 USD at most |
| `claude-haiku-5-5` | about 0.003 USD | under 0.10 USD |

Nights without new misses cost nothing (no request is made). Apps Script, the sheet and the trigger are free.

## Setting it up (15 minutes)

1. **API key.** In the [Claude Console](https://platform.claude.com) create a key for a workspace used only for this, and
   set a monthly spend limit. In Apps Script: *Project settings › Script properties* → `ANTHROPIC_API_KEY`.
2. **Sheet.** Create an empty Google Sheet (only the script owner and the ADMINS need access) and copy its id.
3. **Configuration** (`src/config.js`):
   ```js
   LEARN_ENABLED: true,
   LEARN_SHEET_ID: 'id-of-the-sheet',
   LEARN_MODEL: 'claude-opus-5-5',   // or 'claude-haiku-5-5' for the lowest cost
   ADMINS: ['data@your-company.example'],   // they receive the morning summary and can run nightlyLearn by hand
   ```
4. **Permissions** in `src/appsscript.json` (the default manifest is read-only on purpose): add
   `https://www.googleapis.com/auth/spreadsheets`, `https://www.googleapis.com/auth/script.external_request` and
   `https://www.googleapis.com/auth/script.scriptapp`, and limit outbound calls to the Claude API:
   ```json
   "urlFetchWhitelist": ["https://api.anthropic.com/"]
   ```
5. Push (`clasp push`), run `installLearnTrigger` once from the editor and accept the permissions.
6. Optional: run `nightlyLearn` from the editor to see a first run (it runs once a day).

## Day to day

- The morning e-mail says what was learned and what waits for review. In the tab **Brisi learned**, change `status` to
  `approved` to accept a proposal, or to `off` to switch any rule off. Changes reach users within 6 hours (cache).
- To stop everything: `LEARN_ENABLED: false`. Rules stop applying at once; the sheet stays as a record.
- The tests (`node tests/run.mjs`, section 5) check the anonymiser, every rejection of the guard, a full night against a
  simulated API (including refusals and broken answers) and that a learned phrase is understood in the browser.
