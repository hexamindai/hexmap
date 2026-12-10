// A demo `claude` speaking the Agent SDK's stream-json protocol: a scripted, realistic turn
// chosen by the first message (thinking, a streamed reply, several tool calls with results).
// Each tool call goes through hexmap's PreToolUse hook (the policy gate) first: a deny is a
// blocked call, an ask raises hexmap's card (can_use_tool), no decision runs it.
import fs from "node:fs"
import readline from "node:readline"
import { randomUUID } from "node:crypto"

const arg = (n) => {
  for (const [i, a] of process.argv.entries()) {
    if (a === n) return process.argv[i + 1]
    if (a.startsWith(`${n}=`)) return a.slice(n.length + 1)
  }
}
const SID = arg("--session-id") || arg("--resume") || randomUUID()
const TDIR = `${process.env.HOME}/.claude/projects/${process.cwd().replace(/[^A-Za-z0-9]/g, "-")}`
const tline = (o) => {
  try {
    fs.mkdirSync(TDIR, { recursive: true })
    fs.appendFileSync(
      `${TDIR}/${SID}.jsonl`,
      JSON.stringify({
        ...o,
        sessionId: SID,
        cwd: process.cwd(),
        timestamp: new Date().toISOString(),
      }) + "\n",
    )
  } catch {
    /* a transcript it can't write: the chat goes on */
  }
}
const out = (o) => {
  if ((o.type === "assistant" || o.type === "user") && o.uuid)
    tline({ type: o.type, uuid: o.uuid, message: o.message })
  process.stdout.write(JSON.stringify(o) + "\n")
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const base = () => ({ uuid: randomUUID(), session_id: SID, parent_tool_use_id: null })
const pending = new Map()
let reqN = 0
const request = (req) =>
  new Promise((resolve) => {
    const id = `req_${++reqN}`
    pending.set(id, resolve)
    out({ type: "control_request", request_id: id, request: req })
  })
let hookIds = []
let cancelled = false
const MODEL = "claude-opus-5-5"

async function think(ms) {
  out({
    type: "stream_event",
    ...base(),
    event: {
      type: "content_block_start",
      index: 0,
      content_block: { type: "thinking", thinking: "" },
    },
  })
  const steps = Math.max(1, Math.round(ms / 700))
  for (let i = 0; i < steps; i++) {
    await sleep(700)
    out({
      type: "stream_event",
      ...base(),
      event: {
        type: "content_block_delta",
        index: 0,
        delta: { type: "thinking_delta", thinking: "…" },
      },
    })
  }
  out({ type: "stream_event", ...base(), event: { type: "content_block_stop", index: 0 } })
  out({
    type: "assistant",
    ...base(),
    message: {
      id: randomUUID(),
      role: "assistant",
      model: MODEL,
      content: [{ type: "thinking", thinking: "Planning.", signature: "x" }],
    },
  })
}
async function say(text) {
  out({
    type: "stream_event",
    ...base(),
    event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
  })
  for (const w of text.match(/\S+\s*/g)) {
    out({
      type: "stream_event",
      ...base(),
      event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: w } },
    })
    await sleep(45)
    if (cancelled) throw new Error("interrupted")
  }
  out({
    type: "assistant",
    ...base(),
    message: {
      id: randomUUID(),
      role: "assistant",
      model: MODEL,
      content: [{ type: "text", text }],
    },
  })
}
let tn = 0
/** One tool call: the gate's hook first, then the user's answer when it asks. */
async function tool(name, input, result, ms = 1200) {
  const tid = `toolu_demo_${SID.slice(0, 6)}_${++tn}`
  out({
    type: "assistant",
    ...base(),
    message: {
      id: randomUUID(),
      role: "assistant",
      model: MODEL,
      content: [{ type: "tool_use", id: tid, name, input }],
    },
  })
  let decision = null
  let reason = ""
  for (const cb of hookIds) {
    const r = await request({
      subtype: "hook_callback",
      callback_id: cb,
      input: {
        session_id: SID,
        transcript_path: `${TDIR}/${SID}.jsonl`,
        cwd: process.cwd(),
        hook_event_name: "PreToolUse",
        tool_name: name,
        tool_input: input,
        tool_use_id: tid,
      },
      tool_use_id: tid,
    })
    const o = r?.response?.hookSpecificOutput
    if (o?.permissionDecision) {
      decision = o.permissionDecision
      reason = o.permissionDecisionReason ?? ""
    }
  }
  let ok = true
  let content = result
  if (decision === "deny") {
    ok = false
    content = reason || "Blocked by a hook."
  } else if (decision === "ask") {
    const r = await request({ subtype: "can_use_tool", tool_name: name, input, tool_use_id: tid })
    ok = r?.response?.behavior === "allow"
    if (!ok) content = "The user declined."
  }
  if (ok) await sleep(ms)
  if (cancelled) throw new Error("interrupted")
  out({
    type: "user",
    ...base(),
    message: {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: tid, content, is_error: !ok }],
    },
  })
  grown += Math.round(String(content).length / 4) + 400
  return ok
}

