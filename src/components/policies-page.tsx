// The Policies page (docs/plan/done/PR4_POLICY_GATE.md; the canvas's "Policies" and
// "Policies: policy.yml"): for one project, its starting point, every rule in force (where it
// comes from, its condition, its outcome, its switch, its 7-day count), "Test an action", and the
// files themselves in an editor. Edits go to the files; main reads them back.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react"
import { Lock, Plus, ShieldCheck, Warning } from "./icons"
import { useStore } from "../store"
import { ipc } from "../lib/ipc"
import { usePolicy } from "../lib/policy-store"
import { AGENT_KINDS } from "../lib/agent-kinds"
import type { AgentKind } from "../lib/agent-graph"
import { parsePolicy } from "../lib/policy/language"
import { evaluate } from "../lib/policy/evaluate"
import { needsTrust, rulesFor } from "../lib/policy/resolve"
import { PRESET_LABELS } from "../lib/policy/presets"
import {
  CATEGORIES,
  appliesTo,
  categoryOf,
  describeRule,
  ruleRows,
  type RuleRow,
} from "../lib/policy/describe"
import { setExtends, setPresetRuleOff, setRuleEnabled, withNewRule } from "../lib/policy/edit"
import type {
  Decision,
  PolicyFile,
  PolicyFileState,
  PolicyWhich,
  PresetName,
  Rule,
} from "../lib/policy/types"
import { useProjects } from "./use-projects"
import "./policies-page.css"

const PolicyEditor = lazy(() => import("./policy-editor"))

/** Add rule's text, for one file of one project (`base`: that file's hash then). */
interface Draft {
  text: string
  line?: number
  root: string
  which: "project" | "user"
  base: string | null
}

const OUTCOME: Record<Decision, string> = { allow: "Allow", ask: "Ask", block: "Block" }
const agentLabel = (a: string) => AGENT_KINDS[a as AgentKind]?.label ?? a
const base = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p

/** A project file with its trust, as `rulesFor` takes it. */
// (a broken file: its last good rules, the ones still in force)
const inForce = (s: PolicyFileState): PolicyFile => s.effective ?? s.file
const projectFile = (s: PolicyFileState | undefined): (PolicyFile & { trusted: boolean }) | null =>
  s?.exists ? { ...inForce(s), trusted: !!s.trusted } : null
const userFile = (s: PolicyFileState | undefined): PolicyFile | null =>
  s?.exists ? inForce(s) : null

