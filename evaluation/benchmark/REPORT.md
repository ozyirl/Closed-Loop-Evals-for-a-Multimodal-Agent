# Food photo routing and enhancement

**December 14, 2026 · 150 human-labeled photos · 30 dish categories · 60 held-out photos**

The combined Gemini–Jev router matched the reviewer on **51 of 60 photos (85.0%)**. Gemini alone matched on 49 (81.7%). Both flagged five unnecessary edits. The combined router caught two more photos the reviewer wanted edited, bringing recall from 64.7% to 76.5% and F1 from 0.667 to 0.743.

**Recommendation.** Keep the current live routing and retry defaults. Record the combined router alongside future Jev decisions before letting it steer generation. The gain was two correct decisions. A dish-level bootstrap puts the 95% interval for the accuracy difference at −5.0 to +13.3 percentage points, so more data could change the conclusion.

## Routing results

A single reviewer labeled the originals without model predictions on screen. The original 30 photos and 60 new ones formed the development pool. Selection used five-fold validation on the 60 new development photos. Gemini-only fitted models could also use the original 30. The combined model used only the 60 development photos with paired Gemini and Jev outputs. The test set contained 17 ENHANCE and 43 KEEP labels.

| Approach | Development accuracy | Test accuracy | Precision | Recall | F1 | Edit automatically | Hold |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Gemini | 78.3% | 81.7% | 68.8% | 64.7% | 0.667 | 16 | 0 |
| Gemini with overall-score threshold | 73.3% | 75.0% | 53.6% | 88.2% | 0.667 | 28 | 0 |
| Gemini scores with logistic regression | 73.3% | 78.3% | 60.0% | 70.6% | 0.649 | 20 | 0 |
| Gemini with four labeled examples | 71.7% | 83.3% | 88.9% | 47.1% | 0.615 | 9 | 0 |
| Jev defect gate | 63.3% | 55.0% | 38.1% | 94.1% | 0.542 | 37 | 5 |
| **Combined Gemini–Jev logistic regression** | **85.0%** | **85.0%** | **72.2%** | **76.5%** | **0.743** | **17** | **5** |

ENHANCE is positive. Accuracy and F1 include each model's binary proposal for all 60 photos, even when its confidence rule would require review. The selected model would automatically edit 17, keep 38 and hold five. Of the 55 automatic decisions, 47 matched the reviewer. These are offline routing decisions. Image generation costs, throughput and customer impact were not measured on this test set.

The combined model changed eight calls. It corrected fish and chips, tacos, chocolate cake, eggs Benedict and lobster roll. It introduced errors on pho, macaroni and cheese and nachos. Both models scored 19/20 on Foodish. The combined model scored 32/40 on Food-101 compared with 30/40 for Gemini. The earlier 30-photo pilot's threshold gain did not carry over to the new test set.

## Follow-up on lighting, blur and framing

The reviewer highlighted dim food, lost detail, overly tight crops, distant subjects, and competing or cut-off dishes. The revised prompt checks whether a customer can understand the serving at menu-thumbnail size. It allows intentional sides, an out-of-focus background and a clipped plate rim when the meal remains clear.

**Photo 102 (B095, fried rice)** was explicitly identified by the reviewer. Both prompts proposed ENHANCE. The new prompt also returned `too_close` and `retake_needed`. In the opt-in graph this holds the image for a wider original before prompting, editing or publishing. A wider serving cannot be reliably reconstructed from a close-up of grains.

The initial six-way comparison was frozen independently. This follow-up used reviewer feedback after labeling, so it is exploratory. The example above was removed from both sides of the follow-up comparison.

| On the other 59 test photos | Correct | Precision | Recall | F1 | Unnecessary edits | Missed edits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original | 48/59 (81.4%) | 66.7% | 62.5% | 0.645 | 5 | 6 |
| Framing v2 | 48/59 (81.4%) | 72.7% | 50.0% | 0.593 | 3 | 8 |

The new prompt corrected five decisions and introduced five new errors. Its clearest value was identifying retakes. The two retake flags across all 120 new photos were fried rice and chocolate cake. Human labels only distinguished KEEP and ENHANCE, so retake accuracy is unknown. A useful next label is a separate choice between a fixable edit and a new photo.

## Paired retry experiment

The first 12 confident Gemini ENHANCE decisions on the new development photos received one initial edit each. The two strategies shared the first candidate and its QA verdict, then revised independently from the original. All accepted candidates also cleared the final file checks.

| Strategy | By attempt 1 | By attempt 2 | By attempt 3 | Generation calls per strategy |
| --- | ---: | ---: | ---: | ---: |
| Existing prompt revision | 3/12 | 5/12 | 7/12 | 28 |
| Targeted revision | 3/12 | 4/12 | 7/12 | 29 |

The experiment generated 45 distinct candidate records, counting the 12 shared starts once. Targeted revision recovered one case the standard strategy missed and lost one the standard strategy recovered. Each arm recovered four of nine initial misses. This measures cumulative automated acceptance. There was no unchanged-prompt control, so it cannot isolate revision quality from the effect of additional attempts.

## Verification and evidence

The experiment used the repository's services locally with Gemini 3.5 Flash-Lite, Jev (`jev-latest`) and Gemini 3.1 Flash-Lite Image. The local Gemini project hit rate limits and could not generate edits. Assessment resumed from checkpoints. The image experiment and the follow-up prompt used the app's configured Gemini account. No deployment, database changes or image publishing occurred during this expanded study.

- [Protocol and reproduction commands](README.md) and [120 new source records](manifest.json)
- [Fitted classifier weights](https://github.com/ozyirl/evals-server/blob/01106b2c8d143d4e0ca448aff163fc793d1419d0/src/routing/joint-weights.ts) and [evaluation code](study.cjs)
- [Prompt comparison](framing.cjs) and [paired retry verifier](verify-retries.cjs)
- [Original 30-photo pilot](../REPORT.md)

Raw model responses, human labels and image files stay local and are excluded from Git. The server build, 129 backend tests and seven offline tests passed. Replaying the exported shadow weights reproduced all 60 frozen calls and hold flags.
