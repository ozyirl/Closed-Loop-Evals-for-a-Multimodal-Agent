const fs = require("node:fs"),
  path = require("node:path"),
  { createHash } = require("node:crypto");
const base = path.resolve(__dirname, "../../evals-server");
const envFile = path.join(base, ".env");
const env = fs.existsSync(envFile)
  ? require("../../evals-server/node_modules/dotenv").parse(
      fs.readFileSync(envFile),
    )
  : {};
for (const key of ["GEMINI_API_KEY", "TYPESAFE_API_KEY"])
  if (!process.env[key] && env[key]) process.env[key] = env[key];
Object.assign(process.env, {
  LANGCHAIN_TRACING_V2: "false",
  LANGSMITH_TRACING: "false",
  GEMINI_MODEL: "gemini-3.5-flash-lite",
  IMAGE_ENHANCER_PROVIDER: "gemini",
  IMAGE_ENHANCER_MODEL: "gemini-3.1-flash-lite-image",
  IMAGE_QA_MODEL: "gemini-3.5-flash-lite",
  IMAGE_PROMPTER_MODEL: "gemini-3.5-flash-lite",
});
require("../../evals-server/node_modules/ts-node").register({
  transpileOnly: true,
  project: path.join(base, "tsconfig.json"),
});
const service = (name) => require(path.join(base, "src", name));
const sha = (v) => createHash("sha256").update(v).digest("hex");
const image = (r) => {
  const buffer = fs.readFileSync(
    path.join(__dirname, "../.cache", sha(r.url) + ".jpg"),
  );
  if (sha(buffer) !== r.sha256) throw Error("Image changed: " + r.id);
  return { buffer, mimeType: "image/jpeg" };
};
const safe = (e) =>
  String(e.message || e)
    .replace(/(key=|AIza)[^\s&]+/gi, "[redacted]")
    .replace(/\S{60,}/g, "…")
    .slice(0, 180);
module.exports = { service, sha, image, safe };
