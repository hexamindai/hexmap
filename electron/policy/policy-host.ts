// The policy files, in main (docs/plan/done/PR4_POLICY_GATE.md): the user's
// (`<config>/policy.yml`) and each known project's (`<root>/.hexmap/policy.yml`), read and
// watched; compiled into `<config>/policy/compiled.json` for the terminal hook; the project
// files the user trusts (by hash); the decisions log (one JSONL per day) and its counts.
// Never on the terminal hot path: polls a handful of files, writes only on a change.
import { createHash } from "node:crypto"
import fs from "node:fs"
import fsp from "node:fs/promises"
import path from "node:path"
import { parsePolicy } from "../../src/lib/policy/language"
import { COMPILED_VERSION } from "../../src/lib/policy/resolve"
import type {
  CompiledPolicy,
  DecisionRecord,
  PolicyFile,
  PolicyFileState,
  PolicyState,
} from "../../src/lib/policy/types"

export type { DecisionRecord, PolicyFileState, PolicyState }

const KEEP_DAYS = 30
const POLL_MS = 1500
const sha = (t: string) => createHash("sha256").update(t).digest("hex")
const day = (t: number) => new Date(t).toISOString().slice(0, 10)

const MAX_BYTES = 512 * 1024

/** A policy file's text, why it can't be read, or null (no file). Only a regular file under
 *  512 KB is read: a repo's `policy.yml` can be a symlink to /dev/zero, or huge, and main must
 *  never hang or run out of memory reading it. */
export function readPolicyText(file: string): { text: string } | { error: string } | null {
  let st: fs.Stats
  try {
    st = fs.statSync(file)
  } catch {
    return null
  }
  if (!st.isFile()) return { error: "policy.yml isn't a regular file: hexmap doesn't read it." }
  if (st.size > MAX_BYTES) return { error: "policy.yml is over 512 KB: hexmap doesn't read it." }
  try {
    return { text: fs.readFileSync(file, "utf8").slice(0, MAX_BYTES) }
  } catch (e) {
    return { error: `policy.yml can't be read: ${(e as Error).message}` }
  }
}

/** The project file of a root. */
export const projectPolicyPath = (root: string) => path.join(root, ".hexmap", "policy.yml")

function writeAtomic(file: string, text: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(tmp, text)
  fs.renameSync(tmp, file)
}

export class PolicyHost {
  private readonly dir: string // <config>/policy
  private readonly userPath: string
  private user: PolicyFileState
  private projects = new Map<string, PolicyFileState>()
  private worktrees: Record<string, string> = {}
  private trust: Record<string, string> = {} // root → the hash the user trusted
  private lastCompiled = ""
  private memo: CompiledPolicy | null = null
  private newer = false // the compiled file is a newer build's: left as it is
  private good = new Map<string, PolicyFile>() // a file's last rules that parsed (path →)
  private polled = new Set<string>()

  constructor(
    private readonly config: string,
    private readonly onChange: (s: PolicyState) => void,
  ) {
    this.dir = path.join(config, "policy")
    this.userPath = path.join(config, "policy.yml")
    try {
      const t = JSON.parse(fs.readFileSync(this.trustPath, "utf8")) as unknown
      if (t && typeof t === "object") this.trust = t as Record<string, string>
    } catch {
      /* none yet */
    }
    // The last run's compiled rules: each file's last good rules (a file broken since keeps
    // them) and the projects it knew, so a launch never starts the hook on an empty list
    // before the renderer reports its projects.
    let prev: CompiledPolicy | null = null
    try {
      const p = JSON.parse(fs.readFileSync(this.compiledPath, "utf8")) as CompiledPolicy
      if (p?.version === COMPILED_VERSION) prev = p
      // (a newer build's file: never overwritten, its hook reads it)
      if (typeof p?.version === "number" && p.version > COMPILED_VERSION) this.newer = true
    } catch {
      /* first run */
    }
    if (prev?.user) this.good.set(this.userPath, prev.user)
    for (const [root, f] of Object.entries(prev?.projects ?? {})) {
      const { trusted, ...file } = f
      void trusted
      this.good.set(projectPolicyPath(root), file)
    }
    this.user = this.read(this.userPath, "user")
    this.poll(this.userPath)
    if (prev) {
      this.worktrees = prev.worktrees ?? {}
      for (const root of prev.roots ?? []) {
        if (typeof root !== "string" || this.projects.has(root)) continue
        const file = projectPolicyPath(root)
        this.projects.set(root, this.read(file, "project", root))
        this.poll(file)
      }
    }
    this.compile()
  }

  private get trustPath() {
    return path.join(this.dir, "trust.json")
  }
  get compiledPath() {
    return path.join(this.dir, "compiled.json")
  }

