"use client"
import { useState } from "react"

/** A shell command with a copy button. */
export function CopyCommand({ cmd }: { cmd: string }) {
  const [done, setDone] = useState(false)
  return (
    <div className="copy">
      <code>
        <span className="pr">$</span> {cmd}
      </code>
      <button
        onClick={() => {
          navigator.clipboard.writeText(cmd).then(
            () => {
              setDone(true)
              setTimeout(() => setDone(false), 1400)
            },
            () => {}, // no clipboard access: the command stays selectable
          )
        }}
      >
        {done ? "Copied" : "Copy"}
      </button>
    </div>
  )
}