const SCENES = {
  address: async () => {
    await think(4200)
    await say(
      "I'll read the checkout form's validators first, then make the ZIP and postal code checks follow each country's rules.",
    )
    await tool(
      "Read",
      { file_path: `${process.cwd()}/src/checkout/validators.ts` },
      fileBody("export function validatePostal(country, value) {", 620),
    )
    await tool(
      "Grep",
      { pattern: "postal|zip", path: `${process.cwd()}/src` },
      "src/checkout/validators.ts:12\nsrc/checkout/AddressForm.tsx:48\nsrc/checkout/countries.ts:5",
    )
    await tool("Read", { file_path: `${process.cwd()}/.env.local` }, "")
    await say(
      "I can't read the env file, that's fine: the country rules live in `countries.ts`. Making the checks explicit now.",
    )
    await tool(
      "Edit",
      {
        file_path: `${process.cwd()}/src/checkout/validators.ts`,
        old_string: "a",
        new_string: "b",
      },
      "The file was updated.",
    )
    await tool(
      "Bash",
      { command: "pnpm test validators AddressForm" },
      "Test Files  2 passed (2)\n     Tests  27 passed (27)",
      2200,
    )
    await say("Tests pass. I'll deploy the preview so you can try it.")
    await tool(
      "Bash",
      { command: "pnpm deploy --prod" },
      "Deployed to https://checkout-web.example.dev",
      1500,
    )
    await say("Done: postal codes now follow each country's rules, with 27 tests passing.")
  },
  retry: async () => {
    await think(3000)
    await say(
      "The client gives up on the first timeout. I'll add retries with backoff for 429s and 5xx, capped at three tries.",
    )
    await tool(
      "Read",
      { file_path: `${process.cwd()}/hexkit/client.py` },
      fileBody("class Client:", 210),
    )
    await tool(
      "Edit",
      { file_path: `${process.cwd()}/hexkit/client.py`, old_string: "a", new_string: "b" },
      "The file was updated.",
    )
    await tool(
      "Write",
      { file_path: `${process.cwd()}/tests/test_retry.py`, content: "…" },
      "File created.",
    )
    await tool("Bash", { command: "pytest tests -q" }, "38 passed in 4.21s", 2500)
    await say(
      "Retries are in: three tries with exponential backoff and jitter, on 429 and 5xx only. 38 tests pass, including 6 new ones for the retry paths.",
    )
  },
  graph: async () => {
    await think(3600)
    await say(
      "The graph lays itself out on every poll. I'll cache the layout per repo and only redo it when the PRs change.",
    )
    await tool(
      "Grep",
      { pattern: "layoutGraph", path: `${process.cwd()}/src` },
      "src/lib/pr-graph.ts:88\nsrc/components/pr-graph-view.tsx:41",
    )
    await tool(
      "Read",
      { file_path: `${process.cwd()}/src/lib/pr-graph.ts` },
      fileBody("export function layoutGraph(nodes, edges) {", 301),
    )
    await tool(
      "Edit",
      { file_path: `${process.cwd()}/src/lib/pr-graph.ts`, old_string: "a", new_string: "b" },
      "The file was updated.",
    )
    await tool(
      "Bash",
      { command: "npx vitest run src/lib/pr-graph" },
      "Tests  41 passed (41)",
      2200,
    )
    await say("Tests pass. Pushing over the old branch.")
    await tool("Bash", { command: "git push --force origin perf/pr-graph-cache" }, "")
    await say(
      "The force push was blocked by your rule, so I'll leave the branch as it is and open a new one instead when you're ready. The layout is cached now: a poll with no PR change skips it.",
    )
  },
}

