const { test } = require("node:test");
const assert = require("node:assert/strict");
const { compare, rows } = require("./calibrate.cjs");
const fixtures = Object.fromEntries(
  rows.map((r, i) => [r.id, i % 2 ? "ENHANCE" : "KEEP"]),
);
test("rejects missing or malformed labels", () => {
  assert.throws(() => compare({}));
  assert.throws(() => compare({ ...fixtures, F30: "x" }));
});
test("every photo is scored once, with 24 other training examples and no influence from its own label", () => {
  const run = compare(fixtures);
  assert.equal(new Set(run.predictions.map((p) => p.runId)).size, 30);
  for (const [i, r] of rows.entries()) {
    assert.equal(rows.filter((x) => x.fold !== r.fold).length, 24);
    const changed = compare({
      ...fixtures,
      [r.id]: fixtures[r.id] === "KEEP" ? "ENHANCE" : "KEEP",
    });
    assert.equal(run.predictions[i].policy, changed.predictions[i].policy);
    assert.equal(
      run.predictions[i].calibrated,
      changed.predictions[i].calibrated,
    );
  }
});
test("baseline reproduction and exact paired improvement formula", () => {
  const run = compare(fixtures);
  assert.equal(run.original.enhance, 8);
  assert(
    Math.abs(
      (run.calibrated.accuracy - run.original.accuracy) * 100 - run.deltaPoints,
    ) < 1e-8,
  );
});
