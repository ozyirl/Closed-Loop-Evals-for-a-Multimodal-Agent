// Local single-reviewer tool. No production writes or tokens.
const { createServer } = require("node:http");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { compare } = require("./calibrate.cjs");
const expanded = process.argv.includes("--expanded");
const manifest = expanded
  ? require("./benchmark/manifest.json")
  : require("./manifest.json");
const output = "benchmark/private";
if (expanded) fs.mkdirSync(__dirname + "/" + output, { recursive: true });
process.chdir(__dirname);
const port = Number(process.env.REVIEW_PORT || (expanded ? 41740 : 41739));
const host = "127.0.0.1:" + port;
const sha = (input) => createHash("sha256").update(input).digest("hex");
const photos = manifest
  .map(({ id, url, sha256 }) => {
    const bytes = fs.readFileSync(".cache/" + sha(url) + ".jpg");
    if (sha(bytes) !== sha256) throw Error("Input checksum mismatch " + id);
    return { id, bytes, sha256 };
  })
  .sort((a, b) => a.sha256.localeCompare(b.sha256));
const labels = expanded
  ? output + "/review-complete.json"
  : "human-labels.json";
function saveReview(byId) {
  if (!expanded) {
    fs.writeFileSync(labels, JSON.stringify(byId, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    fs.writeFileSync(
      "comparison.json",
      JSON.stringify(compare(byId), null, 2) + "\n",
      { mode: 0o600 },
    );
    return;
  }
  const partitions = ["dev", "test"].map((split) => {
    const subset = manifest.filter((row) => row.split === split);
    if (subset.length !== 60) throw Error("Split changed");
    const data = Object.fromEntries(
      subset.map((row) => [row.id, byId[row.id]]),
    );
    return [
      output + "/" + split + "-labels.json",
      JSON.stringify(data, null, 2) + "\n",
    ];
  });
  for (const [file, data] of partitions)
    if (fs.existsSync(file) && fs.readFileSync(file, "utf8") !== data)
      throw Error("Conflicting saved review");
  for (const [file, data] of partitions)
    if (!fs.existsSync(file))
      fs.writeFileSync(file, data, { mode: 0o600, flag: "wx" });
  fs.writeFileSync(
    labels,
    JSON.stringify({ saved: photos.length, at: new Date().toISOString() }) +
      "\n",
    { mode: 0o600, flag: "wx" },
  );
}
function summarize(answers) {
  if (expanded) return { saved: photos.length };
  const { predictions, ...summary } = compare(answers);
  return summary;
}
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  );
  const send = (code, value, type = "application/json") => {
    res.writeHead(code, { "Content-Type": type });
    res.end(type === "application/json" ? JSON.stringify(value) : value);
  };
  if (req.headers.host !== host) return send(403, "Invalid host");
  try {
    if (req.method === "GET") {
      if (req.url === "/")
        return send(
          200,
          fs.readFileSync("review.html"),
          "text/html; charset=utf-8",
        );
      if (req.url === "/review")
        return send(200, {
          count: photos.length,
          expanded,
          report: fs.existsSync(labels)
            ? summarize(JSON.parse(fs.readFileSync(labels)))
            : null,
        });
      const index = req.url.match(/^\/photo\/(\d+)$/)?.[1];
      if (photos[index]) return send(200, photos[index].bytes, "image/jpeg");
    }
    if (req.method === "POST" && req.url === "/finish") {
      if (
        req.headers.origin !== "http://" + host ||
        req.headers["content-type"] !== "application/json"
      )
        return send(403, "Local submissions only");
      if (fs.existsSync(labels))
        return send(409, "This review is already final. Reload to view it.");
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2048) return send(413, "Too large");
      }
      const answers = JSON.parse(body);
      if (
        !Array.isArray(answers) ||
        answers.length !== photos.length ||
        answers.some((x) => !["KEEP", "ENHANCE"].includes(x))
      )
        return send(400, "Label every image first");
      const byId = Object.fromEntries(photos.map((p, i) => [p.id, answers[i]]));
      const report = summarize(byId);
      saveReview(byId);
      return send(200, report);
    }
    return send(404, "Missing");
  } catch (e) {
    console.error(e.message);
    return send(400, "Could not process review. Reload to check status.");
  }
});
server.listen(port, "127.0.0.1", () => console.log("Review on http://" + host));
