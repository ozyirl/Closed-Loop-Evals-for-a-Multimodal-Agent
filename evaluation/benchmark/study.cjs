const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { createHash } = require("node:crypto");
const sha = (x) => createHash("sha256").update(x).digest("hex");
const manifest = require("./manifest.json");
const { rows: original } = require("../calibrate.cjs");
const {
  fitPolicy,
  decide,
} = require("../../evals-server/src/routing/quality-calibration.ts");
const {
  fitLogistic,
  predictLogistic,
} = require("../../evals-server/src/routing/logistic-gate.ts");
const { confusionOf } = require("../../evals-server/src/evals/eval-summary.ts");
const dir = path.join(__dirname, "private");
const read = (file) => JSON.parse(fs.readFileSync(path.join(dir, file)));
const names = ["baseline", "threshold", "logistic", "examples", "jev", "joint"];
const json = (x) => JSON.stringify(x, null, 2) + "\n";
const lock = (file, data) => {
  const target = path.join(dir, file);
  if (fs.existsSync(target))
    assert.equal(
      fs.readFileSync(target, "utf8"),
      json(data),
      "Frozen output differs: " + file,
    );
  else fs.writeFileSync(target, json(data), { flag: "wx", mode: 0o600 });
};
function inputs(r) {
  const load = (kind) => {
    const raw = read(kind + "/" + r.id + ".json");
    assert.equal(raw.id, r.id);
    assert.equal(raw.kind, kind);
    assert.equal(raw.sha256, r.sha256);
    assert(["KEEP", "ENHANCE"].includes(raw.result.decision));
    assert(raw.result.confidence >= 0 && raw.result.confidence <= 1);
    return raw;
  };
  const a = load("baseline"),
    j = load("jev"),
    e = load("examples");
  assert.equal(a.model, e.model);
  const refs = require("../manifest.json"),
    labels = require("../human-labels.json");
  assert.equal(
    e.referenceDigest,
    sha(
      JSON.stringify(
        ["F02", "F12", "F08", "F24"].map((id) => [
          refs.find((x) => x.id === id).sha256,
          labels[id],
        ]),
      ),
    ),
  );
  return {
    id: r.id,
    dish: r.dish,
    decision: a.result.decision,
    confidence: a.result.confidence,
    scores: a.result.scores,
    defects: j.result.defects,
    jev: j.result.decision,
    jevConfidence: j.result.confidence,
    examples: e.result.decision,
    examplesConfidence: e.result.confidence,
  };
}
function labelled(rows, labels) {
  assert.deepEqual(Object.keys(labels).sort(), rows.map((r) => r.id).sort());
  return rows.map((r) => {
    assert(["ENHANCE", "KEEP"].includes(labels[r.id]));
    return { ...r, human: labels[r.id] };
  });
}
function fit(pilot, train) {
  const pooled = pilot.concat(train);
  return {
    policy: fitPolicy(pooled),
    logistic: fitLogistic(pooled),
    joint: fitLogistic(train, true),
  };
}
function predict(r, m) {
  const decisions = {
    baseline: r.decision,
    threshold: decide(r, m.policy),
    logistic: predictLogistic(r, m.logistic),
    examples: r.examples,
    jev: r.jev,
    joint: predictLogistic(r, m.joint),
  };
  const held = names.filter((n) =>
    n === "jev"
      ? r.jevConfidence < 0.6
      : n === "joint"
        ? r.confidence < 0.6 || r.jevConfidence < 0.6
        : n === "examples"
          ? r.examplesConfidence < 0.6
          : r.confidence < 0.6,
  );
  return { id: r.id, dish: r.dish, decisions, held };
}
function metrics(rows) {
  return Object.fromEntries(
    names.map((n) => {
      const cm = confusionOf(
        rows.map((r) => ({ agent: r.decisions[n], human: r.human })),
      );
      const { truePositive: tp, falsePositive: fp, falseNegative: fn } = cm;
      const f1 = 2 * tp + fp + fn ? (2 * tp) / (2 * tp + fp + fn) : null;
      return [
        n,
        {
          ...cm,
          f1,
          held: rows.filter((r) => r.held.includes(n)).length,
          automaticEdits: rows.filter(
            (r) => !r.held.includes(n) && r.decisions[n] === "ENHANCE",
          ).length,
        },
      ];
    }),
  );
}
function select(pilot, dev, test) {
  const folds = Array.from({ length: 5 }, (_, fold) =>
    fit(
      pilot,
      dev.filter((_, i) => i % 5 !== fold),
    ),
  );
  const cv = dev.map((r, i) => ({
    ...predict(r, folds[i % 5]),
    human: r.human,
  }));
  const validation = metrics(cv);
  const selected = names
    .slice()
    .sort(
      (a, b) =>
        validation[b].accuracy - validation[a].accuracy ||
        validation[b].f1 - validation[a].f1,
    )[0];
  const model = fit(pilot, dev);
  return {
    selected,
    validation,
    model,
    cv,
    predictions: test.map((r) => predict(r, model)),
  };
}
function paired(rows, selected) {
  let corrected = 0,
    regressed = 0,
    seed = 12142026;
  const clusters = new Map();
  for (const r of rows) {
    const delta =
      Number(r.decisions[selected] === r.human) -
      Number(r.decisions.baseline === r.human);
    corrected += Number(delta === 1);
    regressed += Number(delta === -1);
    if (!clusters.has(r.dish)) clusters.set(r.dish, []);
    clusters.get(r.dish).push(delta);
  }
  const groups = Array.from(clusters.values());
  const samples = Array.from({ length: 10000 }, () => {
    let sum = 0,
      n = 0;
    for (let i = 0; i < groups.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      for (const d of groups[Math.floor((seed / 2 ** 32) * groups.length)]) {
        sum += d;
        n++;
      }
    }
    return (100 * sum) / n;
  }).sort((a, b) => a - b);
  return {
    corrected,
    regressed,
    deltaPoints: (100 * (corrected - regressed)) / rows.length,
    interval95: [samples[249], samples[9749]],
  };
}
function main(mode) {
  assert.equal(
    sha(fs.readFileSync(path.join(__dirname, "manifest.json"))),
    "3dfca3b933e0c761237c9788773ca114886be985a7ea01cb91cf443d4ab8b814",
  );
  const pilot = labelled(original, require("../human-labels.json"));
  const dev = labelled(
    manifest.filter((r) => r.split === "dev").map(inputs),
    read("dev-labels.json"),
  );
  const test = manifest.filter((r) => r.split === "test").map(inputs);
  assert.equal(dev.length, 60);
  assert.equal(test.length, 60);
  const report = select(pilot, dev, test);
  if (mode === "freeze") {
    lock("frozen.json", report);
    console.table(report.validation);
    console.log("Selected:", report.selected, sha(json(report)));
    return;
  }
  if (mode !== "score") throw Error("Specify freeze or score");
  const locked = read("frozen.json");
  assert.deepEqual(locked, report);
  const scored = labelled(locked.predictions, read("test-labels.json"));
  const results = {
    selectionHash: sha(json(locked)),
    selected: locked.selected,
    metrics: metrics(scored),
    paired: paired(scored, locked.selected),
    scored,
  };
  lock("held-out.json", results);
  console.table(results.metrics);
  console.log(results.selected, results.paired);
}
if (require.main === module) main(process.argv[2]);
module.exports = { select, paired, metrics, labelled };
