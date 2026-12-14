import type { NextConfig } from "next"

// A static site: `next build` writes plain HTML/JS to out/, served as is by Vercel.
const config: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  // no AGENTS.md written into the folder on `next dev`
  agentRules: false,
  experimental: { agentUpgrade: false },
}

export default config
