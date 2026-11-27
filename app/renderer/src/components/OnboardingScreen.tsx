import { useState, useCallback } from 'react'

interface PrerequisiteStatus {
  claudeAuth: boolean
  screenRecording: boolean
}

interface OnboardingScreenProps {
  initial: PrerequisiteStatus
  onAllReady: () => void
}

export default function OnboardingScreen({
  initial,
  onAllReady,
}: OnboardingScreenProps) {
  const [status, setStatus] = useState<PrerequisiteStatus>(initial)
  const [checking, setChecking] = useState(false)

  const refresh = useCallback(async () => {
    if (!window.flowscribe) return
    setChecking(true)
    try {
      const result = await window.flowscribe.checkPrerequisites()
      setStatus(result)
      if (result.claudeAuth && result.screenRecording) {
        onAllReady()
      }
    } catch (error) {
      console.error('Failed to check prerequisites:', error)
    } finally {
      setChecking(false)
    }
  }, [onAllReady])

  const handleLogin = useCallback(async () => {
    if (!window.flowscribe) return
    await window.flowscribe.openClaudeLogin()
  }, [])

  const handleOpenSettings = useCallback(async () => {
    if (!window.flowscribe) return
    await window.flowscribe.openScreenRecordingSettings()
  }, [])

  return (
    <div className="h-screen w-screen bg-gray-900 flex items-center justify-center">
      <div className="w-full max-w-md px-6">
        {/* App title */}
        <div className="text-center mb-10">
          <h1 className="text-3xl font-bold text-white tracking-tight">
            FlowScribe
          </h1>
          <p className="text-sm text-gray-400 mt-2">
            Before you begin, a couple of things need to be set up.
          </p>
        </div>

        {/* Checklist */}
        <div className="space-y-4">
          {/* Claude CLI auth */}
          <div className="flex items-center justify-between bg-gray-800 rounded-lg px-4 py-3 border border-gray-700">
            <div className="flex items-center gap-3">
              <StatusIcon ok={status.claudeAuth} />
              <span className="text-sm text-gray-200">
                Claude CLI authenticated
              </span>
            </div>
            {!status.claudeAuth && (
              <button
                onClick={handleLogin}
                className="px-3 py-1 text-xs font-medium rounded bg-blue-600 hover:bg-blue-700 text-white transition-colors"
              >
                Login
              </button>
            )}
          </div>

          {/* Screen Recording permission */}
          <div className="flex items-center justify-between bg-gray-800 rounded-lg px-4 py-3 border border-gray-700">
            <div className="flex items-center gap-3">
              <StatusIcon ok={status.screenRecording} />
              <span className="text-sm text-gray-200">
                Screen Recording permission
              </span>
            </div>
            {!status.screenRecording && (
              <button
                onClick={handleOpenSettings}
                className="px-3 py-1 text-xs font-medium rounded bg-blue-600 hover:bg-blue-700 text-white transition-colors"
              >
                Open Settings
              </button>
            )}
          </div>
        </div>

        {/* Refresh button */}
        <div className="mt-8 text-center">
          <button
            onClick={refresh}
            disabled={checking}
            className={`px-5 py-2 text-sm font-medium rounded-lg transition-colors ${
              checking
                ? 'bg-gray-700 text-gray-400 cursor-not-allowed'
                : 'bg-gray-700 hover:bg-gray-600 text-white'
            }`}
          >
            {checking ? 'Checking...' : 'Refresh'}
          </button>
        </div>
      </div>
    </div>
  )
}

function StatusIcon({ ok }: { ok: boolean }) {
  if (ok) {
    return (
      <svg
        className="w-5 h-5 text-green-400 flex-shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2.5}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M5 13l4 4L19 7"
        />
      </svg>
    )
  }

  return (
    <svg
      className="w-5 h-5 text-red-400 flex-shrink-0"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2.5}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M6 18L18 6M6 6l12 12"
      />
    </svg>
  )
}