export function PoliciesPage() {
  const state = usePolicy((s) => s.state)
  const counts = usePolicy((s) => s.counts)
  const { projects, rootOf } = useProjects()
  const focusRoot = useStore((s) => {
    const t = s.tabs.find((x) => x.id === s.activeTabId)
    return t?.activeEntryId ?? t?.activeSessionId ?? null
  })
  const [picked, setPicked] = useState<string | null>(null)
  const [tab, setTab] = useState<"rules" | "file">("rules")
  const [editing, setEditing] = useState<"project" | "user">("project")
  // (Add rule's text: for one file of one project, from the text that file had then)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [draftRev, setDraftRev] = useState(0) // (a new draft remounts the editor with it)
  const [note, setNote] = useState<string | null>(null)

  const roots = projects.map((p) => p.root)
  const focused = focusRoot ? rootOf(focusRoot) : null
  const root = picked && roots.includes(picked) ? picked : (focused ?? roots[0] ?? null)

  // the 7-day counts: on open, on each change of the files, then every half minute
  useEffect(() => {
    let live = true
    const load = () =>
      void ipc.policyCounts().then((c) => live && usePolicy.getState().setCounts(c))
    load()
    const t = setInterval(load, 30_000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [state])

  const project = root ? state?.projects[root] : undefined
  const user = state?.user

  // (`base`: the hash of the text the change was made to; main refuses it if the file moved on)
  const save = async (which: PolicyWhich, text: string, base: string | null) => {
    const err = await ipc.policySave(which, text, base)
    setNote(err)
    if (!err) setDraft(null)
    return !err
  }
  const edit = (which: PolicyWhich, f: (t: string) => string) => {
    const file = which.kind === "user" ? user : project
    try {
      void save(which, f(file?.exists ? file.text : ""), file?.exists ? file.hash : null)
    } catch (e) {
      setNote((e as Error).message)
    }
  }

  if (!state) return <div className="pol-page" />
  return (
    <div className="pol-page">
      <header className="pol-head">
        <div className="pol-title">
          <h1>Policies</h1>
          <p>
            Checked before every tool call Claude makes in hexmap. They live in{" "}
            <code>.hexmap/policy.yml</code>.
          </p>
        </div>
        {roots.length > 1 && (
          <label className="pol-project">
            <span className="pol-sr">Project</span>
            <select value={root ?? ""} onChange={(e) => setPicked(e.target.value)}>
              {roots.map((r) => (
                <option key={r} value={r}>
                  {base(r)}
                </option>
              ))}
            </select>
          </label>
        )}
        <nav className="pol-switch" aria-label="Policy views">
          <button aria-pressed={tab === "rules"} onClick={() => setTab("rules")}>
            Rules
          </button>
          <button aria-pressed={tab === "file"} className="mono" onClick={() => setTab("file")}>
            policy.yml
          </button>
        </nav>
        {root && (
          <button
            className="pol-primary"
            onClick={() => {
              const which = editing === "user" || !root ? "user" : "project"
              const file = which === "user" ? user : project
              try {
                setDraft({
                  ...withNewRule(file?.exists ? file.text : ""),
                  root,
                  which,
                  base: file?.exists ? file.hash : null,
                })
                setDraftRev((n) => n + 1)
                setEditing(which)
                setTab("file")
              } catch (e) {
                setNote((e as Error).message)
              }
            }}
          >
            <Plus size={15} weight="bold" /> Add rule
          </button>
        )}
      </header>
      {note && (
        <div className="pol-note" role="alert">
          <Warning size={15} /> {note}
          <button onClick={() => setNote(null)}>Dismiss</button>
        </div>
      )}
      {!root ? (
        <p className="pol-empty">Open a project to see its rules.</p>
      ) : tab === "rules" ? (
        <RulesView
          root={root}
          user={user}
          project={project}
          counts={counts[root] ?? {}}
          onEdit={edit}
          onTrust={(hash) =>
            void ipc
              .policyTrust(root, hash)
              .then((ok) =>
                setNote(
                  ok
                    ? null
                    : "The file changed since this page showed it: look at it again, then trust it.",
                ),
              )
          }
          onFix={(which) => {
            setEditing(which)
            setDraft(null)
            setTab("file")
          }}
        />
      ) : (
        <FileView
          key={`${root}:${editing}:${draftRev}`}
          root={root}
          which={editing}
          setWhich={(w) => {
            setEditing(w)
            setDraft(null)
          }}
          user={user}
          project={project}
          draft={draft && draft.root === root && draft.which === editing ? draft : null}
          onSave={(text, base) =>
            save(editing === "user" ? { kind: "user" } : { kind: "project", root }, text, base)
          }
        />
      )}
    </div>
  )
}

function RulesView(o: {
  root: string
  user?: PolicyFileState
  project?: PolicyFileState
  counts: Record<string, number>
  onEdit: (which: PolicyWhich, f: (t: string) => string) => void
  onTrust: (hash: string | null) => void
  onFix: (which: "project" | "user") => void
}) {
  const { rows, preset } = useMemo(
    () => ruleRows(userFile(o.user), projectFile(o.project)),
    [o.user, o.project],
  )
  const groups = CATEGORIES.map((c) => ({
    c,
    rows: rows.filter((r) => categoryOf(r.rule) === c),
  })).filter((g) => g.rows.length)
  const untrustedAllows = (o.project?.file.rules ?? []).filter(needsTrust).length
  const mine = o.user?.file.extends ?? "balanced"
  const toggle = (r: RuleRow) => {
    const on = !r.on
    if (r.rule.source === "preset")
      o.onEdit({ kind: "user" }, (t) => setPresetRuleOff(t, r.rule.name, !on))
    else
      o.onEdit(
        r.rule.source === "user" ? { kind: "user" } : { kind: "project", root: o.root },
        (t) => setRuleEnabled(t, r.rule.name, on),
      )
  }
  return (
    <>
      {[o.project, o.user].map((f, i) =>
        f?.file.errors.length ? (
          <div key={i} className="pol-banner bad">
            <Warning size={16} />
            <span>
              {i === 0 ? `${base(o.root)}'s` : "Your"} policy.yml has{" "}
              {f.file.errors.length === 1 ? "a mistake" : `${f.file.errors.length} mistakes`} (line{" "}
              {f.file.errors[0]!.line ?? "?"}: {f.file.errors[0]!.message}).{" "}
              {f.effective
                ? "Its last rules that worked still apply."
                : f.file.broken
                  ? "None of its rules apply until it's fixed."
                  : "The rules that parsed apply."}
            </span>
            <button onClick={() => o.onFix(i === 0 ? "project" : "user")}>Fix</button>
          </div>
        ) : null,
      )}
      {o.project?.exists && untrustedAllows > 0 && (
        <div className={`pol-banner${o.project.trusted ? " ok" : ""}`}>
          <ShieldCheck size={16} />
          {o.project.trusted ? (
            <span>
              You trust {base(o.root)}&apos;s file: its allow rules apply. Any change to it from
              outside hexmap asks again.
            </span>
          ) : (
            <span>
              {base(o.root)}&apos;s file has{" "}
              {untrustedAllows === 1 ? "a rule" : `${untrustedAllows} rules`} that allow or use a
              regex. A file that comes with a project can&apos;t approve on its own, and a regex can
              be made to stall the check: they apply once you trust the file.
            </span>
          )}
          <button onClick={() => o.onTrust(o.project!.trusted ? null : o.project!.hash)}>
            {o.project.trusted ? "Stop trusting" : "Trust this file"}
          </button>
        </div>
      )}
      <fieldset className="pol-presets">
        <legend>Starting point</legend>
        {(["relaxed", "balanced", "strict"] as const).map((p) => (
          <label key={p} className={preset === p ? "on" : ""}>
            <input
              type="radio"
              name="pol-preset"
              checked={preset === p}
              onChange={() => o.onEdit({ kind: "user" }, (t) => setExtends(t, p))}
            />
            <span>
              <b>
                {PRESET_LABELS[p].title}
                {p === "balanced" && <i className="pol-tag">Recommended</i>}
              </b>
              <small>{PRESET_LABELS[p].blurb}</small>
            </span>
          </label>
        ))}
        {preset !== mine && (
          <p className="pol-presets-note">
            {base(o.root)}&apos;s file asks for{" "}
            {PRESET_LABELS[preset as Exclude<PresetName, "none">]?.title ?? preset}: the stricter of
            the two applies.
          </p>
        )}
      </fieldset>
      <div className="pol-body">
        <section className="pol-card pol-rules" aria-label="Rules">
          <div className="pol-rules-head">
            <span />
            <span>Rule and where it comes from</span>
            <span>Outcome</span>
            <span>Applies to</span>
            <span className="num">7 days</span>
          </div>
          {groups.map((g) => (
            <div key={g.c} className="pol-group">
              <h3>{g.c}</h3>
              {g.rows.map((r) => (
                <div
                  key={`${r.rule.source}:${r.rule.name}`}
                  className={`pol-rule${r.on ? "" : " off"}`}
                >
                  <button
                    role="switch"
                    aria-checked={r.rule.enabled !== false && !(r.off === "switched off")}
                    aria-label={r.rule.name}
                    className="pol-toggle"
                    disabled={r.off === "needs trust"}
                    onClick={() => toggle(r)}
                  >
                    <span />
                  </button>
                  <span className="pol-rule-text">
                    <span className="pol-rule-name">
                      {r.rule.name}
                      {r.off === "needs trust" && (
                        <span className="pol-needs" title="Trust the project's file to apply it">
                          <Lock size={12} /> needs trust
                        </span>
                      )}
                    </span>
                    <span className="pol-rule-cond">
                      <span className="pol-src" title={sourceTitle(r.rule, o.root)}>
                        {r.rule.source === "project"
                          ? base(o.root)
                          : r.rule.source === "user"
                            ? "You"
                            : (PRESET_LABELS[preset as Exclude<PresetName, "none">]?.title ??
                              "Preset")}
                      </span>
                      <span className="mono">{describeRule(r.rule)}</span>
                    </span>
                  </span>
                  <span>
                    <span className={`pol-pill ${r.rule.decision}`}>
                      {OUTCOME[r.rule.decision]}
                    </span>
                  </span>
                  <span className="pol-dim">{appliesTo(r.rule, agentLabel)}</span>
                  <span className="pol-dim num">{r.on ? (o.counts[r.rule.name] ?? 0) : "Off"}</span>
                </div>
              ))}
            </div>
          ))}
        </section>
        <aside className="pol-aside">
          <TestAction rules={rulesFor(userFile(o.user), projectFile(o.project))} root={o.root} />
          <section className="pol-card pol-prose">
            <h2>When no rule matches</h2>
            <p>The agent does what it normally does, and asks you in its own window.</p>
            <p>
              Rules apply to Claude in hexmap&apos;s chats, and in its terminals on macOS and Linux
              even while hexmap is closed. Codex and OpenCode aren&apos;t checked yet.
            </p>
            <p>
              A guardrail, not a sandbox: commands are matched as written, so an alias or a script
              can get past a rule.
            </p>
          </section>
        </aside>
      </div>
    </>
  )
}

const sourceTitle = (r: Rule, root: string) =>
  r.source === "project"
    ? `${root}/.hexmap/policy.yml${r.line ? `, line ${r.line}` : ""}`
    : r.source === "user"
      ? `Your policy.yml${r.line ? `, line ${r.line}` : ""}`
      : "From the starting point"

const TOOLS = [
  { tool: "Bash", field: "command", ph: "git push --force origin main" },
  { tool: "Read", field: "file_path", ph: ".env.local" },
  { tool: "Edit", field: "file_path", ph: "src/app.ts" },
  { tool: "Write", field: "file_path", ph: "../elsewhere/notes.md" },
  { tool: "WebFetch", field: "url", ph: "https://example.com" },
] as const

/** "Test an action": a tool and its argument → the decision, and why (the canvas's trace). */
export function TestAction({ rules, root }: { rules: Rule[]; root: string }) {
  const home = useStore((s) => s.home)
  const [tool, setTool] = useState<(typeof TOOLS)[number]["tool"]>("Bash")
  const [value, setValue] = useState("git push --force origin main")
  const spec = TOOLS.find((t) => t.tool === tool)!
  // (tested once typing pauses: a slow rule of the user's own costs one wait, not one per key)
  const [asked, setAsked] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setAsked(value), 200)
    return () => clearTimeout(t)
  }, [value])
  const v = useMemo(
    () =>
      asked.trim()
        ? evaluate(
            rules,
            { agent: "claude", tool, input: { [spec.field]: asked }, cwd: root, home },
            { root, project: root },
          )
        : null,
    [rules, tool, asked, spec.field, root, home],
  )
  const matched = v?.results.filter((r) => r.matched) ?? []
  const others = (v?.results.length ?? 0) - matched.length
  return (
    <section className="pol-card pol-test">
      <h2>Test an action</h2>
      <div className="pol-test-row">
        <label>
          Tool
          <select value={tool} onChange={(e) => setTool(e.target.value as typeof tool)}>
            {TOOLS.map((t) => (
              <option key={t.tool}>{t.tool}</option>
            ))}
          </select>
        </label>
        <label className="grow">
          {spec.field === "file_path" ? "path" : spec.field}
          <input
            className="mono"
            value={value}
            placeholder={spec.ph}
            spellCheck={false}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
      </div>
      {v && (
        <>
          <div className={`pol-verdict ${v.decision ?? "none"}`}>
            {v.decision === "block" && <Lock size={16} />}
            {v.decision
              ? `${v.decision === "block" ? "Blocked" : v.decision === "ask" ? "Asks you" : "Allowed"} by “${v.rule!.name}”`
              : "No rule matches: the agent behaves as usual"}
          </div>
          <ul className="pol-trace">
            {matched.map((r) => (
              <li key={`${r.rule.source}:${r.rule.name}`}>
                <span className={`pol-dot ${r.rule.decision}`} />
                <span>
                  {r.rule.name}: <b className={r.rule.decision}>{r.rule.decision}</b>
                  <small>
                    {r.hit ? (
                      <>
                        <code>{r.hit}</code> matched
                      </>
                    ) : (
                      "matched"
                    )}
                    {r.rule !== v.rule &&
                      v.rule &&
                      ` · ${v.rule.decision} wins over ${r.rule.decision}`}
                  </small>
                </span>
              </li>
            ))}
            {others > 0 && (
              <li className="pol-dim">
                <span className="pol-dot" />
                <span>
                  {others === 1 ? "1 other rule doesn't" : `${others} other rules don't`} match
                </span>
              </li>
            )}
          </ul>
        </>
      )}
    </section>
  )
}

