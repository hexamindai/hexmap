// A numbered dialog on an agent's terminal screen (Claude's and Codex's permission prompts and
// questions, its trust and plan prompts): read from the screen's text, never assumed. Shared by
// remote control (electron/agents/answers.ts) and the chat view, which never types while one
// is showing. Pure.
import type { Dialog, DialogOption } from "./remote-protocol"
import { AGENT_SCREENS as SCREEN } from "./agent-kinds"

// "❯ 1. Yes", "  2. Yes, and don't ask again for …", "› 3. No, and tell Codex …"
const OPTION = SCREEN.option
// A box's top or bottom edge.
const EDGE = /^\s*[╭╰┌└─━]/
const MAX_GAP = 3 // wrapped / description lines kept with one option
const LABEL_MAX = 300 // a label's length kept (a wide pane, a wrapped label)
const BODY_MAX = 30 // body lines kept (a longer one: never answered from a phone)
// The box's side borders, when the dialog is drawn in one.
const BORDER = /^\s*[│|┃]\s?|\s?[│|┃]\s*$/g

// The dialog and whether it's the last thing on screen.
function scan(lines: string[]): { dialog: Dialog; last: boolean } | null {
  const clean = lines.map((l) => l.replace(BORDER, "").trimEnd())
  // The options block nearest the bottom: consecutive numbers 1, 2, 3…
  let end = -1
  for (let i = clean.length - 1; i >= 0; i--)
    if (OPTION.test(clean[i]!)) {
      end = i
      break
    }
  if (end < 0) return null
  // Walk up over one block. Lines between options are an option's wrapped label (or description),
  // kept with it, so a phone sees all of what it approves; a blank line or the box's edge ends it.
  const options: DialogOption[] = []
  let i = end
  let carry: string[] = [] // lines under the option found next (going up)
  // Lines under the last option, down to the block's end.
  let after = end + 1
  for (; after < clean.length; after++) {
    const t = clean[after]!.trim()
    if (!t || EDGE.test(clean[after]!) || !/^\s{2,}/.test(clean[after]!)) break
    carry.push(t)
  }
  // A dialog is the last thing on screen: under it only blanks, its edge, its "Esc to …" footer.
  // (A numbered list in the agent's own text has its spinner, input box and prompt below it.)
  const last = clean.slice(after).every((l) => !l.trim() || EDGE.test(l) || /\besc\b/i.test(l))
  for (; i >= 0; i--) {
    const line = clean[i]!
    const m = OPTION.exec(line)
    if (m) {
      const label = [m[2]!, ...carry].join(" ").slice(0, LABEL_MAX)
      options.unshift({ n: Number(m[1]), label })
      carry = []
      if (m[1] === "1") break
    } else if (!line.trim() || EDGE.test(line) || carry.length >= MAX_GAP) break
    else carry.unshift(line.trim())
  }
  if (!options.length || options[0]!.n !== 1) return null
  if (options.some((o, k) => o.n !== k + 1)) return null
  // The question: the nearest line above the options that asks something, inside the box.
  let question = ""
  let q = i
  for (let k = i; k >= 0 && k >= i - 15; k--) {
    const t = clean[k]!.trim()
    if (EDGE.test(clean[k]!)) break
    if (t.endsWith("?")) {
      question = t.slice(0, LABEL_MAX)
      q = k
      break
    }
  }
  if (!question) return null
  // What it asks about: the dialog's lines above the question (the command, the file), up to its
  // top edge, so a phone never approves something it wasn't shown. Without an edge (no frame, or
  // scrolled off): up to a blank line, and never answered from a phone.
  const body: string[] = []
  const top = edgeAbove(clean, q)
  let whole = top >= 0 && q - top - 1 <= BODY_MAX
  for (let k = q - 1; k > top && body.length < BODY_MAX; k--) {
    const t = clean[k]!.trim()
    if (!t) {
      if (top < 0) break // no frame: a blank line ends it
      continue
    }
    body.unshift(t.slice(0, LABEL_MAX))
  }
  if (!whole && top >= 0) body.unshift("…") // more above than is shown
  whole &&= last
  return {
    dialog: { kind: whole ? kindOf(question, options) : "question", question, body, options },
    last,
  }
}

/** The row of the dialog's top edge above the question, or -1. */
function edgeAbove(clean: string[], q: number): number {
  for (let k = q - 1; k >= 0; k--) if (EDGE.test(clean[k]!)) return k
  return -1
}

