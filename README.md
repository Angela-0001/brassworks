# Brasswork review tool

**AI drafts, a person decides.** This tool reads makerspace applications,
checks them against the house rules with plain code, drafts a short note with
a language model, and gives staff a small web app in which they make the
decision themselves. Nothing in this pipeline decides anything about an
applicant.

## What's here

- `src/` - the pipeline: validation, deduplication, rule checks, drafting
- `app/` - the review web app (Express + vanilla JS, no build step)
- `eval/` - the evaluation of the drafting step on the labelled sample
- `data/` - the files Brasswork sent (never modified by the tool)
- `output/` - pipeline output, from a run with a model
- `DESIGN.md`, `AI_LOG.md`, `CHANGELOG.md` - the required documents

## Setup

Requires Node.js 18 or newer.

```
npm install
cp .env.example .env    # then fill in the three LLM_* values
```

## Run the pipeline

Offline mode (no network, no key, writes every output file):

```
npm run pipeline -- --input data --output output --offline
```

With a model (any OpenAI-compatible endpoint configured through
`LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` in `.env` or the environment):

```
npm run pipeline -- --input data --output output
```

Outputs in `output/`:

| file | contents |
| --- | --- |
| `rejected.csv` | line_number, application_id, reason |
| `superseded.csv` | application_id, replaced_by |
| `rule_checks.csv` | application_id, area_id, check, result, detail |
| `drafts.jsonl` | one draft object per current application |

## Run the review app

```
npm run app -- --input data --output output --port 3000
```

then open http://localhost:3000. You can filter the list, open an application,
see the raw data, the code-produced rule results and the model's draft
(labelled clearly as a draft), and record a decision: book an induction, ask
for more information, or decline with a reason. Decisions are stored
separately from drafts, with a history of every change, and can be exported to
`decisions.csv` from the header button (also written to the output folder).

## Run the evaluation

```
npm run eval -- --input data --output output --runs 5
```

Writes `output/eval.md`: agreement of our tags and "needs a person" flags with
the staff member's, the cases that go wrong, run-to-run variance, and the time
a draft takes. Add `--offline` to evaluate the deterministic drafter only.

## Model used

The final `output/` files were produced with the settings below (also see
`DESIGN.md`):

- provider/endpoint: **<fill in after the model run>** (`LLM_BASE_URL`)
- model: **<fill in>** (`LLM_MODEL`)
- no key is ever committed; `.env` is git-ignored

Offline mode uses a deterministic keyword drafter; the same code path is the
fallback when the model endpoint is unreachable, so the pipeline never fails
because of the model.

## Screen recording

*(3-minute walkthrough of the review app: <link or file, added before
submission>)*
