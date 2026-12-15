// Compare the isolated cohort to the actual server summary function without a DB or API.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const score = require("./score.cjs");
const data = require("./pilot.json");
const expected = require("./summary.json");
const inputs = require("./manifest.json");
const digest = createHash("sha256")
  .update(readFileSync(path.join(__dirname, "manifest.json")))
  .digest("hex");
assert.equal(
  digest,
  "08f72a71175a7c93505b1a999c4443d07df0446c6f149895db0a487f174639e3",
);
assert.equal(data.length, inputs.length);
assert.deepEqual(score(data), expected);
require("../evals-server/node_modules/ts-node").register({
  transpileOnly: true,
  project: path.join(__dirname, "../evals-server/tsconfig.json"),
});
const {
  summarizeEvals,
  QA_GOAL_THRESHOLDS,
} = require("../evals-server/src/evals/eval-summary.ts");
const rows = data.map((row) => {
  assert.equal(
    row.attempts.map((a) => (a.passed ? "P" : "F")).join(""),
    row.verdicts,
  );
  const attempts = row.attempts.map((a, i) => {
    assert.equal(a.iteration, i + 1);
    const meetsBars = Object.entries(QA_GOAL_THRESHOLDS).every(
      ([goal, min]) => a.scores[goal] >= min,
    );
    // Scores alone cannot guarantee a pass. Other checks include visible improvement.
    if (a.passed) assert(meetsBars && a.confidence >= 0.6);
    return { iteration: a.iteration, qa: { ...a, judge: "gemini" } };
  });
  return {
    status: "completed",
    label: row.decision,
    needsReview: false,
    outcome: row.outcome,
    decider: "gemini",
    humanLabel: null,
    enhancement: attempts.length ? { attempts, maxAttempts: row.budget } : null,
  };
});
const server = summarizeEvals(rows);
assert.deepEqual(server.outcomes, expected.outcomes);
assert.equal(server.runs.total, expected.submitted);
assert.equal(server.confusion.labelled, 0);
assert.equal(server.passAtK.cohort, expected.judged);
assert.deepEqual(
  server.passAtK.overall.map((p) => [p.k, p.passed, p.cohort]),
  expected.passByK.map((p) => [p.k, p.n, p.total]),
);
console.log(
  "Verified frozen manifest, outcomes and pass-by-k against server logic.",
);
console.table(server.passAtK.overall);
for (const [goal, points] of Object.entries(server.passAtK.goals))
  console.log(
    goal,
    points.map((p) => p.passed),
  );

const fs = require("node:fs");
const labelsPath = path.join(__dirname, "human-labels.json");
const comparisonPath = path.join(__dirname, "comparison.json");
if (fs.existsSync(labelsPath) || fs.existsSync(comparisonPath)) {
  const { compare, rows: replayInputs } = require("./calibrate.cjs");
  const labels = JSON.parse(readFileSync(labelsPath, "utf8"));
  const saved = JSON.parse(readFileSync(comparisonPath, "utf8"));
  const replay = compare(labels);
  assert.deepEqual(replay, saved);
  for (const [i, prediction] of replay.predictions.entries()) {
    assert.equal(prediction.id, inputs[i].id);
    assert.equal(prediction.runId, replayInputs[i].runId);
    assert.equal(prediction.original, data[i].decision);
    assert.equal(prediction.human, labels[inputs[i].id]);
  }
  console.log("Verified human labels and held-out routing decisions.");
  console.table({ original: replay.original, calibrated: replay.calibrated });
}
