const { service, sha, image, safe } = require("./runtime.cjs");
const fs = require("node:fs");
const metered = require("./throttle.cjs");
const { ImageQualityService } = service("image-quality/image-quality.service");
const { JevService } = service("jev/jev.service");
const cases = require("./manifest.json");
const refs = require("../manifest.json");
const labels =
  process.argv[2] === "examples" ? require("../human-labels.json") : null;
const examples = !labels
  ? []
  : ["F02", "F12", "F08", "F24"].map((id) => {
      const r = refs.find((x) => x.id === id);
      if (!labels[id] || cases.some((c) => c.sha256 === r.sha256))
        throw Error("Invalid reference");
      return { ...image(r), label: labels[id] };
    });
process.env.IMAGE_QUALITY_PROMPT =
  process.argv[2] === "framing" ? "framing-v2" : "original";
const gemini = new ImageQualityService(),
  jev = new JevService();
const kind = process.argv[2],
  limit = Number(process.argv[3] || cases.length);
if (!["baseline", "examples", "jev", "framing"].includes(kind))
  throw Error("Choose baseline, examples, jev or framing");
const source = kind === "jev" ? jev : gemini;
const out = __dirname + "/private/" + kind;
fs.mkdirSync(out, { recursive: true });
const failed = [];
const queue = cases.slice(0, limit);
const callGemini =
  kind === "framing" && process.env.BENCHMARK_PAID_TIER === "1"
    ? (fn) => fn()
    : metered;
let stop = false,
  count = 0;
async function worker() {
  while (queue.length && !stop) {
    const r = queue.shift(),
      file = out + "/" + r.id + ".json";
    if (fs.existsSync(file)) continue;
    const x = image(r);
    let start = Date.now();
    try {
      const result =
        kind === "jev"
          ? await jev.decide(x)
          : await callGemini(() => {
              start = Date.now();
              return gemini.assessImage(
                x.buffer,
                x.mimeType,
                kind === "examples" ? examples : [],
              );
            });
      if (
        !["ENHANCE", "KEEP"].includes(result.decision) ||
        !Number.isFinite(result.confidence)
      )
        throw Error("Invalid decision");
      const row = {
        id: r.id,
        sha256: r.sha256,
        kind,
        model: source.modelName,
        elapsedMs: Date.now() - start,
        at: new Date().toISOString(),
        result,
      };
      if (kind === "framing") {
        row.promptVersion = gemini.promptVersion;
        row.promptHash = sha(
          service("image-quality/image-quality.prompt").FRAMING_SYSTEM_PROMPT,
        );
      }
      if (kind === "examples")
        row.referenceDigest = sha(
          JSON.stringify(examples.map((x) => [sha(x.buffer), x.label])),
        );
      fs.writeFileSync(file, JSON.stringify(row, null, 2) + "\n", {
        flag: "wx",
        mode: 0o600,
      });
      if (++count % 10 === 0 || count === 1)
        console.log(kind, count, "recorded");
    } catch (e) {
      const message = safe(e);
      failed.push(r.id);
      console.error(kind, r.id, message);
      if (/quota|429|40[123]|invalid key/i.test(message) || failed.length >= 3)
        stop = true;
    }
  }
}
Promise.all(
  Array.from(
    { length: kind === "jev" || callGemini !== metered ? 2 : 1 },
    worker,
  ),
).then(() => {
  console.log(kind, count, "saved", failed.length, "errors");
  if (failed.length) process.exitCode = 1;
});
