// This exploratory comparison is deliberately independent of model selection.
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { paired, labelled } = require("./study.cjs");
const { confusionOf } = require("../../evals-server/src/evals/eval-summary.ts");
const {
  FRAMING_SYSTEM_PROMPT,
} = require("../../evals-server/src/image-quality/image-quality.prompt.ts");
const hash = createHash("sha256").update(FRAMING_SYSTEM_PROMPT).digest("hex");
const manifest = require("./manifest.json");
const reference = manifest
  .slice()
  .sort((a, b) => a.sha256.localeCompare(b.sha256))[101];
assert.equal(reference.id, "B095");
const all = manifest.map((r) => {
  const a = require("./private/baseline/" + r.id + ".json"),
    b = require("./private/framing/" + r.id + ".json");
  assert.equal(b.promptHash, hash);
  assert.equal(b.promptVersion, "framing-v2");
  assert.equal(a.model, b.model);
  for (const x of [a, b]) {
    assert.equal(x.sha256, r.sha256);
    assert.equal(x.id, r.id);
    assert(["KEEP", "ENHANCE"].includes(x.result.decision));
  }
  return {
    id: r.id,
    dish: r.dish,
    split: r.split,
    decisions: { baseline: a.result.decision, framing: b.result.decision },
    held:
      b.result.confidence < 0.6 || b.result.issues.includes("retake_needed"),
    issues: b.result.issues,
  };
});
function summarize(rows, n) {
  const cm = confusionOf(
    rows.map((r) => ({ agent: r.decisions[n], human: r.human })),
  );
  return {
    ...cm,
    f1:
      (2 * cm.truePositive) /
      (2 * cm.truePositive + cm.falsePositive + cm.falseNegative),
  };
}
const report = {
  promptHash: hash,
  example: all.find((r) => r.id === reference.id),
};
for (const split of ["dev", "test"]) {
  const rows = labelled(
    all.filter((r) => r.split === split),
    require("./private/" + split + "-labels.json"),
  ).filter((r) => r.id !== reference.id);
  report[split] = {
    baseline: summarize(rows, "baseline"),
    framing: summarize(rows, "framing"),
    held: rows.filter((r) => r.held).length,
    paired: paired(rows, "framing"),
  };
  console.log(split, report[split]);
}
const file = __dirname + "/private/framing-report.json";
if (fs.existsSync(file))
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), report);
else
  fs.writeFileSync(file, JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
