# Closed-loop image evaluation · 30-photo pilot

**See the [expanded 150-photo study](benchmark/REPORT.md) for the held-out results.** The pilot below is development evidence. Its threshold improvement did not carry over to the larger test set.

**December 14, 2026 · 30 human-labeled photos · 8 live enhancement runs · 15 generated candidates**

**Routing accuracy increased from 63.3% to 73.3% in five-fold cross-validation.** The calibrated router matched the reviewer on 22 of 30 photos, up from 19. It caught four more photos that needed editing and recommended one unnecessary edit.

The deployed Gemini pipeline kept 22 photos unchanged. Of the eight it edited, four passed automated QA on the first attempt and six passed within three attempts. Feedback-driven retries recovered two of four first-attempt failures. The other two photos reached the retry limit and were withheld.

## Human review and offline routing comparison

A single reviewer marked 19 photos ENHANCE and 11 KEEP. The labeling screen hid the original model calls. Some examples had already been discussed. ENHANCE is the positive class.

| Metric | Original | Calibrated | Change |
| --- | ---: | ---: | ---: |
| Accuracy | 19/30 (63.3%) | 22/30 (73.3%) | +10.0 pp |
| Recall | 8/19 (42.1%) | 12/19 (63.2%) | +21.1 pp |
| Precision | 8/8 (100%) | 12/13 (92.3%) | −7.7 pp |
| F1 | 0.593 | 0.750 | +0.157 |
| Missed edits | 11 | 7 | −4 |
| Unnecessary edits | 0 | 1 | +1 |
| Photos routed to editing | 8 | 13 | +5 |

The calibration corrected four KEEP decisions on ramen, fried rice, eggs Benedict and pho. Grilled salmon was the only new error. All five photos scored 7/10 overall. The calibrated rule would send five more photos through generation, so the original 73% bypass rate applies only to the live baseline.

**How we tested.** Each of five folds selected a rule using 24 labeled photos and predicted the remaining six. Each photo contributed once to the held-out metrics. The options were the original decision or an extra ENHANCE trigger at an overall quality score of 7, 7.5 or 8 and below. Ties favored fewer changes. The original confidence hold and existing ENHANCE decisions were preserved. Four folds chose 7.5 and one chose 7. The rule refit on all 30 labels chose 7.5 for future testing.

**Scope.** The comparison replayed recorded scores locally. It did not deploy a new policy or generate additional images. Only five decisions changed in this small, single-reviewer sample. Test the refitted rule on new photos before claiming a production improvement. The live QA figures below apply to the original router.

With the local `human-labels.json` present, run `node evaluation/calibrate.cjs` to reproduce the paired predictions in `comparison.json`. Both files are excluded from Git.

## What the loop contributed

| Attempt limit | New generations at this step | New passes | Cumulative passes | Cumulative automated QA acceptance |
| --- | ---: | ---: | ---: | ---: |
| 1 | 8 | 4 | 4/8 | 50% |
| 2 | 4 | 1 | 5/8 | 62.5% |
| 3 | 3 | 1 | 6/8 | 75% |

This is a **25 percentage point** increase on the same eight runs. Each later attempt used previous QA feedback. Seven additional generation calls yielded two more accepted edits. The sample does not establish whether revised prompts outperform simply regenerating with the same prompt. No dollars or production savings were measured.

| Photo | Attempt 1 | Attempt 2 | Attempt 3 | Server time | Outcome |
| --- | --- | --- | --- | ---: | --- |
| F06 Chicken wings | Pass | — | — | 14.8 s | Enhanced |
| F08 Pancakes | Fail | Pass | — | 23.9 s | Enhanced |
| F11 Caesar salad | Fail | Fail | Fail | 28.6 s | Rejected |
| F15 Fish and chips | Pass | — | — | 15.1 s | Enhanced |
| F17 Tacos | Fail | Fail | Fail | 29.4 s | Rejected |
| F21 Dumplings | Pass | — | — | 13.4 s | Enhanced |
| F26 Nachos | Fail | Fail | Pass | 31.3 s | Enhanced |
| F30 Hot dog | Pass | — | — | 12.7 s | Enhanced |

**Pancakes demonstrate the feedback loop.** The judge flagged changes to the butter in the first candidate. After revision, preservation rose from 0.50 to 1.00 and improvement from 0.40 to 0.85. The second candidate passed all four score thresholds and the final checks.

**Nachos needed the third attempt.** The first candidate missed the preservation and artifact thresholds. The second preserved the food but scored 0.30 for improvement. The third scored 0.90 for improvement and passed.

**The main failure mode was insufficient improvement.** Across nine failed candidates, eight missed both the improvement and edit-adherence thresholds. None of the six candidates for Caesar salad and tacos reached 0.70 on improvement. A useful next experiment would compare feedback-driven revision with unchanged-prompt retries under the same attempt budget, using independent reviewers to judge fidelity and visible improvement.

## Original live routing and latency

| Path | Photos | p50 | p95 |
| --- | ---: | ---: | ---: |
| All submissions | 30 | 2.72 s | 29.4 s |
| Kept original | 22 | 2.57 s | 2.98 s |
| Enhancement attempted, including rejections | 8 | 15.1 s | 31.3 s |

The app recorded 28/30 published outputs (93.3%), consisting of 22 originals and six edits. Two runs were rejected, zero were held and zero returned technical errors. Publication is the application's terminal state. No downstream customer behavior was measured. Latencies use nearest-rank percentiles on rounded server timings. With eight enhancement runs, the path's p95 is its maximum.

## Scope and verification

- The [live app](https://evals-fe.vercel.app/) used Gemini for routing and QA, with `gemini-3.5-flash-lite` displayed for assessment and `gemini-3.1-flash-lite-image` for generation. The first three photos were included in the batch. The eight enhancement runs each had a three-attempt budget.
- The app showed nine earlier runs before testing and 39 afterward. The final dashboard's 10/13 pass-by-three and three human labels include historical data. The benchmark used only the 30 new run IDs. The 30 new labels were collected locally after the live batch. The deployed dashboard does not contain them.
- The sample includes ten Foodish photos and twenty Food-101 photos. All ten Foodish and twelve Food-101 photos bypassed generation. Source mix matters. A single additional passing enhancement run would move the reported rate by 12.5 percentage points.
- Checksums matched the URLs submitted in order and the transcribed run IDs, decisions, outcomes, latency, verdicts and QA scores. The local server summarizer independently reproduced the outcomes and cumulative passes. All 116 original backend tests passed. After adding calibration, all 120 backend tests and three offline replay tests passed. These tests use fixtures.

See the [protocol](README.md), [frozen inputs](manifest.json), [individual runs and scores](pilot.json) and [metrics](summary.json). With server dependencies installed, run `node evaluation/verify.cjs` from the repository root to recheck the saved results without invoking a model.
