// Runs a command off main's thread: execFile in a worker thread, the result posted back. Spawning
// a process blocks the thread that does it (2–3 ms usually, up to 30 ms in a 20-minute soak, and
// the git and gh polls spawn ~35 a minute): on main, every keystroke and IPC waits behind it.
// Same results and errors as promisify(execFile); runs on main, as before, if no worker can start.
import { execFile } from "node:child_process"
import { Worker } from "node:worker_threads"

/** The options a command takes here (all of them cross to the worker as plain data). */
export type ExecOpts = {
  cwd?: string
  env?: NodeJS.ProcessEnv
  timeout?: number
  maxBuffer?: number
  windowsHide?: boolean
  input?: string // written to its stdin, which then closes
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
  const { input, ...o } = opts
  let child
  try {
    child = execFile(file, args, o, (err, stdout, stderr) =>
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
  if (input !== undefined) {
    child.stdin?.on("error", () => {})
    child.stdin?.end(input)
  }
})
`

let worker: Worker | null = null
let broken = false // (no worker here: run on main, as before)
let nextId = 1
const pending = new Map<number, { resolve: (r: Reply) => void; reject: (e: Error) => void }>()

function start(): Worker | null {
  if (worker || broken) return worker
  try {
    const w = new Worker(WORKER, { eval: true })
    w.unref() // (never keeps the app open)
    w.on("message", (r: Reply) => {
      const p = pending.get(r.id)
      pending.delete(r.id)
      p?.resolve(r)
    })
    const gone = (e: unknown) => {
      if (worker !== w) return
      worker = null // the next command starts a fresh one
      for (const [id, p] of pending) {
        pending.delete(id)
        p.reject(Object.assign(new Error(`exec worker exited: ${String(e)}`), { code: "EWORKER" }))
      }
    }
    w.on("error", gone)
    w.on("exit", gone)
    worker = w
  } catch {
    broken = true
  }
  return worker
}

/** promisify(execFile), its spawning done off main: `{ stdout, stderr }`, or rejects with an error
 *  carrying `code`, `signal`, `killed`, `stdout` and `stderr` as execFile's does. */
export async function execOff(
  file: string,
  args: readonly string[],
  opts: ExecOpts = {},
): Promise<{ stdout: string; stderr: string }> {
  const w = start()
  if (!w) return direct(file, args, opts)
  const id = nextId++
  const r = await new Promise<Reply>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    // (main's env as it is now: the worker's own copy is from when it started, and main sets
    // PATH from the login shell later)
    w.postMessage({ id, file, args: [...args], opts: { ...opts, env: opts.env ?? process.env } })
  })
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

/** On main, as before (no worker could start). */
function direct(
  file: string,
  args: readonly string[],
  { input, ...o }: ExecOpts,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile(file, [...args], o, (err, stdout, stderr) =>
      err
        ? reject(Object.assign(err, { stdout, stderr }))
        : resolve({ stdout: String(stdout), stderr: String(stderr) }),
    )
    if (input === undefined) return
    child.stdin?.on("error", () => {})
    child.stdin?.end(input)
  })
}

/** For tests: drop the worker (the next command starts another). */
export async function stopExecWorker(): Promise<void> {
  const w = worker
  worker = null
  await w?.terminate()
}
