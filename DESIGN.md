# Design notes

## How it works

The pipeline (`src/pipeline.js`) runs in one pass:

1. **Read and validate** every line of `applications.jsonl`. A line is usable
   if it is a JSON object with a unique `application_id`, an applicant name,
   at least one contact method (email or phone) and at least one requested
   area. Unusable lines go to `rejected.csv` with the reason; the program
   never stops because of one bad line.
2. **Deduplicate.** A person is identified by normalised email, falling back
   to normalised phone. Their latest submission (by `submitted_at`, ties
   broken by line order) replaces earlier ones; earlier ids go to
   `superseded.csv` with `replaced_by`.
3. **Check the rules in code** (never the model) for every requested area:
   `area_open` (status in `areas.json`; unknown or closed areas get only this
   row), `age` (from `date_of_birth` against `min_age`/`guardian_below`, judged
   on the export date; a missing or unusable birth date is "unclear", never
   guessed from `stated_age`), `induction` (the area's induction on record and
   completed within 12 months), and `availability` (an applicant window
   overlapping an open slot by at least 60 minutes, both converted to UTC
   instants through their IANA zones; a missing timezone or an uninterpretable
   window is "unclear").
4. **Draft a note** for each current application: with the model when
   configured, deterministically offline otherwise. Every draft carries
   `drafted_by` (`llm` / `offline` / `offline-fallback`) so a reviewer always
   knows who wrote what they are reading.

The review app reads the input data and the pipeline outputs, never writes to
them. Staff decisions live in their own store with a full history of changes
and export to `decisions.csv`.

## What we send to the model and why

A single chat-completions call per application with:
the applicant's name, date of birth and stated age; the guardian if any; the
requested areas; the availability windows; the free-text experience and
project idea; the inductions on record; and the **already-computed rule
results** (area/check/result/detail).

Reasons: the model needs the text to draft a meaningful summary and to pick
evidence quotes, and it needs the rule results to set `needs_review` without
re-deriving the rules. We deliberately do **not** send contact details or the
emergency contact - the note never needs them. The model's output is
constrained to strict JSON and is clamped before writing: tags are filtered to
the allowed list, evidence quotes are kept only if they are character-for-character
substrings of the source field, and any non-passing rule check forces
`needs_review` to true regardless of what the model said. If the model fails,
times out or returns garbage, the deterministic draft is used and marked
`offline-fallback`.

In offline mode there is no client, no key and no network at all; a keyword
drafter with negation handling ("I don't want woodwork", "here I only want to
weld") produces the notes.

## What the tool leaves to a person

Everything that matters. The tool never approves, rejects or ranks anyone.
It surfaces facts (rule results, quoted evidence) and drafts language; the
decision - book an induction, ask for more information, decline with a reason
- is recorded only by a staff member in the review app, separately from the
draft, with history. Cases the tool marks `needs_review` (unclear rules,
sensitive disclosures, unknown areas) are prompts to read, not verdicts.

## What it does not handle

- The tool cannot verify identity or age: `date_of_birth` is taken at face
  value; when it is missing, the age check is "unclear" for a person to
  resolve - `stated_age` is shown but never trusted.
- It cannot judge competence or intent in free text; it can only quote it.
- Overnight availability windows (e.g. 21:00-00:00) are reported "unclear"
  rather than interpreted.
- The model drafting is non-deterministic; the evaluation in `output/eval.md`
  measures how much it varies between runs.
- Duplicate people are matched by email/phone; if the same person applies
  twice with different contact details, they appear as two people.
