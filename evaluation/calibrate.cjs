const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const inputs = require("./manifest.json");
const results = require("./pilot.json");
// The optional local capture maps pilot IDs to real console runs.
const capture = fs.existsSync(path.join(__dirname, "results.json"))
  ? require("./results.json")
  : null;
if (capture)
  assert.deepEqual(
    capture.map(({ runId, ...row }) => row),
    results,
  );
require("../evals-server/node_modules/ts-node").register({
  transpileOnly: true,
  project: path.join(__dirname, "../evals-server/tsconfig.json"),
});
const {
  decide,
  fitPolicy,
  POLICIES,
  REVIEW_FLOOR,
} = require("../evals-server/src/routing/quality-calibration.ts");
const { confusionOf } = require("../evals-server/src/evals/eval-summary.ts");

const quality = fs
  .readFileSync(path.join(__dirname, "quality.txt"), "utf8")
  .trim()
  .split("\n");
assert.equal(quality.length, 30);
const rows = quality.map((line, i) => {
  const [id, ...values] = line.split(" ");
  assert.equal(id, inputs[i].id);
  assert.equal(id, results[i].id);
  assert.equal(values.length, 7);
  const [
    confidence,
    lighting,
    sharpness,
    composition,
    background,
    color,
    overall,
  ] = values.map(Number);
  assert(confidence >= REVIEW_FLOOR && confidence <= 1);
  assert(values.slice(1).every((x) => +x >= 1 && +x <= 10));
  const { decision } = results[i];
  const runId = capture?.[i].runId ?? id;
  return {
    id,
    runId,
    fold: i % 5,
    decision,
    confidence,
    scores: { lighting, sharpness, composition, background, color, overall },
  };
});

function compare(labels) {
  assert.equal(Object.keys(labels).length, rows.length);
  const labelled = rows.map((r) => {
    const human = labels[r.id];
    assert(["ENHANCE", "KEEP"].includes(human), "Incomplete review");
    return { ...r, human };
  });
  const policies = Array.from({ length: 5 }, (_, i) =>
    fitPolicy(labelled.filter((r) => r.fold !== i)),
  );
  const predictions = labelled.map(
    ({ id, runId, fold, decision, human, ...rest }) => ({
      id,
      runId,
      fold,
      human,
      original: decision,
      policy: policies[fold],
      calibrated: decide({ decision, ...rest }, policies[fold]),
    }),
  );
  function metrics(key) {
    const stats = confusionOf(
      predictions.map((r) => ({ agent: r[key], human: r.human })),
    );
    const { truePositive: tp, falsePositive: fp, falseNegative: fn } = stats;
    return {
      ...stats,
      f1: 2 * tp + fp + fn ? (2 * tp) / (2 * tp + fp + fn) : null,
      enhance: tp + fp,
    };
  }
  const original = metrics("original"),
    calibrated = metrics("calibrated");
  const changes = predictions.filter((r) => r.original !== r.calibrated);
  const corrected = changes.filter((r) => r.calibrated === r.human).length;
  const regressed = changes.length - corrected;
  return {
    original,
    calibrated,
    deltaPoints: (100 * (corrected - regressed)) / rows.length,
    corrected,
    regressed,
    policies,
    refitForFutureTesting: fitPolicy(labelled),
    predictions,
  };
}
module.exports = { compare, rows };
if (require.main === module) {
  const input = path.join(__dirname, "human-labels.json");
  if (fs.existsSync(input))
    console.log(
      JSON.stringify(compare(JSON.parse(fs.readFileSync(input))), null, 2),
    );
  else
    for (const p of POLICIES)
      console.log(
        p,
        rows.filter((r) => decide(r, p) === "ENHANCE").length,
        "enhancement decisions. Accuracy pending labels.",
      );
}
