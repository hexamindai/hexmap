// A bundled file copied out of the app (its asar) to where a plain `node` or a worker thread can
// run it: written only when it changed, atomically (a running copy is never half-written).
import fs from "node:fs"

/** Copies `from` to `to` when they differ; `to`. Throws when `from` can't be read. */
export function copyOut(from: string, to: string): string {
  const text = fs.readFileSync(from)
  let same = false
  try {
    same = fs.readFileSync(to).equals(text)
  } catch {
    /* first copy */
  }
  if (!same) {
    const tmp = `${to}.${process.pid}.tmp`
    fs.writeFileSync(tmp, text)
    fs.renameSync(tmp, to)
  }
  return to
}