  private read(file: string, kind: "user" | "project", root?: string): PolicyFileState {
    const got = readPolicyText(file)
    const exists = got !== null
    const text = got && "text" in got ? got.text : ""
    // (a file that isn't one hexmap can read: broken, its last good rules kept)
    const hash = got === null ? null : "text" in got ? sha(text) : `unreadable:${got.error}`
    const parsed: PolicyFile =
      got && "error" in got
        ? { rules: [], errors: [{ message: got.error }], broken: true }
        : parsePolicy(text, kind)
    if (!parsed.broken) this.good.set(file, parsed)
    const s: PolicyFileState = { path: file, exists, text, hash, file: parsed }
    if (root) s.trusted = !!hash && this.trust[root] === hash
    return s
  }

  private poll(file: string) {
    if (this.polled.has(file)) return
    this.polled.add(file)
    fs.watchFile(file, { interval: POLL_MS }, () => this.reload())
  }

  /** Read every file again; a change compiles and tells the page. */
  reload() {
    let changed = false
    const u = this.read(this.userPath, "user")
    if (u.hash !== this.user.hash) {
      this.user = u
      changed = true
    }
    for (const [root, old] of this.projects) {
      const p = this.read(old.path, "project", root)
      if (p.hash !== old.hash || p.trusted !== old.trusted) {
        this.projects.set(root, p)
        changed = true
      }
    }
    if (changed) this.changed()
  }

  private changed() {
    this.memo = null
    this.compile()
    this.onChange(this.state())
  }

  /** The projects hexmap knows (the sidebar's) and the worktrees it made → their project. */
  setProjects(roots: string[], worktrees: Record<string, string>) {
    // (merged, never replaced: the renderer's map fills in after a launch, and one it hasn't
    // rebuilt yet mustn't drop a worktree pane's project from the hook's rules)
    const merged = { ...this.worktrees, ...worktrees }
    let changed = JSON.stringify(merged) !== JSON.stringify(this.worktrees)
    this.worktrees = merged
    for (const root of roots) {
      if (this.projects.has(root)) continue
      const file = projectPolicyPath(root)
      this.projects.set(root, this.read(file, "project", root))
      this.poll(file)
      changed = true
    }
    if (changed) this.changed()
  }

  state(): PolicyState {
    // (a broken file: the page shows the rules still in force, its last good ones)
    const shown = (s: PolicyFileState): PolicyFileState => {
      const good = s.file.broken ? this.good.get(s.path) : undefined
      return good ? { ...s, effective: good } : s
    }
    const projects: Record<string, PolicyFileState> = {}
    for (const [root, s] of this.projects) projects[root] = shown(s)
    return { user: shown(this.user), projects, worktrees: this.worktrees }
  }

  compiled(): CompiledPolicy {
    if (this.memo) return this.memo
    const projects: CompiledPolicy["projects"] = {}
    // (a broken file, bad YAML: its last good rules stay in force; the page shows the mistake)
    const rulesOf = (s: PolicyFileState) =>
      s.file.broken ? (this.good.get(s.path) ?? s.file) : s.file
    for (const [root, s] of this.projects)
      if (s.exists) projects[root] = { ...rulesOf(s), trusted: !!s.trusted }
    this.memo = {
      version: COMPILED_VERSION,
      user: this.user.exists ? rulesOf(this.user) : null,
      projects,
      roots: [...this.projects.keys()],
      worktrees: this.worktrees,
    }
    return this.memo
  }

  private compile() {
    if (this.newer) return
    const text = `${JSON.stringify(this.compiled())}\n`
    if (text === this.lastCompiled) return
    try {
      writeAtomic(this.compiledPath, text)
      this.lastCompiled = text
    } catch {
      /* the hook keeps the last file; the page still shows the rules */
    }
  }

  /** Save a file (the page's editor and switches). The user wrote it here, so a project file
   *  they trusted stays trusted with its new text; one they didn't stays untrusted. */
  save(
    which: { kind: "user" } | { kind: "project"; root: string },
    text: string,
    base: string | null, // the hash of the text the edit started from (null: no file then)
  ): string | null {
    const file =
      which.kind === "user"
        ? this.userPath
        : this.projects.has(which.root)
          ? projectPolicyPath(which.root)
          : null
    if (!file) return "That project isn't open in hexmap."
    // (changed on disk since the page read it, by an editor or a pull: never written over)
    const got = readPolicyText(file)
    // (a file hexmap can't read, too large or not a regular file: never written over)
    if (got && "error" in got)
      return "hexmap can't read this policy.yml, so it won't write over it. Fix the file itself."
    const now = got === null ? null : sha(got.text)
    if (now !== base) {
      this.reload()
      return "The file changed on disk since you started this edit. Revert to see it as it is now, then make your change again."
    }
    const keepTrust = which.kind === "project" && !!this.projects.get(which.root)?.trusted
    try {
      writeAtomic(file, text)
    } catch (e) {
      return `Couldn't save: ${(e as Error).message}`
    }
    if (keepTrust && which.kind === "project") {
      this.trust[which.root] = sha(text)
      try {
        writeAtomic(this.trustPath, `${JSON.stringify(this.trust, null, 2)}\n`)
      } catch {
        /* trusted until the app restarts */
      }
    }
    this.reload()
    return null
  }

