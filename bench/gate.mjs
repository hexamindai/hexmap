// The policy gate's cost per tool call (docs/plan/active/PR7_BENCH_SOAK.md). A terminal agent
// runs the gate as a hook: a fresh `node policy-gate.cjs` per call, its stdin the call. Timed
// against `node -e ""` (what any node hook costs), with the starting rules and with 200 more.
//   node bench/gate.mjs [--calls 200]
import fs from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import * as L from "./lib.mjs"

const o = L.args({ calls: 200 })
const dir = L.runDir("gate")
const [project] = L.makeProjects(dir, ["checkout-web"])
fs.mkdirSync(path.join(project, ".hexmap"), { recursive: true })
fs.copyFileSync(
  path.join(L.FIXTURES, "project-policy.yml"),
  path.join(project, ".hexmap", "policy.yml"),
)

/** The app installs the gate and compiles the rules (the user's, plus `extra` more). */
async function compiled(extra) {
  const { s, cfg } = await L.launchApp(path.join(dir, `app-${extra}`), { perf: "" })
  try {
    if (extra) {
      const more = Array.from(
        { length: extra },
        (_, i) =>
          `  - name: Bench rule ${i}\n    decision: ${["allow", "ask", "block"][i % 3]}\n    tools: [Bash]\n    when:\n      command: { ${["starts_with", "contains", "regex"][i % 3]}: "${["deploy-" + i, "--bench-" + i, "^bench" + i + "\\\\b"][i % 3]}" }\n`,
      ).join("")
      fs.appendFileSync(path.join(cfg, "policy.yml"), more)
    }
    // (the project is known once a terminal works in it: its rules compile then)
    await L.newTerminal(s, cfg, project, true)
    const file = path.join(cfg, "policy", "compiled.json")
    for (
      let i = 0;
      i < 60 && !(fs.existsSync(file) && fs.existsSync(path.join(cfg, "policy-gate.cjs")));
      i++
    )
      await s.sleep(500)
    await s.sleep(2000) // (the last save of the compiled rules)
    const out = path.join(dir, `gate-${extra}`)
    fs.mkdirSync(path.join(out, "policy"), { recursive: true })
    fs.copyFileSync(path.join(cfg, "policy-gate.cjs"), path.join(out, "policy-gate.cjs"))
    fs.copyFileSync(file, path.join(out, "policy", "compiled.json"))
    const rules = JSON.parse(fs.readFileSync(file, "utf8"))
    return {
      gate: path.join(out, "policy-gate.cjs"),
      size: fs.statSync(file).size,
      user: rules.user?.length,
    }
  } finally {
    await L.stop(s)
  }
}

const CALLS = [
  ["Bash", { command: "pnpm test" }],
  ["Bash", { command: "git push --force origin main" }],
  ["Bash", { command: "pnpm deploy --prod" }],
  ["Bash", { command: "rm -rf dist && pnpm build 2>/dev/null" }],
  ["Edit", { file_path: `${project}/src/a.ts`, old_string: "a", new_string: "b" }],
  ["Read", { file_path: `${project}/.env.local` }],
]

const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  const q = (p) => Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] * 10) / 10
  return { p50: q(0.5), p95: q(0.95), max: Math.round(s.at(-1) * 10) / 10 }
}

function time(cmd, args, input) {
  const t = process.hrtime.bigint()
  const r = spawnSync(cmd, args, {
    input,
    encoding: "utf8",
    env: { ...process.env, HEXMAP_PANE_ID: "bench" },
  })
  const ms = Number(process.hrtime.bigint() - t) / 1e6
  return { ms, out: r.stdout }
}

const report = {}
try {
  const node = []
  for (let i = 0; i < o.calls; i++) node.push(time("node", ["-e", ""], "").ms)
  report.nodeAlone = stats(node)
  console.log(`node -e "" (any node hook):  ${JSON.stringify(report.nodeAlone)} ms`)
  for (const extra of [0, 200]) {
    const g = await compiled(extra)
    const ms = []
    const decided = {}
    for (let i = 0; i < o.calls; i++) {
      const [tool, input] = CALLS[i % CALLS.length]
      const payload = JSON.stringify({
        hook_event_name: "PreToolUse",
        session_id: "bench",
        cwd: project,
        tool_name: tool,
        tool_input: input,
        tool_use_id: `tu-${i}`,
      })
      const r = time("node", [g.gate], payload)
      ms.push(r.ms)
      const d = /"permissionDecision":"(\w+)"/.exec(r.out ?? "")?.[1] ?? "none"
      decided[`${tool} ${d}`] = (decided[`${tool} ${d}`] ?? 0) + 1
    }
    const k = extra ? `gatePlus${extra}Rules` : "gate"
    report[k] = { ...stats(ms), compiledBytes: g.size, userRules: g.user, decided }
    console.log(
      `policy gate, ${extra ? `${extra} more rules` : "starting rules"}:  ${JSON.stringify(report[k])}`,
    )
  }
  report.gateOwnP50 = Math.round((report.gate.p50 - report.nodeAlone.p50) * 10) / 10
  const checks = [
    ["gate p95 < 150 ms", report.gate.p95 < 150],
    // (the extra rules were compiled: else both runs measured the same rules)
    [
      "the 200 rules were compiled",
      report.gatePlus200Rules.compiledBytes > report.gate.compiledBytes * 3,
    ],
    ["200 more rules add < 10 ms (p50)", report.gatePlus200Rules.p50 - report.gate.p50 < 10],
  ]
  fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify({ report, checks }, null, 1))
  L.report(checks)
  console.log(`report: ${path.join(dir, "report.json")}`)
} catch (e) {
  console.log("GATE FAILED", String(e))
  process.exitCode = 1
}
process.exit()
