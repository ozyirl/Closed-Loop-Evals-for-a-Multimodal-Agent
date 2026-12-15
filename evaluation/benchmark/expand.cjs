const fs = require("node:fs");
const assert = require("node:assert/strict");
const sharp = require("../../evals-server/node_modules/sharp");
const { pick, grouped, hash } = require("../prepare.cjs");
const original = require("../manifest.json");
const used = new Set(original.map((r) => r.url));
const digests = new Set(),
  fingerprints = [];
async function add(r) {
  const bytes = fs.readFileSync(".cache/" + hash(r.url) + ".jpg");
  assert.equal(hash(bytes), r.sha256);
  const lum = await sharp(bytes)
    .rotate()
    .greyscale()
    .resize(9, 8, { fit: "fill" })
    .raw()
    .toBuffer();
  const bits = Array.from({ length: 64 }, (_, i) => {
    const j = i + Math.floor(i / 8);
    return lum[j] > lum[j + 1];
  });
  if (
    digests.has(r.sha256) ||
    fingerprints.some(
      (prev) => prev.reduce((s, x, i) => s + (x !== bits[i]), 0) <= 6,
    )
  )
    return false;
  fingerprints.push(bits);
  digests.add(r.sha256);
  return true;
}
async function expand() {
  for (const r of original) assert(await add(r));
  const rows = [];
  for (let block = 0; block < 4; block++) {
    for (let i = 0; i < 30; i += 5) {
      const candidates = await Promise.all(
        grouped.slice(i, i + 5).map((g, j) => pick(g, i + j, used)),
      );
      for (let [j, r] of candidates.entries()) {
        used.add(r.url);
        while (!(await add(r))) {
          r = await pick(grouped[i + j], i + j, used);
          used.add(r.url);
        }
        const id = "B" + String(rows.length + 1).padStart(3, "0");
        rows.push({ ...r, id, split: block < 2 ? "dev" : "test" });
      }
      console.log(rows.length, "new photos checked");
    }
  }
  const file = "benchmark/manifest.json",
    data = JSON.stringify(rows, null, 2) + "\n";
  if (fs.existsSync(file)) assert.equal(fs.readFileSync(file, "utf8"), data);
  else fs.writeFileSync(file, data, { flag: "wx" });
  console.log(hash(data));
}
expand().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
