// A big decision log (docs/plan/active/PR7_BENCH_SOAK.md): 30 days, `--rows` decisions. Does
// Activity read it fast, and does main ever stall while Activity polls it (every 10 s)?
//   node bench/activity.mjs [--rows 100000] [--minutes 2]
import fs from "node:fs"
import path from "node:path"
import * as L from "./lib.mjs"

const o = L.args({ rows: 100_000, minutes: 2 })
const dir = L.runDir("activity")
const { s, cfg } = await L.launchApp(dir)

/** 30 days of decisions, like a busy month's (commands and paths, a third yours). */
function writeLog() {
  const log = path.join(cfg, "policy", "log")
  fs.mkdirSync(log, { recursive: true })
  const now = Date.now()
  const per = Math.ceil(o.rows / 30)
  for (let d = 0; d < 30; d++) {
    const at0 = now - d * 86_400_000
    const day = new Date(at0).toISOString().slice(0, 10)
    const lines = []
    for (let i = 0; i < per; i++) {
      // (separate counters: every outcome, tool and agent appears, a third of them yours)
      const you = i % 3 === 0
      const k = Math.floor(i / 3)
      const kind = k % 3 // 0 allowed, 1 blocked (force push), 2 blocked (secrets)
      lines.push(
        JSON.stringify({
          at: at0 - i * 1000,
          project: `/work/project-${i % 6}`,
          rule: you
            ? "Ask before deploying"
            : ["Allow tests, linters and builds", "Block force pushes", "Never read secret files"][
                kind
              ],
          decision: you ? "ask" : ["allow", "block", "block"][kind],
          tool: ["Bash", "Edit", "Read"][k % 3],
          agent: ["claude", "codex", "opencode"][(k + i) % 3],
          summary: `pnpm test --filter package-${i % 40} && echo ${"x".repeat(i % 60)}`,
          ...(you ? { by: "you", answer: i % 2 ? "allowed" : "denied" } : { by: "rule" }),
        }),
      )
    }
    fs.writeFileSync(path.join(log, `${day}.jsonl`), `${lines.join("\n")}\n`)
  }
  let bytes = 0
  for (const f of fs.readdirSync(log)) bytes += fs.statSync(path.join(log, f)).size
  return bytes
}

const time = async (days) =>
  s.page.evaluate(async (days) => {
    const t = performance.now()
    const rows = await globalThis.hexmap.policyActivity(days)
    return { ms: Math.round(performance.now() - t), rows: rows.length }
  }, days)

try {
  await s.sleep(2500)
  const bytes = writeLog()
  console.log(`log: ${o.rows} rows, ${Math.round(bytes / 1e6)} MB over 30 days`)
  const cdp = await L.instrument(s)
  const t0 = Date.now()
  const first = await time(30)
  const again = await time(30) // (cached: unchanged files)
  const today = await time(2) // (Approvals' "answered today")
  console.log(
    `Activity read: first ${JSON.stringify(first)}, again ${JSON.stringify(again)}, 2 days ${JSON.stringify(today)}`,
  )
  await L.sample(s, cdp, t0) // (resets main's loop histogram: what follows is Activity alone)
  await s.page.locator(".side-link", { hasText: "Activity" }).first().click()
  const samples = []
  const until = Date.now() + o.minutes * 60_000
  while (Date.now() < until) {
    await s.sleep(20_000)
    const x = await L.sample(s, cdp, t0)
    samples.push(x)
    console.log(
      `Activity open: loop p99 ${x.loopP99} max ${x.loopMax} ms · heap r ${x.rendererHeap} m ${x.mainHeap} MB · dom ${x.domNodes}`,
    )
  }
  const worst = Math.max(...samples.map((x) => x.loopMax))
  const checks = [
    ["first read < 1.5 s", first.ms < 1500],
    ["a cached read < 300 ms", again.ms < 300],
    ["main loop max < 100 ms while Activity polls", worst < 100],
  ]
  fs.writeFileSync(
    path.join(dir, "report.json"),
    JSON.stringify({ options: o, bytes, first, again, today, samples, checks }, null, 1),
  )
  L.report(checks)
  console.log(`report: ${path.join(dir, "report.json")}`)
} catch (e) {
  console.log("ACTIVITY FAILED", String(e))
  process.exitCode = 1
} finally {
  await L.stop(s)
  process.exit()
}
