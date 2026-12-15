// The assessment, prompt and judge services share the same Gemini text quota.
// Serialize reservations on this machine, including across the two experiments.
const fs = require("node:fs");
const { setTimeout: pause } = require("node:timers/promises");
const file = __dirname + "/private/next-request";
fs.mkdirSync(__dirname + "/private", { recursive: true });
function reserve() {
  const lock = file + ".lock";
  try {
    fs.mkdirSync(lock);
  } catch (e) {
    if (e.code === "EEXIST") return 100;
    throw e;
  }
  try {
    const now = Date.now();
    const next = fs.existsSync(file)
      ? Number(fs.readFileSync(file, "utf8"))
      : now;
    if (next > now) return next - now;
    fs.writeFileSync(file, String(now + 4250));
    return 0;
  } finally {
    fs.rmdirSync(lock);
  }
}
async function metered(call) {
  for (let retry = 0; ; retry++) {
    let wait;
    while ((wait = reserve()) > 0) await pause(wait + Math.random() * 60);
    try {
      return await call();
    } catch (e) {
      if (
        retry === 2 ||
        !(/429/.test(e.message) && /per minute|perminute/i.test(e.message))
      )
        throw e;
      console.warn("Gemini minute limit, cooling down before resuming");
      await pause(65000);
    }
  }
}
module.exports = metered;
