import { execFileSync } from 'child_process'
import { shell } from 'electron'

/**
 * Check whether macOS Screen Recording permission has been granted.
 * Spawns the audio-helper binary with --check-permission and checks
 * the exit code (0 = granted, non-zero = denied).
 */
export async function checkScreenRecordingPermission(
  audioHelperPath: string
): Promise<boolean> {
  try {
    execFileSync(audioHelperPath, ['--check-permission'], {
      timeout: 5_000,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    // Exit code 0 means permission is granted
    return true
  } catch {
    // Non-zero exit or missing binary — permission not granted
    return false
  }
}

/**
 * Open macOS System Settings to the Screen Recording privacy pane
 * so the user can grant the required permission.
 */
export function openScreenRecordingSettings(): void {
  shell.openExternal(
    'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
  )
}