// A permission prompt (only one shown whole) asks whether to go ahead and offers "Yes" first (Claude: "Do you want to
// proceed?", "Do you want to make this edit…?"); anything else is a question with choices.
const kindOf = (question: string, options: DialogOption[]): Dialog["kind"] =>
  SCREEN.permissionAsk.test(question) && SCREEN.permissionYes.test(options[0]?.label ?? "")
    ? "permission"
    : "question"

/** The numbered dialog on the screen's last lines: its question, body and options, or null. */
export const parseDialog = (lines: string[]): Dialog | null => scan(lines)?.dialog ?? null

// (under it only blanks, its frame, its "Esc to …" footer: where the agent's input box would be;
// a numbered list in the agent's own reply has the input box under it)
// A selection dialog's key hints, its last line ("Enter to confirm · Esc to cancel", "Enter to
// select · ↑/↓ to navigate · Esc to cancel", "Esc to cancel · Tab to amend", Codex's "enter
// confirm · esc skip" and "Press enter to confirm or esc to cancel"). Not a working
// agent's "esc to interrupt", nor an idle input box's status line ("? for shortcuts").
const HINTS = SCREEN.dialogHints
// The cursor on a choice: "❯ No, exit", "❯ 1. Red", "› 2. …"
const CURSOR = SCREEN.cursor

/** A dialog that's the last thing on screen: the agent is waiting on it, not on a message. */
export const dialogAtBottom = (lines: string[]): Dialog | null => {
  const r = scan(lines)
  if (r?.last) return r.dialog
  // Not numbered, or numbered past a rule (Claude's trust prompt, its questions): its key-hint
  // footer as the last line, and a cursor on a choice above it within the dialog.
  const clean = lines.map((l) => l.replace(BORDER, "").trimEnd())
  let end = clean.length - 1
  while (end >= 0 && !clean[end]!.trim()) end--
  if (end < 0 || !HINTS.test(clean[end]!)) return null
  // "enter confirm / select" ends only a choice (OpenCode puts its choices on that line, no cursor);
  // "esc cancel" alone needs a cursor on a choice above it.
  const picks = SCREEN.pickHint.test(clean[end]!)
  for (let k = picks ? end : end - 1; k >= 0 && k >= end - 30; k--) {
    if (picks || CURSOR.test(clean[k]!)) {
      let question = ""
      for (let q = k - 1; q >= 0 && q >= k - 15; q--)
        if (clean[q]!.trim().endsWith("?")) {
          question = clean[q]!.trim().slice(0, LABEL_MAX)
          break
        }
      return { kind: "question", question, body: [], options: [] }
    }
  }
  return null
}

// The agent's own footer when it's at its prompt or working: Claude's "? for shortcuts" /
// "shift+tab to cycle" mode line and "esc to interrupt" spinner, Codex's "? for shortcuts",
// OpenCode's "esc interrupt … ctrl+p commands". Its last lines only (OpenCode keeps that line
// above a permission box, so higher up it says nothing).
const READY = SCREEN.ready

/** The agent's screen plainly shows it at its prompt or working, with no dialog at the bottom. */
export function agentReady(lines: string[]): boolean {
  if (dialogAtBottom(lines)) return false
  const tail = lines
    .map((l) => l.replace(BORDER, "").trimEnd())
    .filter((l) => l.trim())
    .slice(-2)
  return tail.some((l) => READY.test(l))
}

// (scrollback can't count: an earlier prompt with the same words isn't the input box)
/** The dialog read from the screen is the message itself, pasted in the agent's input box. */
export function dialogIsText(d: Dialog, text: string): boolean {
  const flat = (t: string) => t.replace(/\s+/g, " ").trim()
  const msg = flat(text)
  const question = flat(d.question).replace(/^[❯›>▶▸]\s*/, "") // (the input box's prompt mark)
  if (!question || !msg.includes(question)) return false
  return d.options.length > 0 && d.options.every((o) => msg.includes(flat(o.label).slice(0, 20)))
}

/** What a dialog asks about, in a line: its body's first line past its heading ("Bash command",
 *  "Edit file"): the command, the file. */
export function dialogSummary(d: Dialog): string | undefined {
  const lines = d.body.map((l) => l.trim()).filter(Boolean)
  const first = lines[0]
  if (first && lines.length > 1 && /^\S+( \S+)? (command|file|fetch|request)$/i.test(first))
    return lines[1]
  return first
}