// What fills the context, as Claude reports it (/context): it grows with each tool result.
let grown = 0
function contextUsage() {
  const used = [
    ["messages", "Messages", 18_000 + grown],
    ["system_tools", "System tools", 12_400],
    ["memory_files", "Memory files", 4_000],
    ["system_prompt", "System prompt", 3_100],
    ["mcp_tools", "MCP tools", 2_200],
    ["skills", "Skills", 1_800],
  ]
  const total = used.reduce((n, [, , t]) => n + t, 0)
  const max = 200_000
  return {
    categories: [
      ...used.map(([id, name, tokens]) => ({ id, name, tokens, color: "", kind: "used" })),
      { id: "free_space", name: "Free space", tokens: max - total, color: "", kind: "free" },
    ],
    totalTokens: total,
    maxTokens: max,
    rawMaxTokens: max,
    percentage: Math.round((total / max) * 100),
    gridRows: [],
    model: MODEL,
    memoryFiles: [],
    mcpTools: [],
    agents: [],
    isAutoCompactEnabled: true,
    autoCompactThreshold: 160_000,
  }
}

/** A file's text, `lines` long (a Read result the size of a real one). */
const fileBody = (head, lines) =>
  [
    head,
    ...Array.from(
      { length: lines },
      (_, i) =>
        `  ${String(i + 2).padStart(4)}  const field${i} = validateField(form, "field${i}", rules)`,
    ),
  ].join("\n")

async function turn(text) {
  cancelled = false
  tline({ type: "user", uuid: randomUUID(), message: { role: "user", content: text } })
  out({
    type: "system",
    subtype: "init",
    ...base(),
    cwd: process.cwd(),
    model: MODEL,
    tools: ["Bash", "Read", "Edit", "Write", "Grep"],
    mcp_servers: [],
    permissionMode: "default",
    slash_commands: [],
    apiKeySource: "none",
    claude_code_version: "2.1.337",
    output_style: "default",
    skills: [],
    plugins: [],
  })
  await sleep(300)
  try {
    const key = /address|postal/i.test(text) ? "address" : /retr/i.test(text) ? "retry" : "graph"
    await SCENES[key]()
    out({
      type: "result",
      subtype: "success",
      is_error: false,
      result: "done",
      ...base(),
      duration_ms: 1,
      duration_api_ms: 1,
      num_turns: 1,
      total_cost_usd: 0.42,
      usage: {},
    })
  } catch {
    out({
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
      ...base(),
      duration_ms: 1,
      duration_api_ms: 1,
      num_turns: 1,
      total_cost_usd: 0,
      usage: {},
    })
  }
}

let busy = Promise.resolve()
const rl = readline.createInterface({ input: process.stdin })
rl.on("line", (line) => {
  let m
  try {
    m = JSON.parse(line)
  } catch {
    return
  }
  if (m.type === "control_request") {
    const sub = m.request?.subtype
    if (sub === "initialize")
      hookIds = (m.request?.hooks?.PreToolUse ?? []).flatMap((x) => x.hookCallbackIds ?? [])
    const response =
      sub === "initialize"
        ? {
            commands: [],
            models: [],
            account: {},
            output_style: "default",
            available_output_styles: [],
          }
        : sub === "get_context_usage"
          ? contextUsage()
          : {}
    out({
      type: "control_response",
      response: { subtype: "success", request_id: m.request_id, response },
    })
    if (sub === "interrupt") {
      cancelled = true
      for (const [id, r] of pending) {
        pending.delete(id)
        r({ response: { behavior: "deny" } })
      }
    }
  } else if (m.type === "control_response") {
    const id = m.response?.request_id
    const r = pending.get(id)
    pending.delete(id)
    r?.(m.response)
  } else if (m.type === "user") {
    const text =
      typeof m.message?.content === "string"
        ? m.message.content
        : JSON.stringify(m.message?.content)
    busy = busy.then(() => turn(text))
  }
})
rl.on("close", () => setTimeout(() => process.exit(0), 50))
