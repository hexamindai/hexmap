import { afterAll, describe, expect, it } from "vitest"
import { execOff, stopExecWorker } from "./exec-off"

const node = process.execPath

describe("execOff (execFile in a worker thread)", () => {
  afterAll(() => stopExecWorker())

  it("gives stdout and stderr, in cwd, with env", async () => {
    const r = await execOff(
      node,
      ["-e", "process.stdout.write(process.cwd() + '|' + process.env.HX_T); console.error('e')"],
      { cwd: "/", env: { ...process.env, HX_T: "yes" } },
    )
    expect(r.stdout).toBe("/|yes")
    expect(r.stderr.trim()).toBe("e")
  })

  it("uses main's env as it is now (not the worker's copy from its start)", async () => {
    process.env.HX_LATE = "late"
    try {
      const r = await execOff(node, ["-e", "process.stdout.write(process.env.HX_LATE ?? '')"])
      expect(r.stdout).toBe("late")
    } finally {
      delete process.env.HX_LATE
    }
  })

  it("rejects as execFile does: the exit code, with what it printed", async () => {
    const e = await execOff(node, ["-e", "console.log('out'); process.exit(3)"]).catch((x) => x)
    expect(e).toBeInstanceOf(Error)
    expect(e.code).toBe(3)
    expect(e.stdout).toBe("out\n")
  })

  it("a missing program: ENOENT", async () => {
    const e = await execOff("hexmap-no-such-program", []).catch((x) => x)
    expect(e.code).toBe("ENOENT")
  })

  it("a timeout kills it (killed, SIGTERM)", async () => {
    const e = await execOff(node, ["-e", "setTimeout(() => {}, 10000)"], { timeout: 200 }).catch(
      (x) => x,
    )
    expect(e.killed).toBe(true)
    expect(e.signal).toBe("SIGTERM")
  })

  it("runs many at once, each answer to its own call", async () => {
    const rs = await Promise.all(
      Array.from({ length: 8 }, (_, i) => execOff(node, ["-e", `process.stdout.write("${i}")`])),
    )
    expect(rs.map((r) => r.stdout)).toEqual(["0", "1", "2", "3", "4", "5", "6", "7"])
  })

  it("a read out when its worker goes still gets its answer (run again, on main)", async () => {
    const call = execOff(node, ["-e", "setTimeout(() => process.stdout.write('late'), 300)"])
    await new Promise((r) => setTimeout(r, 50))
    await stopExecWorker()
    expect((await call).stdout).toBe("late")
  })

  it("options that can't cross to the worker: run on main", async () => {
    const r = await execOff(node, ["-e", "process.stdout.write('main')"], {
      bad: () => {},
    } as never)
    expect(r.stdout).toBe("main")
  })

  it("starts a fresh worker after one is gone", async () => {
    await stopExecWorker()
    const r = await execOff(node, ["-e", "process.stdout.write('again')"])
    expect(r.stdout).toBe("again")
  })
})
