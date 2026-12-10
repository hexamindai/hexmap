import { describe, it, expect } from "vitest"
import { render, screen, act, fireEvent } from "@testing-library/react"
import { Rows, ROWS_PAGE } from "./chat-cards"
import { ChatWaiting } from "./chat-pane"
import { Activity } from "./chat-activity"
import type { ChatRow } from "../lib/chat-fold"
import type { ChatItem } from "../lib/remote-chat"

const tool = (id: string, extra: Record<string, unknown> = {}): ChatRow => ({
  kind: "item",
  item: { id, kind: "tool", name: "Bash", summary: `cmd ${id}`, ...extra } as never,
})

describe("the chat's timeline", () => {
  it("tool calls in a row are one timeline; text between splits it", () => {
    const rows: ChatRow[] = [
      tool("a", { done: 1, result: "" }),
      tool("b", { done: 1, result: "" }),
      { kind: "item", item: { id: "t", kind: "assistant", text: "between" } },
      tool("c", { done: 1, result: "" }),
    ]
    const { container } = render(<Rows rows={rows} />)
    const groups = container.querySelectorAll(".chat-steps")
    expect(groups).toHaveLength(2)
    expect(groups[0]!.querySelectorAll(".chat-step")).toHaveLength(2)
  })

  it("a running call spins; the call an ask waits on says so", () => {
    const { container } = render(
      <ChatWaiting.Provider value="w">
        <Rows rows={[tool("r"), tool("w", { callId: "w" })]} />
      </ChatWaiting.Provider>,
    )
    expect(container.querySelector(".chat-step.running")).not.toBeNull()
    expect(container.querySelector(".chat-step.waiting")).not.toBeNull()
    expect(screen.getByText("Waiting for you")).toBeInTheDocument()
  })
})

