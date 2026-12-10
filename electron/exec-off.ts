// Runs a command off main's thread: execFile in a worker thread, the result posted back. Spawning
// a process blocks the thread that does it (2–3 ms usually, up to 30 ms in a 20-minute soak, and
// the git and gh polls spawn ~35 a minute): on main, every keystroke and IPC waits behind it.
// Read-only polls only; runs on main, as before, if no worker can start or they keep dying.
import { execFile } from "node:child_process"
import { Worker } from "node:worker_threads"

/** The options a command takes here (all of them cross to the worker as plain data). */
export type ExecOpts = {
  cwd?: string
  env?: NodeJS.ProcessEnv
  timeout?: number
  maxBuffer?: number
  windowsHide?: boolean
}

type Reply = {
  id: number
  stdout: string
  stderr: string
  err?: { message: string; code?: string | number; signal?: string; killed?: boolean }
}

// (CommonJS, evaluated: no file of its own to build or unpack from the asar)
const WORKER = `
const { parentPort } = require("node:worker_threads")
const { execFile } = require("node:child_process")
parentPort.on("message", ({ id, file, args, opts }) => {
  try {
    execFile(file, args, opts, (err, stdout, stderr) =>
      parentPort.postMessage({
        id,
        stdout: String(stdout ?? ""),
        stderr: String(stderr ?? ""),
        err: err && { message: err.message, code: err.code, signal: err.signal, killed: err.killed },
      }),
    )
  } catch (e) {
    return parentPort.postMessage({ id, stdout: "", stderr: "", err: { message: String(e?.message ?? e), code: e?.code } })
  }
})
`

let worker: Worker | null = null
let broken = false // (no worker here, or it keeps dying: run on main, as before)
let deaths = 0 // (workers gone in a row with no reply between)
const MAX_DEATHS = 3
let nextId = 1
type Waiting = { resolve: (r: Reply) => void; reject: (e: Error) => void }
const calls = new WeakMap<Worker, Map<number, Waiting>>() // (each worker's own calls out)

function start(): Worker | null {
  if (worker || broken) return worker
  try {
    const w = new Worker(WORKER, { eval: true })
    const out = new Map<number, Waiting>()
    calls.set(w, out)
    w.unref() // (never keeps the app open)
    w.on("message", (r: Reply) => {
      deaths = 0
      const p = out.get(r.id)
      out.delete(r.id)
      p?.resolve(r)
    })
    let ended = false
    const gone = (e: unknown) => {
      if (ended) return
      ended = true
      if (worker === w) worker = null // the next command starts a fresh one…
      if (++deaths >= MAX_DEATHS) broken = true // …unless they keep dying: main from now on
      for (const p of out.values())
        p.reject(Object.assign(new Error(`exec worker exited: ${String(e)}`), { code: "EWORKER" }))
      out.clear()
    }
    w.on("error", gone)
    w.on("exit", gone)
    w.on("messageerror", gone) // (a reply that can't be read: as lost as the worker)
    worker = w
  } catch {
    broken = true
  }
  return worker
}

// Results and errors as promisify(execFile): an error carries code, signal, killed, stdout,
// stderr. Only for commands that read (git status, diff, rev-parse, gh pr view…): one whose
// worker died is run again, on main. Anything that writes keeps execFile (a write run twice
// could post twice).
/** promisify(execFile) with its spawning done off main's thread. */
export async function execOff(
  file: string,
  args: readonly string[],
  opts: ExecOpts = {},
): Promise<{ stdout: string; stderr: string }> {
  const w = start()
  if (!w) return direct(file, args, opts)
  const out = calls.get(w)!
  const id = nextId++
  const sent = new Promise<Reply>((resolve, reject) => out.set(id, { resolve, reject }))
  try {
    // (main's env as it is now: the worker's own copy is from when it started, and main sets
    // PATH from the login shell later)
    w.postMessage({ id, file, args: [...args], opts: { ...opts, env: opts.env ?? process.env } })
  } catch {
    out.delete(id) // (couldn't be sent, so never ran: on main then)
    return direct(file, args, opts)
  }
  let r: Reply
  try {
    r = await sent
  } catch {
    return direct(file, args, opts) // (its worker went: a read, so run again, on main)
  }
  if (r.err)
    throw Object.assign(new Error(r.err.message), {
      code: r.err.code,
      signal: r.err.signal ?? undefined,
      killed: r.err.killed,
      cmd: [file, ...args].join(" "),
      stdout: r.stdout,
      stderr: r.stderr,
    })
  return { stdout: r.stdout, stderr: r.stderr }
}

/** On main, as before (no worker). */
function direct(
  file: string,
  args: readonly string[],
  o: ExecOpts,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) =>
    execFile(file, [...args], o, (err, stdout, stderr) =>
      err
        ? reject(Object.assign(err, { stdout, stderr }))
        : resolve({ stdout: String(stdout), stderr: String(stderr) }),
    ),
  )
}

/** For tests: end the worker (its calls out run again on main; the next command starts one). */
export async function stopExecWorker(): Promise<void> {
  const w = worker
  worker = null
  await w?.terminate()
  deaths = 0
}
