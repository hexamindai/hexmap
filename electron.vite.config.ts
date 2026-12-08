import { defineConfig, externalizeDepsPlugin } from "electron-vite"
import react from "@vitejs/plugin-react"
import { build as esbuild } from "esbuild"
import { cspPlugin } from "./electron/csp"

// The terminal sessions' policy gate runs outside Electron, under the user's `node`: one CommonJS
// file with the engine inlined, built after main (docs/plan/active/PR4_POLICY_GATE.md).
const policyGate = {
  name: "hexmap-policy-gate",
  async closeBundle() {
    const one = (entry: string, outfile: string) =>
      esbuild({
        stdin: { contents: entry, resolveDir: __dirname, loader: "ts" },
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node18",
        outfile,
        logLevel: "warning",
      })
    await Promise.all([
      one(
        'import { main } from "./electron/agents/claude-policy-gate"; main()',
        "out/main/policy-gate.cjs",
      ),
      // the chat gate's worker thread: one file too (copied out of the asar to run)
      one('import "./electron/policy/gate-worker"', "out/main/policy-worker.cjs"),
    ])
  },
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin(), policyGate],
    build: {
      outDir: "out/main",
      // Utility processes main forks: fs-worker (folder reads), sessions-worker (past sessions),
      // remote-host (remote control's server).
      lib: {
        entry: {
          main: "electron/main.ts",
          "fs-worker": "electron/fs-worker.ts",
          "sessions-worker": "electron/sessions-worker.ts",
          "remote-host": "electron/remote-host.ts",
          "remote-client": "electron/remote-client.ts",
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: "out/preload",
      lib: { entry: "electron/preload.ts" },
    },
  },
  renderer: {
    root: ".",
    build: {
      outDir: "out/renderer",
      // remote.html: the phone's web app, served by the remote-host worker (never by Electron).
      rollupOptions: { input: { index: "index.html", remote: "remote.html" } },
    },
    plugins: [react(), cspPlugin()],
    // Web Workers (the highlighter) as ES modules: they load their languages lazily (chunks).
    worker: { format: "es" },
    server: { port: 1420, strictPort: true },
  },
})
