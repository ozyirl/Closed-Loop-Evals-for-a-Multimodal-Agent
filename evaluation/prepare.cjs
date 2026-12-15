// Run with Node after installing evals-server's dependencies. Never calls the agent.
const fs = require("node:fs");
const crypto = require("node:crypto");
const sharp = require("../evals-server/node_modules/sharp");
const { execFileSync } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(require("node:child_process").execFile);
process.chdir(__dirname);
fs.mkdirSync(".cache", { recursive: true });
const foodish = "0a075f24b5095349ddc6022c399a85b1c6e1e19b";
const food101 = "ca43fa0a4be79855e8210cd50f809d45ed379b27";
const hf =
  "https://huggingface.co/datasets/Voxel51/Food101/resolve/" + food101 + "/";
const gh =
  "https://raw.githubusercontent.com/surhud004/Foodish/" + foodish + "/";
const hash = (input) => crypto.createHash("sha256").update(input).digest("hex");
const curl = ["-fsSL", "--retry", "2", "--max-time", "40"];
function index(url, filename) {
  const path = ".cache/" + filename;
  if (!fs.existsSync(path)) execFileSync("curl", [...curl, url, "-o", path]);
  return JSON.parse(fs.readFileSync(path));
}
const catalog = index(
  "https://api.github.com/repos/surhud004/Foodish/git/trees/" +
    foodish +
    "?recursive=1",
  "foodish.json",
);
if (catalog.sha !== foodish || catalog.truncated)
  throw Error("Invalid Foodish index");
const samples = index(hf + "samples.json", "samples.json").samples;
const dishes =
  "ramen sushi fried_rice chicken_wings pancakes french_fries caesar_salad steak waffles fish_and_chips tacos eggs_benedict pho dumplings lobster_roll_sandwich grilled_salmon nachos macaroni_and_cheese chocolate_cake hot_dog".split(
    " ",
  );
const grouped = [];
const folders = [
  ...new Set(
    catalog.tree
      .filter((x) => x.path.endsWith(".jpg"))
      .map((x) => x.path.split("/").at(-2)),
  ),
].sort();
if (folders.length !== 10) throw Error("Invalid category count");
for (const [i, category] of folders.entries()) {
  grouped.push([
    "Foodish",
    category,
    catalog.tree
      .filter(
        (x) =>
          x.path.endsWith(".jpg") &&
          x.path.includes("/" + category + "/") &&
          x.size < 2000000,
      )
      .map((x) => gh + x.path),
  ]);
  for (const dish of dishes.slice(2 * i, 2 * i + 2)) {
    grouped.push([
      "Food-101",
      dish,
      samples
        .filter((x) => x.ground_truth.label === dish)
        .map((x) => hf + x.filepath),
    ]);
  }
}
async function pick([source, dish, urls], i, exclude = new Set()) {
  const id = "F" + String(i + 1).padStart(2, "0");
  const rank = (u) => hash("2026-12-14/" + u);
  for (const url of urls.sort((a, b) => rank(a).localeCompare(rank(b)))) {
    if (exclude.has(url)) continue;
    const file = ".cache/" + hash(url) + ".jpg";
    if (!fs.existsSync(file)) {
      const { stdout } = await run("curl", [
        ...curl,
        url,
        "-o",
        file + ".part",
        "-w",
        "%{content_type}",
      ]);
      if (!stdout.startsWith("image/jpeg"))
        throw Error("Unexpected MIME for " + url);
      fs.renameSync(file + ".part", file);
    }
    const bytes = fs.readFileSync(file);
    const img = sharp(bytes);
    const { format, width, height, exif } = await img.metadata();
    // Exclude files containing the EXIF GPSInfo pointer in either byte order.
    const gps =
      exif?.includes(Buffer.from([0x88, 0x25])) ||
      exif?.includes(Buffer.from([0x25, 0x88]));
    if (
      format !== "jpeg" ||
      Math.min(width, height) < 280 ||
      Math.max(width, height) > 2500 ||
      gps
    )
      continue;
    await img.stats(); // decode full image
    return {
      id,
      source,
      dish,
      url,
      width,
      height,
      bytes: bytes.length,
      sha256: hash(bytes),
    };
  }
  throw Error("No eligible photo for " + dish);
}
async function main() {
  const rows = [];
  for (let i = 0; i < grouped.length; i += 3) {
    rows.push(
      ...(await Promise.all(
        grouped.slice(i, i + 3).map((g, j) => pick(g, i + j)),
      )),
    );
    console.log(
      rows
        .slice(-3)
        .map((r) => r.id + " " + r.dish + " " + r.width + "x" + r.height)
        .join(" | "),
    );
  }
  if (new Set(rows.map((r) => r.sha256)).size !== 30)
    throw Error("Duplicate image");
  const json = JSON.stringify(rows, null, 2) + "\n";
  if (
    fs.existsSync("manifest.json") &&
    fs.readFileSync("manifest.json", "utf8") !== json
  )
    throw Error("Manifest changed, refusing to overwrite");
  fs.writeFileSync("manifest.json", json);
  console.log("Manifest SHA256", hash(json));
}
module.exports = { pick, grouped, hash };
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
