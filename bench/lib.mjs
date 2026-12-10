// Shared by the bench scripts (docs/plan/active/PR7_BENCH_SOAK.md): the built app in its own
// profile and a throwaway HOME, throwaway projects, and what's sampled from each process.
import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"

export const BENCH = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.join(BENCH, "..")
// (the benches' own copies of the demo's claude and rules: demo/ isn't in git)
export const FIXTURES = path.join(BENCH, "fixtures")

/** `--name value` flags, with defaults. */
export function args(defaults) {
  const out = { ...defaults }
  const a = process.argv.slice(2)
  for (let i = 0; i < a.length; i++)
    if (a[i].startsWith("--")) {
      const k = a[i].slice(2)
      const v = a[i + 1]
      out[k] = typeof defaults[k] === "number" ? Number(v) : v
      i++
    }
  return out
}

/** A run's folder (bench/.runs/<name>-<time>), its report written there. */
export function runDir(name) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
  const dir = path.join(BENCH, ".runs", `${name}-${stamp}`)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** Throwaway git projects (never the user's repos). */
export function makeProjects(dir, names) {
  return names.map((name) => {
    const p = path.join(dir, name)
    fs.mkdirSync(path.join(p, "src"), { recursive: true })
    execFileSync("git", ["init", "-q", "-b", "main", p])
    fs.writeFileSync(path.join(p, "README.md"), `${name}\n`)
    execFileSync("git", ["-C", p, "add", "."])
    execFileSync("git", [
      "-C",
      p,
      "-c",
      "user.email=a@b",
      "-c",
      "user.name=t",
      "commit",
      "-qm",
      "init",
    ])
    return p
  })
}

/** The built app, in the bench profile; the demo's claude on PATH for chats. */
export async function launchApp(dir, { perf = "probe" } = {}) {
  if (!fs.existsSync(path.join(ROOT, "out", "main"))) {
    console.log("building (npx electron-vite build)…")
    execFileSync("npx", ["electron-vite", "build"], { cwd: ROOT, stdio: "inherit" })
  }
  process.env.PATH = `${FIXTURES}/bin:${process.env.PATH}`
  if (perf) process.env.HEXMAP_PERF = perf
  const { launch } = await import(path.join(ROOT, ".claude/skills/run-hexmap/driver.mjs"))
  const s = await launch({ profile: "bench", scratch: dir })
  const cfg = path.join(dir, "home", ".config", "hexmap-bench")
  fs.copyFileSync(path.join(FIXTURES, "user-policy.yml"), path.join(cfg, "policy.yml"))
  return { s, cfg }
}

/** The panes (terminals) in the saved workspace, in order. */
export async function panes(s, cfg) {
  await s.sleep(900)
  const ws = JSON.parse(fs.readFileSync(path.join(cfg, "workspace.json"), "utf8"))
  const walk = (n) => (n.type === "leaf" ? [n.activeSessionId] : n.children.flatMap(walk))
  return ws.tabs.flatMap((t) => walk(t.root))
}

/** Opens a new terminal tab in `cwd`; its pane id. */
export async function newTerminal(s, cfg, cwd, first) {
  const before = new Set(await panes(s, cfg))
  if (!first) {
    await s.page.locator(".newtab-caret").click()
    await s.sleep(300)
    await s.page.locator(".shell-menu-item").nth(1).dispatchEvent("mousedown")
    await s.sleep(1500)
  }
  const all = await panes(s, cfg)
  const pane = first ? all[0] : all.find((x) => !before.has(x))
  await s.type(`cd ${cwd} && clear\n`)
  await s.sleep(1200)
  return pane
}

/** A Chat session from New session, in `cwd`. */
export async function newChat(s, message, cwd) {
  await s.page.locator(".side-new").click()
  await s.page.getByRole("dialog", { name: "New session" }).waitFor()
  await s.sleep(800)
  await s.page.locator(".ns-start", { hasText: "Claude" }).click()
  const field = s.page.getByPlaceholder("/path/to/a/folder")
  if (await field.count()) {
    await field.fill(cwd)
    await s.sleep(1200)
  }
  const here = s.page.getByLabel(/The project folder/)
  if (await here.count()) await here.click()
  await s.page
    .getByRole("radiogroup", { name: "Open as" })
    .getByRole("radio", { name: "Chat" })
    .click()
  await s.page.getByLabel("First message").fill(message)
  await s.page.getByRole("button", { name: /Start session/ }).click()
  await s.sleep(2500)
}

/** Main-process probes: its event-loop delay (every stall a keystroke would wait behind) and a
 *  forced GC before its heap is read. */
export async function instrument(s, { probe = false } = {}) {
  await s.app.evaluate((_, probe) => {
    const { monitorEventLoopDelay } = process.getBuiltinModule("node:perf_hooks")
    const v8 = process.getBuiltinModule("node:v8")
    v8.setFlagsFromString("--expose-gc")
    globalThis.__benchGc = process.getBuiltinModule("node:vm").runInNewContext("gc")
    // (1 ms: a coarser timer reads as a stall itself, ~10 ms at 10 ms resolution)
    const h = monitorEventLoopDelay({ resolution: 1 })
    h.enable()
    globalThis.__benchLoop = h
    // `probe`: each stall with its time (µs on the clock V8's profiles use), to read what main
    // was doing (with a profile). A 5 ms timer: off otherwise, it would count in main's CPU.
    if (!probe) return
    const stalls = (globalThis.__benchStalls = [])
    let last = process.hrtime.bigint()
    globalThis.__benchProbe = setInterval(() => {
      const now = process.hrtime.bigint()
      const lag = Number(now - last) / 1e6 - 5
      if (lag >= 30) stalls.push({ endUs: Number(now / 1000n), ms: Math.round(lag) })
      last = now
    }, 5).unref()
  }, probe)
  const cdp = await s.page.context().newCDPSession(s.page)
  await cdp.send("HeapProfiler.enable")
  return cdp
}

/** Starts a CPU profile of main (its own inspector, sampling every `ms`): the stalls' stacks. */
export async function startMainProfile(s, ms = 1) {
  await s.app.evaluate(async (_, us) => {
    const { Session } = process.getBuiltinModule("node:inspector")
    const session = new Session()
    session.connect()
    const post = (m, p) =>
      new Promise((res, rej) => session.post(m, p, (e, r) => (e ? rej(e) : res(r))))
    await post("Profiler.enable")
    await post("Profiler.setSamplingInterval", { interval: us })
    await post("Profiler.start")
    // (the stall probe's clock when the profile started: its times map onto the profile's)
    globalThis.__benchProfile = {
      session,
      post,
      hrStartUs: Number(process.hrtime.bigint() / 1000n),
    }
  }, ms * 1000)
}

/** Stops main's profile and writes it (a .cpuprofile, for DevTools) to `file`. */
export async function stopMainProfile(s, file) {
  await s.app.evaluate(async (_, file) => {
    const p = globalThis.__benchProfile
    if (!p) return
    const { profile } = await p.post("Profiler.stop")
    profile.hrStartUs = p.hrStartUs
    process.getBuiltinModule("node:fs").writeFileSync(file, JSON.stringify(profile))
    p.session.disconnect()
  }, file)
}

// Each stretch of `minMs` or more without a break back to the loop (idle), with the functions
// that took most of it (self time; file:line).
/** A main profile's stalls. */
export function stalls(profile, minMs = 50) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]))
  const parent = new Map()
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id)
  // (only "(idle)" is the loop waiting: "(program)" is native work, GC a pause, both stall it)
  const idle = (id) => byId.get(id).callFrame.functionName === "(idle)"
  const frame = (id) => {
    const f = byId.get(id).callFrame
    return `${f.functionName || "(anon)"} ${f.url.split("/").pop()}:${f.lineNumber + 1}`
  }
  const stacks = new Map() // (per node: its top 8 frames, joined once)
  const stack = (id) => {
    let st = stacks.get(id)
    if (st === undefined) {
      const out = []
      for (let x = id; x !== undefined; x = parent.get(x)) out.push(frame(x))
      st = out.slice(0, 8).reverse().join(" > ")
      stacks.set(id, st)
    }
    return st
  }
  const out = []
  let t = profile.startTime
  let run = null
  const close = () => {
    if (run && run.ms >= minMs) {
      const self = [...run.self].sort((a, b) => b[1] - a[1]).slice(0, 4)
      const tops = [...run.tops].sort((a, b) => b[1] - a[1]).slice(0, 3)
      out.push({
        atMin: Math.round(((run.t0 - profile.startTime) / 6e7) * 100) / 100,
        ms: Math.round(run.ms),
        self: self.map(([f, us]) => `${Math.round(us / 1000)} ms ${f}`),
        stacks: tops.map(([st, us]) => `${Math.round(us / 1000)} ms ${st}`),
      })
    }
    run = null
  }
  profile.samples.forEach((id, i) => {
    const dt = profile.timeDeltas[i] ?? 0
    t += dt
    if (idle(id)) return close()
    run ??= { t0: t, ms: 0, self: new Map(), tops: new Map() }
    run.ms += dt / 1000
    const f = frame(id)
    run.self.set(f, (run.self.get(f) ?? 0) + dt)
    const st = stack(id)
    run.tops.set(st, (run.tops.get(st) ?? 0) + dt)
  })
  close()
  return out.sort((a, b) => b.ms - a.ms)
}

