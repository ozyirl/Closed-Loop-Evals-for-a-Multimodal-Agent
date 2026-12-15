# Food-photo evaluation · December 14, 2026

The [expanded study](benchmark/REPORT.md) includes this pilot plus 120 new photos, of which 60 were held out for testing.

## Fixed protocol

Use the [deployed console](https://evals-fe.vercel.app/) with its default Gemini decision and QA path. Run F01–F30 in manifest order, once each. Check F01–F03 for source resolution, logging, provider availability and the attempt budget before scaling. They count toward the 30. Stop for repeated infrastructure errors or a quota issue. Keep failures and report any missing data. Avoid mixing versions or providers. Each run may consume paid model calls and store generated images.

The 30 distinct JPEGs cover 30 dish categories, one photo per category. The ten [Foodish](https://github.com/surhud004/Foodish/tree/0a075f24b5095349ddc6022c399a85b1c6e1e19b) categories alternate with pairs from a [Food-101 subset](https://huggingface.co/datasets/Voxel51/Food101/tree/ca43fa0a4be79855e8210cd50f809d45ed379b27). Food-101 is by Bossard, Guillaumin and Van Gool, ECCV 2014. See both sources for original credits and usage terms. Use these images for evaluation only. Cached images are excluded from Git.

Within each category, rank versioned URLs by a date-seeded SHA-256 digest and take the first eligible image. Limit Foodish inputs to under 2 MB and all dimensions to 280–2500 pixels. Exclude files with a detectable EXIF GPS pointer. Verify MIME, decode and reject duplicate hashes. No quality screening or selection by model response. With the server dependencies installed, run `node evaluation/prepare.cjs` from the repo root to reproduce the set. The frozen manifest digest is `08f72a71175a7c93505b1a999c4443d07df0446c6f149895db0a487f174639e3`.

## Evidence and interpretation

The public [pilot records](pilot.json) omit live run UUIDs. Run `node evaluation/verify.cjs` to reproduce the published summary without credentials. For a separate console run, record each run UUID, input ID, decision, model, displayed server latency, final outcome, attempt budget and ordered verdicts in a separate local file. Use P for passed, F for failed, R for judge review and E for unscored. The following example illustrates the format.

```json
{"id":"F01","runId":"00000000-0000-4000-8000-000000000001","model":"example","decision":"ENHANCE","seconds":26.5,"outcome":"published_enhanced","budget":3,"verdicts":"FP"}
```

Run `node evaluation/score.cjs .cache/new-runs.json` from the repo root on an array of these records. The console lists only the most recent 20 runs and aggregates up to 1,000. Score only the new IDs.

- Count original outputs, enhanced outputs, holds, rejections and errors over all submitted photos. Include main pipeline failures and downstream errors. Report generation bypass only for published originals with no attempts.
- Measure cumulative automated QA acceptance by attempts one, two and three on the same runs with budget ≥3 and at least one verdict. A review or unscored attempt never passes. Also report all attempted runs to expose provider errors. Count recovered first misses separately. Acceptance can precede a failed final check or storage error.
- Use the console's rounded server latency per run, with nearest-rank percentiles and sample sizes. These exclude some persistence and client overhead.
- Dish classes provide no human KEEP or ENHANCE labels. Report human accuracy, precision and recall only after independent review. The sample describes a benchmark, with no basis to infer production traffic, dollar savings, customer opinions or causal impact of prompt revision.

## Human review and calibration

Start `node evaluation/review.cjs` and open http://127.0.0.1:41739 on this computer. Run the preparation script first if the cached photos are missing. Review the 30 originals in hash order using K for KEEP and E for ENHANCE. The page hides model calls and results until all choices are final. Earlier discussion of individual examples can still influence a reviewer. A separate reviewer unaware of past outcomes would reduce that risk.

Finalizing writes local `human-labels.json` and `comparison.json`, excluded from Git. Production labels and model configuration stay unchanged. Recompute with `node evaluation/calibrate.cjs`. Run `node --test evaluation/calibrate.test.cjs` for leakage and validation checks.

**Protocol fixed before collecting labels.** The replay uses original Gemini assessments. Columns in quality.txt are ID, confidence, lighting, sharpness, composition, background, color and overall. The review hold below 0.6 and existing ENHANCE calls stay fixed. Candidate policies keep the original decision or send additional KEEP photos to editing when overall quality is at most 7, 7.5 or 8 out of 10. These alternatives can increase recall and generation volume, and may reduce precision.

Use five folds assigned by zero-based manifest index modulo five. Each fold has two Foodish and four Food-101 images. On each training set of 24, select the highest-accuracy policy, preferring the least intervention on ties. Predict the other six without using their labels. Pool those 30 held-out predictions and compare with the original decisions on the same photos. Report accuracy change in percentage points, fixes and regressions, precision, recall, F1 and proposed edit volume. ENHANCE is positive. Small-sample cross-validation is exploratory. It does not measure changes in generated image quality or latency.

The server accepts an optional `GEMINI_GATE_POLICY` setting of `original` (default), `overall-7`, `overall-7.5` or `overall-8`. The policy refit on all 30 labels is a candidate for fresh testing. No production deployment is part of the local review.
