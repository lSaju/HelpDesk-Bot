**English** · [Español](es/APRENDIZAJE.md)

# Nightly learning with Claude (optional)

Brisi is rule-based: predictable and auditable, but a phrasing nobody foresaw gets "I am not sure". This optional module
lets Brisi learn from those questions, and from the answers users reject with "Not this", **every night, on its own, without giving an AI access to anything else**.
It is off by default (`LEARN_ENABLED: false`) and the rest of Brisi works the same with it on or off.

**Not enabled in this repository or in the demo: no API key or account is connected. It is included as a ready, documented option.**

## How it works

```
 day       Brisi is not sure, or the user presses "Not this"
             └─ logBrisiMiss()  → the question, ANONYMISED, goes to the tab "Brisi misses" of LEARN_SHEET_ID
 03:00     nightlyLearn()  (time trigger; by hand only the owner or ADMINS)
             ├─ up to LEARN_MAX_QUESTIONS new questions, one per distinct text, at most 5 from the same person
             ├─ normally ONE request to the Claude API: the questions + Brisi's vocabulary + the titles of its help cards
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
| Personal data leaves the company | Questions are anonymised **before they are stored**: names of agents and offices, e-mails, phone numbers and long numbers are removed; capitalised words Brisi does not know (likely names of clients or streets) become `{name}`, names misspelt by one letter become `{agent}`, and reference codes are removed. Also removed: anything after "password", "clave", "PIN" or "token" (`{secret}`), amounts such as "350.000 €" or "350k" (`{amount}`), 4-digit codes that are not years, links with or without `http` (`{link}`), user names, streets, number plates, and names after words that introduce a person or next to a verb of selling ("cliente juan garcia", "me llamo x", "what did smith sell" → `{name}`). No e-mail or name is kept: only the user's level and a salted hash (secret `LEARN_SALT` in Script properties, created on first use) used only to cap how much one person can log. The demo user (`DEMO_USER_EMAIL`) is never logged. Kept `LEARN_KEEP_DAYS` (30) and then deleted. The anonymiser is **best effort**: it removes what it can recognise (a rare name in lowercase in an unusual sentence can get through), so do not describe the stored questions as anonymous data, keep the sheet restricted and ask users not to type personal data in the chat. |
| Prompt injection in a question | Questions are sent as data and the output is validated in code: a phrase must appear in the question (and never include a placeholder such as `{name}`), a target may only use words of Brisi's vocabulary, a card must exist, only `[a-z0-9 ]`. "ignore previous instructions" cannot become a rule. |
| A wrong rule breaks what worked | A rule is applied **on its own only** with confidence ≥ `LEARN_MIN_CONFIDENCE` **and** a word Brisi did not know **and** a phrase asked by at least `LEARN_AUTO_MIN_SIGHTINGS` (3) **different people** (the same person on several days counts once; punctuation does not matter), so one person cannot teach it anything on their own and it can only affect questions that failed before. Anything else waits in the sheet with status `review`. The browser checks this again and replays its **canary questions** (questions that already work, in both languages): a rule nobody approved that would touch one of them is not applied. |
| Nothing the AI writes is shown to users | Rules only connect words to existing vocabulary and cards; answers and figures still come from Brisi's code. |
| Someone starts the night run from the browser | `google.script.run` can call `nightlyLearn()` with any argument, so a made-up `{ triggerUid }` is not enough: the id must be one of the project's own triggers (`ScriptApp.getProjectTriggers()`) and its function must be `nightlyLearn`. Anyone else must be the owner or one of ADMINS. |
| Costs run away | Normally one request per night (at most 14, see below) and only when there are new misses; at most `LEARN_MAX_QUESTIONS`; `nightlyLearn` runs once a day whoever calls it, and only the owner, ADMINS or the project's trigger can run it; misses are limited per user per hour and per day (`LEARN_MISS_PER_USER_PER_DAY`). A busy API (429, 5xx) or a network error is tried **three times at most** (after 5 and 20 seconds, or what `retry-after` says, up to 60 s); if the night still fails, its questions are tried again on the next two nights and then left as `failed`. An answer cut for length is asked again once with half the questions. If the API declines the batch (`refusal`), it is split in halves until the question to blame is alone (14 requests at most): that one is marked `refused` and never sent again, and the others are learned from as usual. Add a monthly spend limit in the Claude Console (20 USD covers even an Opus model). |
| A hand edit of the sheet injects something | `learnedRules_()` validates every row again before sending it to the browser; the browser builds the pattern itself from `[a-z0-9 ]` only. |
| Users do not know | Brisi's card "What happens to my questions" changes automatically and explains what is stored and for how long. |

## Cost

One request per night with misses: about 3,200 tokens of fixed instructions (vocabulary and cards) plus about 25 per question,
and usually 1,000–4,000 tokens of output (capped at 6,000 by `max_tokens`). A full night (`LEARN_MAX_QUESTIONS`, 40 by default) is therefore about 4,200 input
and at most 6,000 output tokens. Multiply by the per-token prices of the model you choose in `LEARN_MODEL` (by default `claude-haiku-5-5`, the smallest), from the current price list
at [claude.com/pricing](https://claude.com/pricing): with the default model a month is usually cents; with an Opus model, a few dollars.
Even in the worst case (every night full, every night asked again with half the questions) it stays at cents a month with the default model, and **under about 20 USD a month** even with an Opus model:
set a monthly spend limit (for example 20 USD) in the Claude Console, and the bill can never go further.

Nights without new misses cost nothing (no request is made). Apps Script, the sheet and the trigger are free.

## Before enabling it

- **Access.** Enable it only with "Who has access: anyone in the domain". With a public "Anyone" deployment every visitor is the demo user, and those questions are not logged.
- **Scopes.** With "Execute as: Me", the `spreadsheets` scope lets the script edit any sheet the deployer can edit. The code only opens `LEARN_SHEET_ID`, but deploy from an account that owns little else, or review the code before granting it.
- **Refusals.** Larger models (Fable 5, Opus 5, Sonnet 5.5 and later) have a server-side fallback, which the code requests; the Haiku models have none, so for them the parameter is not sent.
- **Quotas are a brake, not a guarantee.** The per-user counters live in `CacheService`, which Google may clear early.

## Setting it up (15 minutes)

1. **API key.** In the [Claude Console](https://platform.claude.com) create a key for a workspace used only for this, and
   set a monthly spend limit. In Apps Script: *Project settings › Script properties* → `ANTHROPIC_API_KEY`.
2. **Sheet.** Create an empty Google Sheet (only the script owner and the ADMINS need access) and copy its id.
3. **Configuration** (`src/config.js`):
   ```js
   LEARN_ENABLED: true,
   LEARN_SHEET_ID: 'id-of-the-sheet',
   LEARN_MODEL: 'claude-haiku-5-5',  // the smallest model: cents a month (a larger one, such as 'claude-opus-5-5', costs about 40 times more)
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