// Its window's samples by function (self time), idle included: main free yet the timer late
// means the wait wasn't JS.
/** What main was doing in each stall the probe saw (`instrument`). */
export function stallWindows(profile, list) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]))
  const ts = []
  let t = profile.startTime
  for (const d of profile.timeDeltas) ts.push((t += d))
  const shift = profile.hrStartUs ? profile.startTime - profile.hrStartUs : 0
  return list.map(({ endUs: hrEnd, ms }) => {
    const endUs = hrEnd + shift
    const from = endUs - (ms + 5) * 1000
    const agg = new Map()
    let lo = 0 // (the window's first sample: a binary search, not a scan)
    for (let hi = ts.length; lo < hi;) {
      const mid = (lo + hi) >> 1
      if (ts[mid] < from) lo = mid + 1
      else hi = mid
    }
    for (let i = lo; i < ts.length && ts[i] <= endUs; i++) {
      const id = profile.samples[i]
      const f = byId.get(id).callFrame
      const k = `${f.functionName || "(anon)"} ${f.url.split("/").pop()}:${f.lineNumber + 1}`
      agg.set(k, (agg.get(k) ?? 0) + (profile.timeDeltas[i] ?? 0))
    }
    const top = [...agg].sort((a, b) => b[1] - a[1]).slice(0, 4)
    return {
      atMin: Math.round(((endUs - profile.startTime) / 6e7) * 100) / 100,
      ms,
      what: top.map(([k, us]) => `${Math.round(us / 1000)} ms ${k}`),
    }
  })
}

