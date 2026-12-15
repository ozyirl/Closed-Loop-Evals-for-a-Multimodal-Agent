const assert = require("node:assert/strict");
require("../calibrate.cjs");
const {
  jointShadow,
} = require("../../evals-server/src/routing/joint-shadow.ts");
const {
  JOINT_WEIGHTS,
} = require("../../evals-server/src/routing/joint-weights.ts");
const frozen = require("./private/frozen.json");
assert.deepEqual(JOINT_WEIGHTS, frozen.model.joint);
assert.equal(frozen.predictions.length, 60);
for (const row of frozen.predictions) {
  const image = require("./private/baseline/" + row.id + ".json");
  const jev = require("./private/jev/" + row.id + ".json");
  assert.equal(image.model, "gemini-3.5-flash-lite");
  assert.equal(jev.model, "jev-latest");
  const shadow = jointShadow(image.result, jev.result);
  assert.equal(shadow.decision, row.decisions.joint);
  assert.equal(shadow.needsReview, row.held.includes("joint"));
  assert.equal(
    jointShadow(image.result, { ...jev.result, defects: {} }),
    undefined,
  );
}
console.log(
  "All 60 shadow predictions and hold flags match the frozen benchmark.",
);
