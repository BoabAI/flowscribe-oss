import { execFileSync, spawn } from 'child_process'
import { resolveClaudeCliPath } from './claude-cli-path'

/**
 * Check whether the Claude CLI is authenticated.
 * Spawns `claude auth status` and inspects the output for success indicators.
 */
export async function checkClaudeAuth(): Promise<boolean> {
  try {
    const output = execFileSync(resolveClaudeCliPath(), ['auth', 'status'], {
      encoding: 'utf-8',
      timeout: 10_000,
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    // The CLI returns JSON like: { "loggedIn": true, ... }
    try {
      const status = JSON.parse(output)
      if (status.loggedIn === true) return true
    } catch {
      // Not JSON — fall through to string matching
    }

    // Fallback: check for text indicators in non-JSON output
    const lower = output.toLowerCase()
    return (
      lower.includes('logged in') ||
      lower.includes('loggedin') ||
      lower.includes('"loggedin": true') ||
      lower.includes('"loggedin":true') ||
      lower.includes('authenticated') ||
      lower.includes('active')
    )
  } catch {
    // Command failed or timed out — treat as not authenticated
    return false
  }
}

/**
 * Open the Claude CLI OAuth login flow in the user's browser.
 * Spawns `claude auth login` as a detached process so it doesn't
 * block the main Electron process.
 */
export function openClaudeLogin(): void {
  try {
    const child = spawn(resolveClaudeCliPath(), ['auth', 'login'], {
      detached: true,
      stdio: 'ignore',
    })
    child.unref()
  } catch (error) {
    console.error('[auth-checker] Failed to open Claude login:', error)
  }
}
