# Drafting evaluation

Mode: offline (deterministic drafter, no network)
Sample: 30 labelled applications, 5 run(s).
Every number below is computed by eval/run_eval.js.

## Agreement with the staff member (run 1)

| measure | value |
| --- | --- |
| exact tag-set match | 29/30 (96.7%) |
| micro precision over tags | 97.7% |
| micro recall over tags | 100.0% |
| micro F1 over tags | 98.8% |
| macro F1 over tags | 99.2% |
| needs_review agreement | 30/30 (100.0%) |
| needs_review precision | 100.0% |
| needs_review recall | 100.0% |

## Per-tag breakdown (run 1)

| tag | expected | predicted | correct | precision | recall | F1 |
| --- | --- | --- | --- | --- | --- | --- |
| 3d_printing | 6 | 6 | 6 | 100.0% | 100.0% | 100.0% |
| electronics | 6 | 6 | 6 | 100.0% | 100.0% | 100.0% |
| metalwork | 6 | 6 | 6 | 100.0% | 100.0% | 100.0% |
| repair | 9 | 10 | 9 | 90.0% | 100.0% | 94.7% |
| software | 5 | 5 | 5 | 100.0% | 100.0% | 100.0% |
| textiles | 5 | 5 | 5 | 100.0% | 100.0% | 100.0% |
| woodworking | 5 | 5 | 5 | 100.0% | 100.0% | 100.0% |

## Cases that go wrong (run 1)

A case is listed when the tag set or the needs_review flag differs from the staff member's.

| sample | expected tags | our tags | expected needs_review | our needs_review | run | what differed |
| --- | --- | --- | --- | --- | --- | --- |
| S12 | electronics, metalwork | electronics, metalwork, repair | false | false | 1 | tags |

## Run-to-run stability

| measure | value |
| --- | --- |
| samples with identical tags in all 5 runs | 30/30 (100.0%) |
| samples with identical needs_review in all 5 runs | 30/30 (100.0%) |
| macro F1 across runs | 99.2 , 99.2 , 99.2 , 99.2 , 99.2 |
| macro F1 mean +/- sd | 99.2% +/- 0.0 |
| exact-match rate across runs | 96.7 , 96.7 , 96.7 , 96.7 , 96.7 |

## Time per draft

| measure | value |
| --- | --- |
| total drafts timed | 150 |
| mean per draft | 0 ms |
| median per draft | 0 ms |
| slowest draft | 4 ms |
| fastest draft | 0 ms |
| wall clock, run 1 (30 samples) | 8 ms |
