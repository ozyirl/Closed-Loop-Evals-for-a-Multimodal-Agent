const { service, sha, image, safe } = require("./runtime.cjs");
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const metered = require("./throttle.cjs");
const { ImagePrompterService } = service(
  "image-prompter/image-prompter.service",
);
const { ImageEnhancerService } = service(
  "image-enhancer/image-enhancer.service",
);
const { ImageQaService } = service("image-qa/image-qa.service");
const { ImagePostProcessService } = service(
  "image-postprocess/image-postprocess.service",
);
const prompter = new ImagePrompterService(),
  enhancer = new ImageEnhancerService();
const judge = new ImageQaService({
  trace: (_ctx, _step, operation) => operation(),
});
const finalizer = new ImagePostProcessService();
const dir = __dirname + "/private/retries/";
fs.mkdirSync(dir, { recursive: true });
const exists = fs.existsSync;
const read = (f) => JSON.parse(fs.readFileSync(f));
const save = (f, x) =>
  fs.writeFileSync(f, JSON.stringify(x, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
const cases = [];
for (const r of require("./manifest.json").filter((x) => x.split === "dev")) {
  const path = __dirname + "/private/baseline/" + r.id + ".json";
  if (!exists(path)) throw Error("Missing development assessment for " + r.id);
  const a = read(path);
  if (a.sha256 !== r.sha256) throw Error("Input mismatch");
  if (a.result.decision === "ENHANCE" && a.result.confidence >= 0.6)
    cases.push([r, a.result]);
  if (cases.length === 12) break;
}
async function pair([r, assessment], index) {
  const original = image(r);
  async function attempt(arm, iteration, prior) {
    const prefix = dir + r.id + "-" + arm + "-" + iteration;
    if (exists(prefix + ".json")) return read(prefix + ".json");
    if (!exists(prefix + ".plan"))
      save(
        prefix + ".plan",
        await metered(() =>
          prior
            ? prompter.revise(
                original.buffer,
                original.mimeType,
                assessment,
                prior.plan,
                prior.qa,
                arm === "targeted",
              )
            : prompter.generate(original.buffer, original.mimeType, assessment),
        ),
      );
    const plan = read(prefix + ".plan");
    if (!exists(prefix + ".image")) {
      const { buffer, mimeType } = await enhancer.enhance({
        ...original,
        prompt: plan,
      });
      save(prefix + ".image", { data: buffer.toString("base64"), mimeType });
    }
    const stored = read(prefix + ".image");
    const enhanced = {
      buffer: Buffer.from(stored.data, "base64"),
      mimeType: stored.mimeType,
      iteration,
    };
    const qa = await metered(() =>
      judge.evaluate({
        original,
        enhanced,
        enhancementPrompt: plan,
        runId: randomUUID(),
        userId: "local-benchmark",
        judge: "gemini",
        needsReview: false,
      }),
    );
    const check = qa.passed
      ? (await finalizer.finalize(original, enhanced)).finalCheck
      : null;
    const result = {
      id: r.id,
      arm,
      iteration,
      plan,
      qa,
      check,
      candidateHash: sha(enhanced.buffer),
      enhancer: enhancer.modelName,
      judge: judge.modelName,
    };
    save(prefix + ".json", result);
    return result;
  }
  const first = await attempt("shared", 1);
  const paths = {};
  for (const arm of index % 2
    ? ["targeted", "standard"]
    : ["standard", "targeted"]) {
    const attempts = [first];
    while (!attempts.at(-1).qa.passed && attempts.length < 3)
      attempts.push(await attempt(arm, attempts.length + 1, attempts.at(-1)));
    paths[arm] = {
      verdicts: attempts.map((x) => (x.qa.passed ? "P" : "F")).join(""),
      final: attempts.at(-1).check?.passed ?? null,
    };
  }
  return { id: r.id, ...paths };
}
async function run() {
  console.log(cases.length, "eligible cases available");
  const rows = [];
  for (const [i, c] of cases.entries()) {
    const row = await pair(c, i);
    console.log(row.id, row.standard.verdicts, row.targeted.verdicts);
    rows.push(row);
  }
  const summary = dir + "summary.json";
  if (exists(summary))
    require("node:assert/strict").deepEqual(read(summary), rows);
  else save(summary, rows);
}
run().catch((e) => {
  console.error(safe(e));
  process.exitCode = 1;
});
