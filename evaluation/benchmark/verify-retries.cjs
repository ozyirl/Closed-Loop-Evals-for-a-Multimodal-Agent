const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const dir = __dirname + "/private/retries/";
const read = (file) => JSON.parse(fs.readFileSync(dir + file));
const cases = require("./manifest.json")
  .filter(
    (r) =>
      r.split === "dev" &&
      (() => {
        const b = read("../baseline/" + r.id + ".json");
        assert.equal(b.sha256, r.sha256);
        return b.result.decision === "ENHANCE" && b.result.confidence >= 0.6;
      })(),
  )
  .slice(0, 12);
const rows = read("summary.json");
assert.deepEqual(
  rows.map((r) => r.id),
  cases.map((r) => r.id),
);
const seen = new Set();
const report = {};
for (const arm of ["standard", "targeted"]) {
  const path = rows.map((r) => r[arm]);
  for (const r of rows) {
    const { verdicts, final } = r[arm];
    assert(/^(P|FP|FFP|FFF)$/.test(verdicts));
    for (const [i, v] of [...verdicts].entries()) {
      const root = r.id + "-" + (i === 0 ? "shared" : arm) + "-" + (i + 1);
      const { qa, check, candidateHash } = read(root + ".json");
      const buf = Buffer.from(read(root + ".image").data, "base64");
      assert.equal(
        createHash("sha256").update(buf).digest("hex"),
        candidateHash,
      );
      assert.equal(qa.iteration, i + 1);
      assert.equal(qa.judge, "gemini");
      assert.equal(qa.passed, v === "P");
      if (v === "P") assert.equal(check.passed, final);
      seen.add(root);
    }
  }
  report[arm] = {
    n: path.length,
    passes: [1, 2, 3].map(
      (k) => path.filter((x) => x.verdicts.slice(0, k).includes("P")).length,
    ),
    final: path.filter((x) => x.final).length,
    generations: path.reduce((s, x) => s + x.verdicts.length, 0),
  };
}
report.uniqueGenerated = seen.size;
report.newPasses = rows.filter(
  (r) => r.standard.verdicts === "FFF" && r.targeted.verdicts !== "FFF",
).length;
report.lostPasses = rows.filter(
  (r) => r.targeted.verdicts === "FFF" && r.standard.verdicts !== "FFF",
).length;
console.log(JSON.stringify(report, null, 2));
