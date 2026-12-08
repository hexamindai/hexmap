// The built-in starting points a policy file `extends` (Relaxed, Balanced, Strict). Pure data.
import type { PresetName, Rule } from "./types"

const secrets: Rule = {
  name: "Never read secret files",
  decision: "block",
  tools: ["Read", "Edit", "MultiEdit", "Write", "Grep", "NotebookEdit", "Bash"],
  when: {
    any: [
      {
        all: [
          {
            field: "path",
            tests: {
              glob: ["**/.env", "**/.env.*", "**/*.pem", "**/id_rsa*", "~/.ssh/**", "~/.aws/**"],
            },
          },
          { not: { field: "path", tests: { glob: ["**/.env.example", "**/.env.sample"] } } },
        ],
      },
      // (a command naming one: `cat .env.local`; a guardrail, it doesn't parse the shell)
      {
        field: "command",
        tests: {
          regex:
            "(^|[\\s'\"/=])(\\.env(\\.(?!example\\b|sample\\b)[\\w.-]+)?|id_rsa\\w*|[\\w.-]+\\.pem)(?=$|[\\s'\";|&)])",
        },
      },
    ],
  },
  reason: "Secret files stay out of the agent's context.",
  source: "preset",
}
const forcePush: Rule = {
  name: "Block force pushes",
  decision: "block",
  tools: ["Bash"],
  when: { field: "command", tests: { regex: "git\\s+push\\b.*(--force|\\s-f\\b)" } },
  reason: "A force push rewrites shared history.",
  source: "preset",
}
const pipeToShell: Rule = {
  name: "Block running a downloaded script",
  decision: "block",
  tools: ["Bash"],
  when: { field: "command", tests: { regex: "(curl|wget)\\b[^|]*\\|\\s*(sudo\\s+)?(ba|z)?sh\\b" } },
  source: "preset",
}
const sudo: Rule = {
  name: "Block commands run as administrator",
  decision: "block",
  tools: ["Bash"],
  // (any `sudo` word: after a separator, a newline, `$(`, a backtick… a guardrail)
  when: { field: "command", tests: { regex: "(^|[^\\w./-])sudo(?=\\s|$)" } },
  source: "preset",
}
const deletes: Rule = {
  name: "Ask before deleting files",
  decision: "ask",
  tools: ["Bash"],
  when: { field: "command", tests: { regex: "\\brm\\s+(-\\w+\\s+)*-\\w*[rR]" } },
  source: "preset",
}
const pushMain: Rule = {
  name: "Ask before pushing to main or release branches",
  decision: "ask",
  tools: ["Bash"],
  when: { field: "command", tests: { regex: "git\\s+push\\b.*\\b(main|master|release/\\S+)\\b" } },
  source: "preset",
}
const installs: Rule = {
  name: "Ask before installing packages",
  decision: "ask",
  tools: ["Bash"],
  when: {
    field: "command",
    tests: {
      regex:
        "\\b(npm|pnpm|yarn|bun)\\s+(i|install|add)\\b|\\bpip3?\\s+install\\b|\\bbrew\\s+install\\b",
    },
  },
  source: "preset",
}
const outside: Rule = {
  name: "Ask before changing files outside the project",
  decision: "ask",
  tools: ["Edit", "MultiEdit", "Write", "NotebookEdit"],
  when: { not: { field: "path", tests: { inside: "project" } } },
  source: "preset",
}
const strictBash: Rule = {
  name: "Ask before commands that aren't on the short list",
  decision: "ask",
  tools: ["Bash"],
  when: {
    not: {
      field: "command",
      tests: {
        regex:
          // one line, one command off the list: no separator, newline, redirection,
          // substitution, or find's -exec / -delete
          "^(?![\\s\\S]*(?:[\\n\\r]|\\s-(?:exec|execdir|delete|ok|okdir)\\b))\\s*(git\\s+(status|diff|log|show)|ls|pwd|cat|head|tail|wc|rg|grep|find|(npm|pnpm|yarn)\\s+(test|run\\s+(test|lint|build))|make\\s+(test|check|lint))\\b[^;&|`$<>]*$",
      },
    },
  },
  source: "preset",
}

const RELAXED = [secrets, forcePush, pipeToShell, sudo]
const BALANCED = [...RELAXED, deletes, pushMain, installs, outside]

export const PRESET_RULES: Record<PresetName, readonly Rule[]> = {
  none: [],
  relaxed: RELAXED,
  balanced: BALANCED,
  strict: [...BALANCED, strictBash],
}

/** Stricter first: a project's file can't loosen the user's starting point. */
const ORDER: PresetName[] = ["none", "relaxed", "balanced", "strict"]
export const stricter = (a: PresetName, b: PresetName): PresetName =>
  ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b

export const PRESET_LABELS: Record<
  Exclude<PresetName, "none">,
  { title: string; blurb: string }
> = {
  relaxed: {
    title: "Relaxed",
    blurb: "Blocks only the dangerous: secrets, force pushes, sudo. Everything else runs.",
  },
  balanced: {
    title: "Balanced",
    blurb:
      "Also asks you before deleting files, pushing, installing packages and editing outside the project.",
  },
  strict: { title: "Strict", blurb: "Asks before any command that isn't on a short list." },
}
