// Which hexmap "profile" this process is: its app name, config dir, Electron user-data dir,
// single-instance lock and shell-integration dir. A dev build (`make run`) is the `dev`
// profile by default, so it runs beside an installed hexmap without sharing any of its
// state. `--profile=<name>` picks another one; a dev build also takes HEXMAP_PROFILE, an
// installed one never does (docs/architecture/GOTCHAS.md#profiles).

import { AGENT_ENV_VARS, AGENT_MERGED_VARS } from "./agents"

/** The installed app's profile — the plain `hexmap` names and dirs. */
export const DEFAULT_PROFILE = ""

// Lowercase letters, digits and `-`: it becomes part of a directory name.
const PROFILE_RE = /^[a-z0-9][a-z0-9-]{0,31}$/

/** This process's profile: `--profile=` wins; HEXMAP_PROFILE only for a dev build (an
 *  installed app ignores ambient env); else `dev` unpackaged, default packaged. */
export function resolveProfile(o: {
  flag?: string // --profile=<name> (undefined = not passed)
  env?: string // HEXMAP_PROFILE
  packaged: boolean
}): { profile: string } | { error: string } {
  if (o.flag !== undefined) return parseName(o.flag, "--profile")
  if (!o.packaged && o.env?.trim()) return parseName(o.env, "HEXMAP_PROFILE")
  return { profile: o.packaged ? DEFAULT_PROFILE : "dev" }
}

function parseName(raw: string, source: string): { profile: string } | { error: string } {
  const v = raw.trim().toLowerCase()
  if (v === "default" || v === "prod") return { profile: DEFAULT_PROFILE }
  if (PROFILE_RE.test(v)) return { profile: v }
  // Never guess: falling back could open another profile's (or the real) settings and layout.
  return {
    error: `${source}="${raw}" isn't a valid profile name (use lowercase letters, digits and -, up to 32).`,
  }
}

export interface ProfileNames {
  appName: string // app.setName + the config / user-data / temp dir name ("hexmap-dev")
  label: string // shown in the UI and window title ("" for the default profile)
}

/** The app's name. */
export const APP_NAME = "hexmap"

export function profileNames(profile: string, base = APP_NAME): ProfileNames {
  return profile ? { appName: `${base}-${profile}`, label: profile } : { appName: base, label: "" }
}

/** What a window, dialog or dock says this instance is: "hexmap" / "hexmap (dev)". */
export const displayName = (n: ProfileNames): string => (n.label ? `hexmap (${n.label})` : "hexmap")

// Set per pane by the hexmap that spawned a shell. A hexmap started from such a shell must
// not inherit them: they point at the parent's hook files, pane ids and integration dir.
const PARENT_INSTANCE_VARS = [
  "HEXMAP_PROFILE",
  ...AGENT_ENV_VARS, // each agent's paths (HEXMAP_CLAUDE_SETTINGS, …)
  "HEXMAP_AGENT_EVENTS",
  "HEXMAP_PANE_ID",
  "HEXMAP_AGENT", // the agent wrappers mark what each agent starts (AGENT_PROCESSES.md)
  "HEXMAP_SHARE_HISTORY",
  "HEXMAP_SHELL_INTEGRATION",
  "HEXMAP_ZDOTDIR",
  "HEXMAP_USER_ZDOTDIR",
]
// The same vars under minmux's names (hexmap is a fork of it): a hexmap started from a minmux
// pane must not fire minmux's hooks or share its pane ids. smterm was minmux's old name.
const LEGACY_INSTANCE_VARS = ["MINMUX_", "SMTERM_"].flatMap((pre) =>
  PARENT_INSTANCE_VARS.map((k) => k.replace(/^HEXMAP_/, pre)),
)

/** Drop a parent hexmap's per-pane vars from `env` (in place); returns the names removed or cleaned. */
export function scrubParentInstanceEnv(env: Record<string, string | undefined>): string[] {
  const removed = [...PARENT_INSTANCE_VARS, ...LEGACY_INSTANCE_VARS].filter(
    (k) => env[k] !== undefined,
  )
  for (const k of removed) delete env[k]
  // The user's own vars an agent added to: keep theirs, take the parent's part out.
  for (const [k, strip] of AGENT_MERGED_VARS) {
    const v = env[k]
    if (v === undefined) continue
    const kept = strip(v)
    if (kept === v) continue
    if (kept === undefined) delete env[k]
    else env[k] = kept
    removed.push(k)
  }
  return removed
}