const MB = (kb) => Math.round((kb / 1024) * 10) / 10

/** One sample: each process's memory and CPU, both heaps after GC, DOM size, main's stalls. */
export async function sample(s, cdp, t0) {
  const procs = await s.app.evaluate(({ app }) =>
    app.getAppMetrics().map((m) => ({
      type: m.type,
      rss: m.memory.workingSetSize,
      cpu: m.cpu.percentCPUUsage,
    })),
  )
  const by = {}
  for (const p of procs) {
    const k =
      p.type === "Browser"
        ? "main"
        : p.type === "Tab"
          ? "renderer"
          : p.type === "GPU"
            ? "gpu"
            : "other"
    by[k] ??= { rss: 0, cpu: 0 }
    by[k].rss += p.rss
    by[k].cpu += p.cpu
  }
  const main = await s.app.evaluate(() => {
    globalThis.__benchGc?.()
    const h = globalThis.__benchLoop
    const out = {
      heap: process.memoryUsage().heapUsed,
      loopP50: h.percentile(50) / 1e6,
      loopP99: h.percentile(99) / 1e6,
      loopMax: h.max / 1e6,
    }
    h.reset()
    return out
  })
  await cdp.send("HeapProfiler.collectGarbage")
  const heap = await cdp.send("Runtime.getHeapUsage")
  const dom = await cdp.send("Memory.getDOMCounters")
  return {
    min: Math.round(((Date.now() - t0) / 60000) * 100) / 100,
    rss: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, MB(v.rss)])),
    cpu: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, Math.round(v.cpu * 10) / 10])),
    mainHeap: MB(main.heap / 1024),
    rendererHeap: MB(heap.usedSize / 1024),
    domNodes: dom.nodes,
    listeners: dom.jsEventListeners,
    loopP50: Math.round(main.loopP50 * 10) / 10,
    loopP99: Math.round(main.loopP99 * 10) / 10,
    loopMax: Math.round(main.loopMax * 10) / 10,
  }
}

/** Growth per hour over the run's second half (the first warms up): least squares. */
export function slopePerHour(points) {
  const half = points.slice(Math.floor(points.length / 2))
  if (half.length < 3) return null
  const n = half.length
  const mx = half.reduce((a, p) => a + p[0], 0) / n
  const my = half.reduce((a, p) => a + p[1], 0) / n
  let num = 0
  let den = 0
  for (const [x, y] of half) {
    num += (x - mx) * (y - my)
    den += (x - mx) ** 2
  }
  return den ? Math.round((num / den) * 60 * 10) / 10 : null // per minute → per hour
}

/** Prints the checks; a failing one (or none ran) makes the exit code 1. */
export function report(checks) {
  for (const [name, ok] of checks) console.log(`${ok ? "PASS" : "FAIL"}  ${name}`)
  if (!checks.length || checks.some(([, ok]) => !ok)) process.exitCode = 1
}

/** Kill the app (its quit guard would ask while terminals are open: never a graceful close). */
export async function stop(s) {
  try {
    s.app.process().kill("SIGKILL")
  } catch {
    /* gone already */
  }
}
