const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const inputs = require("./manifest.json");
const outcomes = [
  "published_original",
  "published_enhanced",
  "held_for_review",
  "rejected",
  "error",
];
const rate = (n, total) => ({
  n,
  total,
  pct: total ? +((100 * n) / total).toFixed(2) : null,
});
function latency(rows) {
  const t = rows
    .map((r) => r.seconds)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const percentile = (p) => t[Math.ceil(t.length * p) - 1] ?? null;
  return { n: t.length, p50: percentile(0.5), p95: percentile(0.95) };
}
function score(rows) {
  assert(rows.length && rows.length <= inputs.length);
  assert.equal(
    new Set(rows.map((r) => r.runId ?? r.id)).size,
    rows.length,
    "Duplicate run",
  );
  rows.forEach((r, i) => {
    assert.equal(r.id, inputs[i].id, "Unexpected input or order");
    if (r.runId !== undefined)
      assert.match(r.runId, /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i);
    assert(outcomes.includes(r.outcome));
    assert(["KEEP", "ENHANCE", null].includes(r.decision));
    assert(r.decision || r.outcome === "error");
    assert(
      r.seconds === null || (Number.isFinite(r.seconds) && r.seconds >= 0),
    );
    assert(typeof r.verdicts === "string" && /^[FR]*(P|E)?$/.test(r.verdicts));
    if (r.verdicts.length)
      assert(
        r.decision === "ENHANCE" &&
          Number.isInteger(r.budget) &&
          r.budget >= r.verdicts.length,
      );
    if (r.outcome === "published_original")
      assert(r.decision === "KEEP" && !r.verdicts);
    if (r.outcome === "published_enhanced") assert(r.verdicts.endsWith("P"));
  });
  const original = rows.filter((r) => r.outcome === "published_original");
  const attempted = rows.filter((r) => r.verdicts);
  const judged = attempted.filter((r) => /[PFR]/.test(r.verdicts));
  const fixed = judged.filter((r) => r.budget >= 3);
  const firstMiss = fixed.filter((r) => /^[FR]/.test(r.verdicts));
  const countPass = (set, k) =>
    set.filter((r) => r.verdicts.slice(0, k).includes("P")).length;
  const recovery = countPass(firstMiss, 3);
  return {
    submitted: rows.length,
    planned: inputs.length,
    outcomes: Object.fromEntries(
      outcomes.map((o) => [o, rows.filter((r) => r.outcome === o).length]),
    ),
    published: rate(
      rows.filter((r) => r.outcome.startsWith("published_")).length,
      rows.length,
    ),
    keptWithoutGeneration: rate(original.length, rows.length),
    attempted: attempted.length,
    judged: judged.length,
    totalAttempts: attempted.reduce((s, r) => s + r.verdicts.length, 0),
    acceptedAmongAttempted: rate(
      countPass(attempted, Infinity),
      attempted.length,
    ),
    passByK: [1, 2, 3].map((k) => ({
      k,
      ...rate(countPass(fixed, k), fixed.length),
    })),
    liftPercentagePoints: rate(recovery, fixed.length).pct,
    firstMissesRecovered: rate(recovery, firstMiss.length),
    latencySeconds: {
      all: latency(rows),
      original: latency(original),
      attempted: latency(attempted),
    },
  };
}
module.exports = score;
if (require.main === module) {
  const rows = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, process.argv[2] || "pilot.json")),
  );
  console.log(JSON.stringify(score(rows), null, 2));
}
