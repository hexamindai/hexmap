// The worker's chat readers (SessionsOps "chat"): one per pane, versioned, released safely.
import { beforeEach, describe, expect, it, vi } from "vitest"
import { SessionsOps, type SessionsReply } from "./sessions-ops"
import type { ChatLead } from "./agents/chat"

// A fake reader per lead: `items` grows when the test pushes to it; read() reports what's new.
const made: { key: string; closed: boolean; push: (t: string) => void }[] = []
vi.mock("./agents/chat", () => {
  return {
    chatReaderFor: (lead: ChatLead) => {
      const items: { id: string; kind: "user"; text: string }[] = []
      let fresh: typeof items = []
      const r = {
        key: lead.sessionId,
        closed: false,
        push: (t: string) => {
          const it = { id: `${items.length}`, kind: "user" as const, text: t }
          items.push(it)
          fresh.push(it)
        },
        log: { items },
        restarted: false,
        read: async () => {
          const out = fresh
          fresh = []
          return out
        },
        close: () => {
          r.closed = true
        },
      }
      made.push(r)
      return r
    },
  }
})

const lead = (id: string): ChatLead => ({
  agent: "claude",
  sessionId: id,
  files: [`/t/${id}.jsonl`],
})

function ops() {
  const replies = new Map<number, SessionsReply>()
  const o = new SessionsOps({}, (r) => replies.set(r.id, r))
  let n = 0
  const chat = async (pane: string, l: ChatLead | null, known?: { key: string; rev: number }) => {
    const id = ++n
    o.handle({ id, op: "chat", pane, lead: l, ...(known ? { known } : {}) })
    await vi.waitFor(() => expect(replies.has(id)).toBe(true))
    const r = replies.get(id)!
    return "value" in r ? r.value : r
  }
  return { chat }
}

describe("SessionsOps chat", () => {
  beforeEach(() => {
    made.length = 0
  })

  it("reads, then answers unchanged until something moves", async () => {
    const { chat } = ops()
    const first = (await chat("p", lead("a"))) as { key: string; rev: number; items: unknown[] }
    expect(first.items).toEqual([])
    made[0]!.push("hi")
    const second = (await chat("p", lead("a"), { key: first.key, rev: first.rev })) as {
      rev: number
      items: unknown[]
    }
    expect(second.items).toHaveLength(1)
    const third = await chat("p", lead("a"), { key: first.key, rev: second.rev })
    expect(third).toMatchObject({ unchanged: true })
  })

  it("a new lead closes the old reader", async () => {
    const { chat } = ops()
    await chat("p", lead("a"))
    await chat("p", lead("b"))
    expect(made.map((m) => [m.key, m.closed])).toEqual([
      ["a", true],
      ["b", false],
    ])
  })

  it("two first reads at once share one reader", async () => {
    const { chat } = ops()
    await Promise.all([chat("p", lead("a")), chat("p", lead("a"))])
    expect(made).toHaveLength(1)
  })

  it("a release closes the reader; a release with none is fine", async () => {
    const { chat } = ops()
    await chat("p", lead("a"))
    expect(await chat("p", null)).toBeNull()
    expect(made[0]!.closed).toBe(true)
    expect(await chat("q", null)).toBeNull()
  })
})