function FileView(o: {
  root: string
  which: "project" | "user"
  setWhich: (w: "project" | "user") => void
  user?: PolicyFileState
  project?: PolicyFileState
  draft: Draft | null
  onSave: (text: string, base: string | null) => Promise<boolean>
}) {
  const f = o.which === "user" ? o.user : o.project
  const saved = f?.exists ? f.text : ""
  const starter =
    o.which === "user"
      ? "# Your own rules: every project, every agent hexmap checks.\nversion: 1\nextends: balanced\nrules: []\n"
      : `# ${base(o.root)}'s rules (commit this file to share them).\nversion: 1\nrules: []\n`
  const [text, setText] = useState(o.draft?.text ?? (f?.exists ? saved : starter))
  const [jump, setJump] = useState<number | undefined>(o.draft?.line)
  const parsed = useMemo(() => parsePolicy(text, o.which), [text, o.which])
  const dirty = text !== (f?.exists ? saved : starter) || !f?.exists
  // The file's text this edit started from: the file as it is while nothing's changed here,
  // frozen once the text is edited (a save over a file changed since is refused by main).
  // (the file changed on disk while nothing here was edited: show the new text)
  const shown = useRef(f?.exists ? saved : starter)
  useEffect(() => {
    const next = f?.exists ? saved : starter
    if (next === shown.current) return
    setText((t) => (t === shown.current ? next : t))
    shown.current = next
  }, [saved, starter, f?.exists])
  const baseHash = useRef<string | null>(o.draft ? o.draft.base : f?.exists ? f.hash : null)
  if (!dirty || (!f?.exists && text === starter)) baseHash.current = f?.exists ? f.hash : null
  const rules = useMemo(
    () =>
      o.which === "user"
        ? rulesFor(parsed, projectFile(o.project))
        : rulesFor(userFile(o.user), { ...parsed, trusted: !!o.project?.trusted }),
    [parsed, o.which, o.user, o.project],
  )
  return (
    <div className="pol-body">
      <section className="pol-card pol-file" aria-label="policy.yml">
        <div className="pol-file-head">
          <nav className="pol-switch small" aria-label="Which file">
            <button aria-pressed={o.which === "project"} onClick={() => o.setWhich("project")}>
              {base(o.root)}
            </button>
            <button aria-pressed={o.which === "user"} onClick={() => o.setWhich("user")}>
              Yours
            </button>
          </nav>
          <span className="mono pol-path" title={f?.path}>
            {o.which === "user" ? "policy.yml (yours)" : `${base(o.root)}/.hexmap/policy.yml`}
          </span>
          {parsed.errors.length ? (
            <span className="pol-status bad">
              <Warning size={14} />{" "}
              {parsed.errors.length === 1 ? "1 mistake" : `${parsed.errors.length} mistakes`}
            </span>
          ) : (
            <span className="pol-status ok">
              <ShieldCheck size={14} /> Valid · {parsed.rules.length}{" "}
              {parsed.rules.length === 1 ? "rule" : "rules"}
            </span>
          )}
          <span className="grow" />
          <button disabled={!dirty} onClick={() => setText(f?.exists ? saved : starter)}>
            Revert
          </button>
          <button
            className="pol-primary"
            disabled={!dirty}
            onClick={() => void o.onSave(text, baseHash.current)}
          >
            Save
          </button>
        </div>
        <Suspense fallback={<pre className="pol-editor-fallback">{text}</pre>}>
          <PolicyEditor
            value={text}
            onChange={setText}
            onSave={() => void o.onSave(text, baseHash.current)}
            line={jump}
          />
        </Suspense>
        {parsed.errors.length > 0 && (
          <ul className="pol-errors">
            {parsed.errors.map((e, i) => (
              <li key={i}>
                <button onClick={() => setJump(e.line)}>line {e.line ?? "?"}</button> {e.message}
              </li>
            ))}
          </ul>
        )}
        {o.which === "project" && !!o.project?.exists && !o.project.trusted && (
          <p className="pol-file-foot">
            Saved here, its block and ask rules apply at once; its allow rules once you trust the
            file (on the Rules tab).
          </p>
        )}
      </section>
      <aside className="pol-aside">
        <TestAction rules={rules} root={o.root} />
        <section className="pol-card pol-lang">
          <h2>The language</h2>
          {LANG.map(([k, words]) => (
            <div key={k}>
              <span>{k}</span>
              <span className="pol-chips">
                {words.map((w) => (
                  <code key={w}>{w}</code>
                ))}
              </span>
            </div>
          ))}
          <p>
            Block wins over ask, ask over allow. Several keys under <code>when</code> must all
            match; a list means any of its items.
          </p>
        </section>
      </aside>
    </div>
  )
}

const LANG: [string, string[]][] = [
  ["Who it applies to", ["tools", "agents"]],
  ["What it looks at", ["command", "path", "url", "tool", "input.<field>"]],
  ["Tests", ["equals", "starts_with", "contains", "regex", "glob", "inside"]],
  ["Combine", ["any", "all", "not"]],
  ["Outcome", ["allow", "ask", "block", "reason", "enabled"]],
]
