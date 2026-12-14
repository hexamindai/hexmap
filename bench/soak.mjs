// The soak (docs/plan/active/PR7_BENCH_SOAK.md): hexmap under a working day's load for a while,
// sampled every minute. Does memory grow? Does main stall? Does typing slow down?
//   node bench/soak.mjs [--minutes 60] [--every 60] [--agents 12] [--chats 3] [--profile 1]
// --profile 1: a CPU profile of main for the whole run (main.cpuprofile) and its stalls' stacks.
// --nap 0: macOS's App Nap kept off (a window not in front gets its timers delayed: stalls that
// aren't hexmap's).
import fs from "node:fs"
import path from "node:path"
import * as L from "./lib.mjs"

const o = L.args({ minutes: 60, every: 60, agents: 12, chats: 3, typing: 5, profile: 0, nap: 1 })
const dir = L.runDir("soak")
const projects = L.makeProjects(dir, ["checkout-web", "billing-api", "mobile-app", "data-pipeline"])
const { s, cfg } = await L.launchApp(dir)
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ── the load ──
const TOOLS = [
  [
    "Bash",
    () => ({ command: pick(["pnpm test", "git status", "ls src", "pnpm lint", "rm -rf dist"]) }),
  ],
  ["Read", (p) => ({ file_path: `${p}/src/${pick(["a", "b", "c"])}.ts` })],
  [
    "Edit",
    (p) => ({ file_path: `${p}/src/${pick(["a", "b"])}.ts`, old_string: "x", new_string: "y" }),
  ],
  ["Grep", (p) => ({ pattern: "TODO", path: `${p}/src` })],
]

/** One terminal agent: its hook events in a loop (a turn of tools, now and then a sub-agent,
 *  a rule's decision, an ask you answer later), and its transcript growing as Claude's does. */
async function agent(i, pane, cwd, until) {
  const agentKind = i % 5 === 4 ? "codex" : "claude"
  const sid = `${String(i).padStart(8, "0")}-0000-4000-8000-${String(Date.now()).slice(-12)}`
  const transcript = path.join(dir, `t-${i}.jsonl`)
  const base = { session_id: sid, cwd, transcript_path: transcript }
  const H = (ev) => {
    try {
      s.dropHook(pane, { ...base, ...ev }, agentKind)
    } catch {
      /* the app is gone (the run ends) */
    }
  }
  const line = (n) =>
    fs.appendFileSync(
      transcript,
      `${JSON.stringify({
        type: "assistant",
        sessionId: sid,
        uuid: `${sid}-${n}`,
        timestamp: new Date().toISOString(),
        message: {
          model: "claude-opus-5-5",
          role: "assistant",
          content: [{ type: "text", text: "Working on it. ".repeat(20) }],
          usage: {
            input_tokens: 1200,
            cache_read_input_tokens: 30_000 + n * 400,
            output_tokens: 300,
          },
        },
      })}\n`,
    )
  H({ hook_event_name: "SessionStart", source: "startup" })
  let n = 0
  while (Date.now() < until) {
    H({ hook_event_name: "UserPromptSubmit", prompt: `Task ${n}` })
    for (let k = 0; k < 3 + Math.floor(Math.random() * 4) && Date.now() < until; k++) {
      const [tool, input] = pick(TOOLS)
      const id = `tu-${i}-${n}-${k}`
      H({ hook_event_name: "PreToolUse", tool_name: tool, tool_input: input(cwd), tool_use_id: id })
      if (Math.random() < 0.3)
        H({
          hook_event_name: "PolicyDecision",
          tool_use_id: id,
          tool_name: tool,
          decision: pick(["allow", "ask", "block"]),
          rule: "Bench rule",
          rule_source: "user",
        })
      if (Math.random() < 0.08) {
        // an ask: open a while, then answered (the call runs)
        H({ hook_event_name: "PermissionRequest", tool_name: tool, tool_input: input(cwd) })
        H({
          hook_event_name: "Notification",
          notification_type: "permission_prompt",
          message: `Claude needs your permission to use ${tool}`,
        })
        await sleep(15_000 + Math.random() * 15_000)
      }
      if (Math.random() < 0.1) {
        H({ hook_event_name: "SubagentStart", agent_id: `sub-${i}-${n}`, agent_type: "Explore" })
        await sleep(3000)
        H({ hook_event_name: "SubagentStop", agent_id: `sub-${i}-${n}`, agent_type: "Explore" })
      }
      await sleep(2000 + Math.random() * 8000)
      H({ hook_event_name: "PostToolUse", tool_name: tool, tool_use_id: id, tool_response: {} })
      line(n * 10 + k)
    }
    H({ hook_event_name: "Stop" })
    n++
    await sleep(5000 + Math.random() * 20_000)
  }
}