  /** Trust a project's file as it is now (`hash`: the text the user saw). */
  setTrust(root: string, hash: string | null): boolean {
    const s = this.projects.get(root)
    if (!s) return false
    if (hash === null) delete this.trust[root]
    else if (s.hash === hash) this.trust[root] = hash
    else return false
    try {
      writeAtomic(this.trustPath, `${JSON.stringify(this.trust, null, 2)}\n`)
    } catch {
      return false
    }
    this.reload()
    return true
  }

  /** Append decisions to today's log (best-effort, async). */
  async record(ds: DecisionRecord[]) {
    if (!ds.length) return
    const lines = ds.map((d) => JSON.stringify(d)).join("\n") + "\n"
    try {
      await fsp.mkdir(path.join(this.dir, "log"), { recursive: true })
      await fsp.appendFile(path.join(this.dir, "log", `${day(ds[0]!.at)}.jsonl`), lines)
    } catch {
      /* best-effort */
    }
  }

  /** Each rule's decisions over the last `days` days, per project ("" = none). Prunes old logs. */
  async counts(days = 7, now = Date.now()): Promise<Record<string, Record<string, number>>> {
    const out: Record<string, Record<string, number>> = {}
    const logDir = path.join(this.dir, "log")
    let files: string[]
    try {
      files = await fsp.readdir(logDir)
    } catch {
      return out
    }
    const since = day(now - (days - 1) * 86_400_000)
    const drop = day(now - KEEP_DAYS * 86_400_000)
    for (const f of files) {
      const d = f.replace(/\.jsonl$/, "")
      if (d < drop) void fsp.rm(path.join(logDir, f), { force: true })
      if (d < since) continue
      let text: string
      try {
        text = await fsp.readFile(path.join(logDir, f), "utf8")
      } catch {
        continue
      }
      for (const line of text.split("\n")) {
        if (!line) continue
        try {
          const r = JSON.parse(line) as DecisionRecord
          if (r.by === "you") continue // (your answers: never a rule's use)
          const p = (out[r.project ?? ""] ??= {})
          p[r.rule] = (p[r.rule] ?? 0) + 1
        } catch {
          /* a torn line */
        }
      }
    }
    return out
  }

  /** Activity: the log's records, newest first. */
  activity(days = 30) {
    return readActivity(this.dir, days)
  }

  dispose() {
    for (const f of this.polled) fs.unwatchFile(f)
    this.polled.clear()
  }
}

/** A newer build's compiled rules are in `config`: its gate stays too (never replaced). */
export function newerPolicyIn(config: string): boolean {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(config, "policy", "compiled.json"), "utf8"))
    return typeof p?.version === "number" && p.version > COMPILED_VERSION
  } catch {
    return false
  }
}

// Each log file's records, by name, while its size and time are the same (a past day's never
// change; today's grows): Activity polls, and main never parses the same file twice.
const parsed = new Map<string, { size: number; mtime: number; rows: DecisionRecord[] }>()

async function readLog(file: string): Promise<DecisionRecord[]> {
  let st: fs.Stats
  try {
    st = await fsp.stat(file)
  } catch {
    return []
  }
  const hit = parsed.get(file)
  if (hit && hit.size === st.size && hit.mtime === st.mtimeMs) return hit.rows
  // (a file that only grew, today's: just its new lines)
  const from = hit && st.size > hit.size ? hit.size : 0
  let text: string
  try {
    const fh = await fsp.open(file, "r")
    try {
      const buf = Buffer.alloc(st.size - from)
      await fh.read(buf, 0, buf.length, from)
      text = buf.toString("utf8")
    } finally {
      await fh.close()
    }
  } catch {
    return []
  }
  // (a line still being written stays for the next read)
  const end = text.lastIndexOf("\n") + 1
  const rows: DecisionRecord[] = from ? hit!.rows.slice() : []
  for (const line of text.slice(0, end).split("\n")) {
    if (!line) continue
    try {
      rows.push(JSON.parse(line) as DecisionRecord)
    } catch {
      /* a torn line */
    }
  }
  if (parsed.size > 64) parsed.clear()
  parsed.set(file, { size: from + Buffer.byteLength(text.slice(0, end)), mtime: st.mtimeMs, rows })
  return rows
}

/** The log's records over the last `days` days, newest first (Activity), at most `max`. */
export async function readActivity(
  dir: string,
  days = 30,
  max = 5000,
  now = Date.now(),
): Promise<DecisionRecord[]> {
  const logDir = path.join(dir, "log")
  let files: string[]
  try {
    files = (await fsp.readdir(logDir))
      .filter((f) => f.endsWith(".jsonl"))
      .sort()
      .reverse()
  } catch {
    return []
  }
  const since = day(now - days * 86_400_000) // (a day more: the log's days are UTC, yours local)
  let out: DecisionRecord[] = []
  for (const f of files) {
    if (f.replace(/\.jsonl$/, "") < since) break
    const rows = await readLog(path.join(logDir, f))
    out = out.concat(rows.slice().reverse())
    if (out.length >= max) break
  }
  return out.filter((r) => r.at >= now - days * 86_400_000).slice(0, max)
}
