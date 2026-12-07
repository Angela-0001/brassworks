# Changelog

All notable changes to this project. The pipeline always writes
rejected.csv, superseded.csv, rule_checks.csv and drafts.jsonl; entries below
note behaviour changes.

## v0.1 - 2026-12-06

First working version: the pipeline runs end to end in offline mode.

- Read and validate every application line; unusable lines go to
  `rejected.csv` with a reason; one bad line never stops the program.
- Person-level deduplication: the latest submission wins, earlier ones go to
  `superseded.csv` with `replaced_by`.
- Rule checks in code for every requested area: `area_open`, `age`
  (including guardian requirements), `induction` (12-month validity),
  `availability` (>= 60 min overlap across time zones). Closed or unknown
  areas get only their `area_open` row. Results in `rule_checks.csv`.
- Deterministic offline drafter writing `drafts.jsonl`: allowed-list tags
  with negation handling, summary, suggested areas with reasons, exact-quote
  evidence, questions for staff, needs_review with reasons.
- `--offline` makes no network calls and needs no key.

## v0.2 - 2026-12-06

- Drafting through any OpenAI-compatible endpoint via `LLM_BASE_URL`,
  `LLM_MODEL`, `LLM_API_KEY`; model output clamped (allowed tags, verified
  quotes, forced needs_review on non-passing checks); fallback to the
  deterministic draft on any model failure.
- Evaluation of the drafting step on the labelled sample: tag/needs_review
  agreement, per-tag precision/recall/F1, failing cases, run-to-run
  stability, per-draft latency -> `output/eval.md`.

## v1.0 - 2026-12-07

- Review web app (Express, no build step): filterable list, application +
  rule results + clearly-labelled draft, decisions (book induction / ask for
  more information / decline with reason) stored separately with full
  history, export to `decisions.csv`.
- Final outputs in `output/` from a run with a model.
- README, DESIGN.md, AI_LOG.md.
