/**
 * BRISI CONFIGURATION · EXAMPLE
 * ------------------------------------------------------------------------------------------------
 * Copy this file to  src/config.js  and change the values. src/config.js is in .gitignore:
 * the real configuration (sheet IDs, emails, access list) is NEVER committed.
 *
 * Every value here is an example from the fictitious company "Brisa Homes". The domains use
 * .example (reserved by IANA for documentation): they do not exist and receive no email.
 *
 * Sensitive values: you can also set them as Apps Script "Script properties"
 * (Project settings › Script properties). When present, they override this file:
 *   SPREADSHEET_ID, SUPPORT_EMAIL, DATA_SOURCE
 *
 * Texts shown to users (APP_NAME, SUPPORT_NAME) accept a plain string or one value per language: { en, es }.
 * ------------------------------------------------------------------------------------------------
 */
var BRISI_CONFIG = {
  // ---- Identity (shown in the interface, in the greeting and in the support email)
  COMPANY_NAME: 'Brisa Homes',
  APP_NAME: { en: 'Sales Dashboard', es: 'Panel Comercial' },
  BOT_NAME: 'Brisi',
  TIMEZONE: 'Etc/UTC',              // time zone for dates in emails, e.g. 'Europe/Paris'

  // ---- Language: the interface starts in DEFAULT_LANG; users can switch with the EN/ES button (remembered in the browser).
  //      Brisi understands questions in both languages whatever the interface language is.
  DEFAULT_LANG: 'en',               // 'en' or 'es'

  // ---- Data source
  //   'sample' → bundled synthetic data (src/SampleData.gs). Ideal to try it out or for a demo.
  //   'sheet'  → a Google Sheet with the tabs in SHEETS (import data/sample/*.csv as a template).
  DATA_SOURCE: 'sample',
  SPREADSHEET_ID: 'REPLACE_WITH_YOUR_SHEET_ID',   // only with DATA_SOURCE 'sheet' (the part of the URL between /d/ and /edit)
  SHEETS: { offices: 'Offices', agents: 'Agents', activity: 'Activity' },
  CACHE_SECONDS: 21600,             // server cache (CacheService, max. 6 h). The screens and Brisi share the same read.
  SHIFT_SAMPLE_TO_CURRENT_YEAR: true, // the demo always "lives" in the current year: synthetic data covers the current year and the 3 before
  SHEET_READS_PER_USER_PER_HOUR: 30,   // sheet reads (cache misses) per user per hour: an abuse cap

  // ---- Access: who can get in and what they see. The server ALWAYS filters (Brisi only mirrors the rules to warn early).
  //   ALL    → everything (management)
  //   OFFICE → their office only (office: office id)
  //   AGENT  → their own figures only (agent: agent id)
  ALLOWED_DOMAINS: ['brisahomes.example'],
  DEFAULT_LEVEL: 'NONE',            // domain users not listed in ACCESS: 'NONE' (no access) or 'ALL'. OFFICE and AGENT need an id, so
                                    // as a default they mean no access. Unknown levels, or OFFICE/AGENT without a valid id, are refused.
  ACCESS: {
    'management@brisahomes.example':     { level: 'ALL', name: 'Marina Solís' },
    'ribera.manager@brisahomes.example': { level: 'OFFICE', office: 'RIB', name: 'Raúl Pineda' },
    'puerto.manager@brisahomes.example': { level: 'OFFICE', office: 'PUE', name: 'Teresa Lago' },
    'noa.ferrer@brisahomes.example':     { level: 'AGENT', agent: 'A06', name: 'Noa Ferrer' },
    'lucia.navarro@brisahomes.example':  { level: 'AGENT', agent: 'A01', name: 'Lucía Navarro' },
  },
  // Public demo: if Google does not give the visitor's email (personal account, deployment for "Anyone"),
  // this ACCESS user is used. ONLY works with DATA_SOURCE 'sample'; ignored with real data.
  DEMO_USER_EMAIL: '',              // e.g. 'management@brisahomes.example'

  // ---- Support: "Send the question to the Analytics Team" (BrisiMail.gs). The email is written in DEFAULT_LANG.
  SUPPORT_NAME: { en: 'Analytics Team', es: 'Equipo de Datos' },
  SUPPORT_EMAIL: 'data@brisahomes.example',
  SUPPORT_MAX_PER_HOUR: 10,         // sends per user per hour
  SUPPORT_MAX_PER_DAY: 20,          // sends per user per day
  SUPPORT_MAX_GLOBAL_PER_DAY: 200,  // sends for the whole app per day (protects the deployer's email quota)

  // ---- Administration: who can run maintenance functions (e.g. clearDataCache) from the app.
  //      The script owner always can. Any function without a trailing "_" can be called from the browser,
  //      so maintenance functions check this list.
  ADMINS: [],                       // e.g. ['data@brisahomes.example']

  // ---- Nightly learning with Claude (optional, src/BrisiLearn.gs · docs/LEARNING.md). OFF by default.
  //      The API key is NEVER here: Script property ANTHROPIC_API_KEY. Also add the scopes and urlFetchWhitelist in the guide.
  LEARN_ENABLED: false,
  LEARN_SHEET_ID: '',               // a sheet only the owner and ADMINS can open (tabs are created on the first run)
  LEARN_MODEL: 'claude-haiku-5-5',  // the smallest model: cents a month (a larger one, such as 'claude-opus-5-5', costs about 40 times more)
  LEARN_HOUR: 3,                    // hour of the nightly run (installLearnTrigger)
  LEARN_MAX_QUESTIONS: 40,          // questions per night (caps the cost)
  LEARN_MIN_CONFIDENCE: 0.8,        // below this, a proposal waits for review
  LEARN_AUTO_MIN_SIGHTINGS: 3,      // a rule is learned on its own only if its phrase was asked by 3 different people (one person on several days counts once)
  LEARN_KEEP_DAYS: 30,              // anonymised questions are deleted after this

  // ---- Colours (interface and email). Change the branding without touching the code.
  THEME: { brand: '#0e7c86', brandDark: '#0a5f67', accent: '#f2994a', ink: '#24323a', muted: '#56656d', line: '#e3e8eb' },
};
