const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { select, paired, labelled } = require("./study.cjs");
const fake = Array.from({ length: 60 }, (_, i) => {
  const y = i % 2 ? "ENHANCE" : "KEEP";
  return {
    id: "sample" + i,
    human: y,
    dish: "dish" + (i % 30),
    scores: {
      lighting: 5 + (i % 2),
      background: 6,
      sharpness: 6,
      composition: 6,
      color: 6,
      overall: 7,
    },
    decision: "KEEP",
    confidence: 0.9,
    examples: "KEEP",
    examplesConfidence: 0.95,
    jev: "KEEP",
    jevConfidence: 0.75,
    defects: {
      blurry: 0.1,
      low_res: 0.4,
      dark: 0.1,
      overexposed: 0.2,
      dull_colour: 0.4,
      cluttered: 0.5,
      badly_framed: 0.2,
    },
  };
});
test("held-out labels cannot affect selection, normalization or predictions", () => {
  const clean = fake.map(({ human, ...row }) => row);
  const a = select([], fake, clean),
    b = select(
      [],
      fake,
      fake.map((r) => ({ ...r, human: "KEEP" })),
    );
  assert.deepEqual(a, b);
  assert.equal(a.selected, "logistic");
  assert.equal(a.validation.logistic.accuracy, 1);
  assert.equal(a.validation.baseline.accuracy, 0.5);
  assert(a.predictions.every((r) => !("human" in r)));
});
test("changing one validation fold leaves its predictions fixed", () => {
  const a = select([], fake, []),
    b = select(
      [],
      fake.map((r, i) => (i % 5 ? r : { ...r, human: "KEEP" })),
      [],
    );
  for (let i = 0; i < 60; i += 5)
    assert.deepEqual(a.cv[i].decisions, b.cv[i].decisions);
});
test("rejects invalid and incomplete label sets", () => {
  assert.throws(() => labelled(fake, {}));
  assert.throws(() => labelled(fake.slice(0, 1), { sample0: "unknown" }));
});
test("paired deltas and cluster interval compare identical predictions to zero", () => {
  const a = select([], fake, []);
  assert.deepEqual(paired(a.cv, "baseline"), {
    corrected: 0,
    regressed: 0,
    deltaPoints: 0,
    interval95: [0, 0],
  });
  assert.equal(paired(a.cv, "logistic").deltaPoints, 50);
});