describe("a long conversation", () => {
  const said = (n: number): ChatRow[] =>
    Array.from({ length: n }, (_, i) => ({
      kind: "item",
      item: { id: `m${i}`, kind: i % 2 ? "assistant" : "user", text: `message ${i}` },
    }))

  it("shows its latest rows; Show earlier adds a page each time, then goes", () => {
    const n = ROWS_PAGE * 2 + 5
    render(<Rows rows={said(n)} />)
    expect(screen.queryByText("message 0")).toBeNull()
    expect(screen.getByText(`message ${n - ROWS_PAGE}`)).toBeInTheDocument()
    expect(screen.queryByText(`message ${n - ROWS_PAGE - 1}`)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /Show earlier/ }))
    expect(screen.getByText(`message ${n - 2 * ROWS_PAGE}`)).toBeInTheDocument()
    expect(screen.queryByText("message 0")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /Show earlier/ }))
    expect(screen.getByText("message 0")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Show earlier/ })).toBeNull()
  })

  it("follows new rows; once earlier rows are shown, they stay as more arrive", () => {
    const n = ROWS_PAGE + 10
    const { rerender } = render(<Rows rows={said(n)} />)
    rerender(<Rows rows={said(n + 1)} />) // (following: the window slides)
    expect(screen.queryByText("message 10")).toBeNull()
    expect(screen.getByText("message 11")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /Show earlier/ }))
    expect(screen.getByText("message 0")).toBeInTheDocument()
    rerender(<Rows rows={said(n + 5)} />)
    expect(screen.getByText("message 0")).toBeInTheDocument()
    expect(screen.getByText(`message ${n + 4}`)).toBeInTheDocument()
  })

  it("held, its first row gone from the feed (a tail): shows the rest from the top", () => {
    const n = ROWS_PAGE + 10
    const { rerender } = render(<Rows rows={said(n)} />)
    fireEvent.click(screen.getByRole("button", { name: /Show earlier/ }))
    rerender(<Rows rows={said(n + 3).slice(3)} />) // (the oldest three left the tail)
    expect(screen.getByText("message 3")).toBeInTheDocument()
    expect(screen.getByText(`message ${n + 2}`)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Show earlier/ })).toBeNull()
  })

  it("scrolled up, the window holds; back at the bottom, it follows again", () => {
    const n = ROWS_PAGE + 5
    let top = 0 // (the scroller: 1000 px of rows in a 100 px view)
    const box = (rows: ChatRow[]) => (
      <div
        className="chat-scroll"
        ref={(el) => {
          if (!el) return
          Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => 1000 })
          Object.defineProperty(el, "clientHeight", { configurable: true, get: () => 100 })
          Object.defineProperty(el, "scrollTop", {
            configurable: true,
            get: () => top,
            set: (v) => (top = v),
          })
        }}
      >
        <Rows rows={rows} />
      </div>
    )
    const { rerender, container } = render(box(said(n)))
    // (up at the top from the start: held at its first row as rows arrive)
    rerender(box(said(n + 3)))
    expect(screen.getByText("message 5")).toBeInTheDocument()
    top = 900
    act(() => {
      container.querySelector(".chat-scroll")!.dispatchEvent(new Event("scroll"))
    })
    rerender(box(said(n + 4)))
    expect(screen.queryByText("message 5")).toBeNull()
    expect(screen.getByText("message 9")).toBeInTheDocument()
  })

  it("held at a fold of reads that regroups (one errs): holds on, from its item", () => {
    const read = (id: string, extra = {}): ChatItem =>
      ({ id, kind: "tool", name: "Read", summary: id, done: 1, result: "", ...extra }) as never
    const fold = (...ids: string[]): ChatRow => ({
      kind: "tools",
      id: ids[0]!,
      name: "Read",
      items: ids.map((i) => read(i)) as never,
    })
    const tail = said(ROWS_PAGE + 5)
    const { rerender } = render(<Rows rows={[fold("r1", "r2"), ...tail]} />)
    fireEvent.click(screen.getByRole("button", { name: /Show earlier/ }))
    // (r1 erred: it's its own row now, r2 a fold of one)
    rerender(
      <Rows
        rows={[
          { kind: "item", item: read("r1", { error: true }) },
          fold("r2"),
          ...tail,
          ...said(0),
        ]}
      />,
    )
    expect(screen.queryByRole("button", { name: /Show earlier/ })).toBeNull()
    expect(screen.getByText(`message ${ROWS_PAGE + 4}`)).toBeInTheDocument()
  })

  it("its head shows over the first row only, once nothing is hidden", () => {
    const head = <p>Older messages are elsewhere.</p>
    render(<Rows rows={said(ROWS_PAGE + 1)} head={head} />)
    expect(screen.queryByText("Older messages are elsewhere.")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /Show earlier/ }))
    expect(screen.getByText("Older messages are elsewhere.")).toBeInTheDocument()
  })

  it("a short one shows whole, with no button", () => {
    render(<Rows rows={said(5)} />)
    expect(screen.getByText("message 0")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Show earlier/ })).toBeNull()
  })
})

describe("the agent's activity", () => {
  it("thinking with its seconds, then 'Thought for', then working", () => {
    const t0 = Date.now() - 5000
    const { rerender } = render(
      <Activity
        phase="working"
        thinking={t0}
        writing={false}
        asking={false}
        label="Claude"
        kind="claude"
      />,
    )
    expect(screen.getByText("Thinking…")).toBeInTheDocument()
    expect(screen.getByText("5s")).toBeInTheDocument()
    act(() =>
      rerender(
        <Activity
          phase="working"
          thinking={0}
          writing={false}
          asking={false}
          label="Claude"
          kind="claude"
        />,
      ),
    )
    expect(screen.getByText(/Thought for \ds/)).toBeInTheDocument()
    expect(screen.getByText("Claude is working…")).toBeInTheDocument()
    act(() =>
      rerender(
        <Activity
          phase="idle"
          thinking={0}
          writing={false}
          asking={false}
          label="Claude"
          kind="claude"
        />,
      ),
    )
    expect(screen.queryByText(/Thought for/)).toBeNull()
  })
})
