import { existsSync } from 'fs'
import { homedir } from 'os'
import { join, delimiter } from 'path'

/**
 * Resolve the absolute path to the `claude` CLI.
 *
 * When the packaged Electron app is launched from Finder/LaunchServices,
 * `process.env.PATH` only contains the macOS system default
 * (`/usr/bin:/bin:/usr/sbin:/sbin`) — not the user's shell PATH. So
 * invoking `spawn('claude', ...)` fails with ENOENT for most users
 * whose `claude` lives in `~/.local/bin`, `~/.claude/local/...`, or
 * a Homebrew prefix.
 *
 * This helper checks a list of common install locations, plus whatever
 * is in `process.env.PATH`, and returns the first executable it finds.
 * Falls back to the bare name `"claude"` so callers can still bubble up
 * a sensible error if nothing is found.
 *
 * Result is cached for the lifetime of the process (re-invalidate by
 * calling `resetClaudeCliPathCache()` in tests).
 */

const BIN_NAME = 'claude'

function candidateLocations(): string[] {
  const home = homedir()
  const pathDirs = (process.env.PATH ?? '').split(delimiter).filter(Boolean)

  // Order matters: prefer user-level installs before system ones so we pick
  // up a freshly-installed CLI even if an older copy lingers on PATH.
  const known = [
    join(home, '.local', 'bin', BIN_NAME),
    join(home, '.claude', 'local', 'node_modules', '.bin', BIN_NAME),
    join(home, '.claude', 'local', BIN_NAME),
    '/opt/homebrew/bin/' + BIN_NAME, // Apple Silicon Homebrew
    '/usr/local/bin/' + BIN_NAME, // Intel Homebrew / common symlink target
    '/usr/bin/' + BIN_NAME,
  ]

  const fromPath = pathDirs.map((dir) => join(dir, BIN_NAME))

  // De-duplicate while preserving order
  return Array.from(new Set([...known, ...fromPath]))
}

let cachedPath: string | null = null

export function resolveClaudeCliPath(): string {
  if (cachedPath) return cachedPath

  for (const candidate of candidateLocations()) {
    if (existsSync(candidate)) {
      cachedPath = candidate
      return cachedPath
    }
  }

  // Nothing found — return the bare name and let the caller surface the
  // ENOENT. This preserves the pre-fix behaviour for environments we
  // haven't accounted for.
  return BIN_NAME
}

export function resetClaudeCliPathCache(): void {
  cachedPath = null
}
