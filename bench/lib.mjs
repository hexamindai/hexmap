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
export async function instrument(s) {
  await s.app.evaluate(() => {
    const { monitorEventLoopDelay } = process.getBuiltinModule("node:perf_hooks")
    const v8 = process.getBuiltinModule("node:v8")
    v8.setFlagsFromString("--expose-gc")
    globalThis.__benchGc = process.getBuiltinModule("node:vm").runInNewContext("gc")
    // (1 ms: a coarser timer reads as a stall itself, ~10 ms at 10 ms resolution)
    const h = monitorEventLoopDelay({ resolution: 1 })
    h.enable()
    globalThis.__benchLoop = h
  })
  const cdp = await s.page.context().newCDPSession(s.page)
  await cdp.send("HeapProfiler.enable")
  return cdp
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
