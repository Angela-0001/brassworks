# AI usage log

AI tools (an AI coding assistant, used interactively throughout) helped with
scaffolding, drafting modules, and the documents. Every line was reviewed,
run and tested by me. Below are places where the AI was wrong or where I
changed what it produced, and how I noticed.

## 1. The wrong npm package for the LLM client

The first `package.json` listed `"open": "^4.73.0"` as the dependency for the
OpenAI-compatible client. `open` is a different package entirely (it opens
URLs in a browser); the SDK is `openai`. I noticed while re-reading the
dependency list before installing, and fixed it - otherwise the pipeline
would have crashed on `import OpenAI from 'open'` at the first model call.

## 2. An invalid object key that crashed the pipeline

The AI generated a keyword map whose keys were bare identifiers, including
`3d_printing:`. That is a syntax error in JavaScript (identifiers cannot
start with a digit), and the whole pipeline failed to start with
`SyntaxError: Invalid or unexpected token`. Fixed by quoting the key
(`'3d_printing':`). Noticing it required actually running `node src/pipeline.js`
- the file looked fine on a quick read.

## 3. A wrong overlap calculation that reported a 1170-minute meeting

The availability check computed `windowEnd = windowStart + toMinutes`,
adding the full "minutes since midnight" value to an instant that already
contained the start time. A 17:30-20:00 window against an 18:00-21:00 slot
was reported as a 1170-minute overlap. I caught it by reading the first
`rule_checks.csv` rows: "best overlap 1170 min" is impossible for a 2.5-hour
slot. The fix anchors both ends to the same day-start instant. This is exactly
why every number in the outputs is checked against the data, not trusted.

## 4. Keyword tagging that matched substrings

The deterministic tagger matched `pla` (a 3D-printing filament) inside the
word "play", `fabric` (textiles) inside "fabrication" (metalwork), and
over-fired on "sensor". The evaluation script exposed it: samples S04, S06,
S12, S19 were over-tagged (e.g. textiles predicted for a barbecue grill).
I replaced the keyword lists with word-boundary regular expressions in a
shared module and re-ran the eval, which went from 83.3% to 96.7% exact
tag-set match. The eval caught what eyeballing the code did not.

## 5. A needs_review flag that fired on almost everyone

The first version derived `needs_review` from "any failed check", which meant
every new applicant without an induction on record was flagged. But a missing
induction is the routine case - the normal staff decision is simply "book an
induction". I redefined the flag: routine missing inductions do not set it;
unclear checks, guardian/age failures, closed or unknown areas, sensitive
disclosures and missing text do. Otherwise the flag would have been useless
noise on the review desk.

## 6. The review app listed applications the pipeline had rejected

The app initially showed every parseable line, including one application id
that appears on two lines (the duplicate pair). The list showed 206 where the
pipeline said 205 current. I caught it by comparing the app's count with the
pipeline log, and fixed the server to show exactly the set that has a draft.

## Where the AI was useful (kept)

The timezone anchoring approach (converting a weekday wall-clock to a UTC
instant through an IANA zone using two offset passes), the CSV writer with
proper quoting, and the shape of the evaluation metrics. All verified by
running the pipeline and checking outputs against the raw data.