const VIEWS = ["Map", "Approvals", "Activity", "Policies"]

try {
  await s.sleep(2500)
  const cdp = await L.instrument(s, { probe: !!o.profile })
  if (o.profile) await L.startMainProfile(s)
  if (!o.nap)
    await s.app.evaluate(({ powerSaveBlocker }) => powerSaveBlocker.start("prevent-app-suspension"))
  const t0 = Date.now()
  const until = t0 + o.minutes * 60_000
  log(`soak: ${o.agents} terminal agents, ${o.chats} chats, ${o.minutes} min → ${dir}`)

  // terminals, across the projects
  const agentPanes = []
  for (let i = 0; i < o.agents; i++) {
    const cwd = projects[i % projects.length]
    agentPanes.push({ pane: await L.newTerminal(s, cfg, cwd, i === 0), cwd })
  }
  const agents = agentPanes.map((a, i) => agent(i, a.pane, a.cwd, until))
  // chats, looping turns that finish on their own (the demo claude's graph and retry scenes)
  const chatNames = []
  for (let i = 0; i < o.chats; i++) {
    const name = `Speed up the PR graph ${i}`
    await L.newChat(s, name, projects[i % projects.length])
    chatNames.push(name)
  }
  log("load running")

  const samples = []
  const typing = []
  // (always on the Map: each view holds its own DOM, so a sample elsewhere skews the slopes)
  const onMap = async () => {
    await s.page
      .locator(".side-link", { hasText: "Map" })
      .first()
      .click({ timeout: 5000 })
      .catch(() => {})
    await s.sleep(1500)
  }
  const take = async () => {
    await onMap()
    const x = await L.sample(s, cdp, t0)
    samples.push(x)
    log(
      `${x.min} min · rss ${JSON.stringify(x.rss)} · heap r ${x.rendererHeap} m ${x.mainHeap} · dom ${x.domNodes} · loop p99 ${x.loopP99} max ${x.loopMax} ms · cpu ${JSON.stringify(x.cpu)}`,
    )
    fs.writeFileSync(path.join(dir, "samples.json"), JSON.stringify({ samples, typing }, null, 1))
  }
  const typingProbe = async () => {
    const r = await s.page.evaluate(() => globalThis.__hexmapTyping?.(40)).catch(() => null)
    if (r) {
      typing.push({ min: Math.round(((Date.now() - t0) / 60000) * 10) / 10, ...r })
      log(`typing p50 ${r.p50} p95 ${r.p95} ms`)
    }
  }
  await typingProbe() // (the baseline, the load just started)
  await take()
  let nextSample = Date.now() + o.every * 1000
  let nextTyping = Date.now() + o.typing * 60_000
  let step = 0
  while (Date.now() < until) {
    // what you'd do: switch views, open sessions, send chats
    const v = step % 6
    try {
      if (v < 4)
        await s.page.locator(".side-link", { hasText: VIEWS[v] }).first().click({ timeout: 5000 })
      else if (v === 4) {
        const name = chatNames[step % chatNames.length]
        const tab = s.page.locator(".tab", { hasText: name })
        if (!(await tab.count())) throw new Error(`no tab for chat "${name}"`)
        await tab.first().dispatchEvent("mousedown", {}, { timeout: 5000 })
        await s.sleep(800)
        const box = s.page.locator("textarea[aria-label^='Message']").first()
        await box.fill(step % 12 === 4 ? "Add retries with backoff" : "Speed up the PR graph again")
        await box.press("Enter")
      } else {
        const n = await s.page.locator(".tab").count()
        await s.page
          .locator(".tab")
          .nth(step % n)
          .dispatchEvent("mousedown", {}, { timeout: 5000 })
      }
    } catch (e) {
      log(`step ${v} skipped:`, String(e).split("\n")[0])
    }
    step++
    await s.sleep(15_000)
    if (Date.now() >= nextSample) {
      await take()
      nextSample += o.every * 1000
    }
    if (Date.now() >= nextTyping) {
      await typingProbe()
      nextTyping += o.typing * 60_000
    }
  }
  await take()
  await typingProbe()
  await Promise.race([Promise.all(agents), s.sleep(5000)])
  let stalls = null
  if (o.profile) {
    // (stopped, and the probe with it, before the idle minute: their own CPU isn't hexmap's)
    const file = path.join(dir, "main.cpuprofile")
    await L.stopMainProfile(s, file)
    await s.app.evaluate(() => clearInterval(globalThis.__benchProbe))
    stalls = L.stalls(JSON.parse(fs.readFileSync(file, "utf8")), 40)
    fs.writeFileSync(path.join(dir, "stalls.json"), JSON.stringify(stalls, null, 1))
    log(`main stalls ≥ 40 ms: ${stalls.length} (stalls.json, main.cpuprofile)`)
    for (const x of stalls.slice(0, 8)) log(`  ${x.ms} ms at ${x.atMin} min: ${x.self[0]}`)
    // the probe's stalls (timer late ≥ 30 ms), each with what main ran meanwhile
    const seen = await s.app.evaluate(() => globalThis.__benchStalls ?? [])
    const windows = L.stallWindows(JSON.parse(fs.readFileSync(file, "utf8")), seen)
    fs.writeFileSync(path.join(dir, "stall-windows.json"), JSON.stringify(windows, null, 1))
    log(`timer stalls ≥ 30 ms: ${windows.length} (stall-windows.json)`)
    for (const x of [...windows].sort((a, b) => b.ms - a.ms).slice(0, 8))
      log(`  ${x.ms} ms at ${x.atMin} min: ${x.what.join(" · ")}`)
  }

  // idle: the agents stopped, the Map shown, nothing moving for a minute (CPU over that minute)
  await s.page
    .locator(".side-link", { hasText: "Map" })
    .first()
    .click()
    .catch(() => {})
  await s.sleep(30_000) // (the last events and chat turns settle)
  await L.sample(s, cdp, t0) // (starts the CPU window)
  await s.sleep(60_000)
  const idleSample = await L.sample(s, cdp, t0)
  const idleCpu =
    Math.round(((idleSample.cpu.main ?? 0) + (idleSample.cpu.renderer ?? 0)) * 10) / 10
  log(`idle, Map shown: cpu main + renderer ${idleCpu}% · ${JSON.stringify(idleSample.cpu)}`)

  // ── the verdict ──
  const series = (f) => samples.map((x) => [x.min, f(x)])
  const total = (x) => Object.values(x.rss).reduce((a, b) => a + b, 0)
  const base = typing[0]?.p95 ?? null
  const worstTyping = Math.max(...typing.slice(1).map((t) => t.p95), 0)
  const verdict = {
    rendererHeapPerHour: L.slopePerHour(series((x) => x.rendererHeap)),
    mainHeapPerHour: L.slopePerHour(series((x) => x.mainHeap)),
    totalRssPerHour: L.slopePerHour(series(total)),
    domNodesPerHour: L.slopePerHour(series((x) => x.domNodes)),
    loopP99Worst: Math.max(...samples.map((x) => x.loopP99)),
    loopMaxWorst: Math.max(...samples.map((x) => x.loopMax)),
    typingP95Base: base,
    typingP95Worst: worstTyping,
    lastRss: samples.at(-1)?.rss,
    idleCpu,
    cpuMean: Object.fromEntries(
      ["main", "renderer", "gpu"].map((k) => [
        k,
        Math.round((samples.reduce((a, x) => a + (x.cpu[k] ?? 0), 0) / samples.length) * 10) / 10,
      ]),
    ),
  }
  const checks = [
    [
      "renderer heap growth < 5 MB/h",
      verdict.rendererHeapPerHour !== null && verdict.rendererHeapPerHour < 5,
    ],
    ["main heap growth < 5 MB/h", verdict.mainHeapPerHour !== null && verdict.mainHeapPerHour < 5],
    [
      "total RSS growth < 30 MB/h",
      verdict.totalRssPerHour !== null && verdict.totalRssPerHour < 30,
    ],
    ["main loop p99 < 20 ms", verdict.loopP99Worst < 20],
    ["main loop max < 100 ms", verdict.loopMaxWorst < 100],
    ["idle CPU (main + renderer, Map shown) < 2 %", idleCpu < 2],
    ["typing p95 < 2× baseline", base !== null && worstTyping < Math.max(2 * base, base + 5)],
  ]
  fs.writeFileSync(
    path.join(dir, "report.json"),
    JSON.stringify({ options: o, verdict, checks, samples, typing, idleSample }, null, 1),
  )
  console.log(`\nVERDICT ${JSON.stringify(verdict, null, 1)}`)
  L.report(checks)
  console.log(`report: ${path.join(dir, "report.json")}`)
} catch (e) {
  console.log("SOAK FAILED", String(e))
  process.exitCode = 1
  console.log(await s.shot("soak-failure"))
} finally {
  await L.stop(s)
  process.exit()
}
