import { useState, useEffect, useRef } from 'react'

interface TopBarProps {
  status: AppStatus
  onStartRecording: () => void
  onPauseRecording: () => void
  onStopRecording: () => void
  liveViewerUrl: string | null
}

const STATUS_LABEL: Record<AppStatus, string> = {
  idle: 'Idle',
  recording: 'Recording',
  transcribing: 'Transcribing',
  generating: 'Generating',
  stopping: 'Saving',
  paused: 'Paused',
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0')
  const s = (seconds % 60).toString().padStart(2, '0')
  return `${m}:${s}`
}

export default function TopBar({
  status,
  onStartRecording,
  onPauseRecording,
  onStopRecording,
  liveViewerUrl,
}: TopBarProps) {
  const [elapsed, setElapsed] = useState(0)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const isActivelyRecording =
    status === 'recording' || status === 'transcribing' || status === 'generating'
  const isInSession = status !== 'idle' && status !== 'stopping'

  useEffect(() => {
    if (isActivelyRecording) {
      intervalRef.current = setInterval(() => {
        setElapsed((prev) => prev + 1)
      }, 1000)
    } else {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
      if (status === 'idle') setElapsed(0)
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
  }, [isActivelyRecording, status])

  return (
    <header
      className="vg-chrome"
      style={{
        display: 'flex',
        alignItems: 'center',
        height: 56,
        minHeight: 56,
        flex: '0 0 56px',
        padding: '0 18px',
        gap: 14,
        // Make the toolbar a drag region so users can move the window
        // by grabbing empty areas of it. Buttons inside opt out via
        // no-drag in the CSS of `.vg-pill` / `.vg-btn`.
        WebkitAppRegion: 'drag',
      } as React.CSSProperties}
    >
      {/* Left cluster: app identity + primary action */}
      <div
        className="flex items-center"
        style={{ gap: 14, WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        <span
          className="vg-title"
          style={{ fontSize: 14, fontWeight: 600, letterSpacing: '-0.012em' }}
        >
          FlowScribe
        </span>
        <span
          aria-hidden
          style={{
            width: 1,
            height: 18,
            background: 'var(--vg-glass-stroke)',
          }}
        />

        {/* IDLE — Start Recording (glowing red pill) */}
        {status === 'idle' && (
          <button className="vg-pill vg-pill--red" onClick={onStartRecording}>
            Start Recording
          </button>
        )}

        {/* ACTIVELY RECORDING — Pause (amber) + End Session (glass) */}
        {isActivelyRecording && (
          <>
            <button
              className="vg-pill vg-pill--red vg-pill--pulsing"
              onClick={onPauseRecording}
              title="Pause recording"
            >
              Pause
            </button>
            <button className="vg-btn" onClick={onStopRecording}>
              End Session
            </button>
          </>
        )}

        {/* PAUSED — Resume (green) + End Session (glass) */}
        {status === 'paused' && (
          <>
            <button className="vg-pill vg-pill--green" onClick={onStartRecording}>
              Resume
            </button>
            <button className="vg-btn" onClick={onStopRecording}>
              End Session
            </button>
          </>
        )}

        {/* STOPPING — disabled saving indicator */}
        {status === 'stopping' && (
          <button className="vg-btn" disabled>
            <span
              className="vg-status-dot vg-status-dot--stopping"
              style={{ width: 7, height: 7 }}
            />
            Saving…
          </button>
        )}

        {isInSession && (
          <span
            className="vg-mono"
            style={{
              fontSize: 13,
              color: 'var(--vg-text-muted)',
              letterSpacing: '0.02em',
            }}
          >
            {formatTime(elapsed)}
          </span>
        )}
      </div>

      <div className="flex-1" />

      {/* Right cluster: live viewer + status */}
      <div
        className="flex items-center"
        style={{ gap: 14, WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        {liveViewerUrl && (
          <button
            className="vg-btn"
            onClick={() => window.flowscribe.openLiveViewer(liveViewerUrl)}
          >
            Live Viewer
          </button>
        )}
        <div className="vg-status">
          <span className={`vg-status-dot vg-status-dot--${status}`} />
          <span>{STATUS_LABEL[status]}</span>
        </div>
      </div>
    </header>
  )
}
