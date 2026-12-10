// minmux's own suite on hexmap (docs/architecture/PERF.md): did hexmap slow the terminals?
// HEXMAP_PERF=1 runs it once at launch; main prints its [PERF] line.
//   node bench/suite.mjs
import fs from "node:fs"
import path from "node:path"
import * as L from "./lib.mjs"

const dir = L.runDir("suite")
const { s } = await L.launchApp(dir, { perf: "1" })
const proc = s.app.process()
let out = ""
const done = new Promise((resolve) => {
  const on = (b) => {
    out += b.toString()
    const m = /\[PERF\] (\{.*\})/.exec(out)
    if (m) resolve(JSON.parse(m[1]))
  }
  proc.stdout?.on("data", on)
  proc.stderr?.on("data", on)
})
try {
  const r = await Promise.race([done, s.sleep(240_000).then(() => null)])
  if (!r) throw new Error("no [PERF] line within 4 minutes")
  const metrics = await s.app.evaluate(({ app }) =>
    app
      .getAppMetrics()
      .map((m) => ({ type: m.type, mb: Math.round(m.memory.workingSetSize / 1024) })),
  )
  fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify({ suite: r, metrics }, null, 1))
  console.log(JSON.stringify(r, null, 1))
  console.log(`report: ${path.join(dir, "report.json")}`)
} catch (e) {
  console.log("SUITE FAILED", String(e))
  process.exitCode = 1
} finally {
  await L.stop(s)
  process.exit()
}
