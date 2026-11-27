import { useState, useEffect, useCallback, useRef } from 'react'
import TopBar from './components/TopBar'
import TranscriptPanel from './components/TranscriptPanel'
import DiagramPanel from './components/DiagramPanel'
import OnboardingScreen from './components/OnboardingScreen'

type AppScreen = 'loading' | 'onboarding' | 'main'

function App() {
  const [screen, setScreen] = useState<AppScreen>('loading')
  const [prereqs, setPrereqs] = useState({ claudeAuth: false, screenRecording: false })
  const [status, setStatus] = useState<AppStatus>('idle')
  const statusRef = useRef<AppStatus>(status)
  statusRef.current = status
  const [chunks, setChunks] = useState<TranscriptChunk[]>([])
  const [diagramCode, setDiagramCode] = useState<string>('')
  const [htmlReportPath, setHtmlReportPath] = useState<string | null>(null)
  const [liveViewerUrl, setLiveViewerUrl] = useState<string | null>(null)

  // Check prerequisites on startup
  useEffect(() => {
    if (!window.flowscribe) {
      // No preload bridge (e.g. running in plain browser for dev) — skip onboarding
      setScreen('main')
      return
    }

    window.flowscribe
      .checkPrerequisites()
      .then((result) => {
        setPrereqs(result)
        if (result.claudeAuth && result.screenRecording) {
          setScreen('main')
        } else {
          setScreen('onboarding')
        }
      })
      .catch(() => {
        // If prerequisites check itself fails, show the main UI anyway
        setScreen('main')
      })
  }, [])

  // Wire up IPC events from the preload bridge
  useEffect(() => {
    if (!window.flowscribe) return

    const unsubChunk = window.flowscribe.onTranscriptChunk((chunk) => {
      setChunks((prev) => [...prev, chunk])
    })

    const unsubDiagram = window.flowscribe.onDiagramUpdate((mermaidCode) => {
      setDiagramCode(mermaidCode)
    })

    const unsubStatus = window.flowscribe.onStatusChange((newStatus) => {
      setStatus(newStatus)
    })

    const unsubHtml = window.flowscribe.onHtmlReady((path) => {
      setHtmlReportPath(path)
    })

    const unsubLiveViewer = window.flowscribe.onLiveViewerUrl((url) => {
      setLiveViewerUrl(url)
    })

    return () => {
      unsubChunk()
      unsubDiagram()
      unsubStatus()
      unsubHtml()
      unsubLiveViewer()
    }
  }, [])

  const handleStartRecording = useCallback(async () => {
    if (window.flowscribe) {
      // Clear UI state only on fresh start, not when resuming from paused
      if (statusRef.current === 'idle') {
        setChunks([])
        setDiagramCode('')
        setHtmlReportPath(null)
      }
      await window.flowscribe.startRecording()
    }
  }, [])

  const handlePauseRecording = useCallback(async () => {
    if (window.flowscribe) {
      await window.flowscribe.pauseRecording()
    }
  }, [])

  const handleStopRecording = useCallback(async () => {
    if (window.flowscribe) {
      await window.flowscribe.stopRecording()
    }
  }, [])

  if (screen === 'loading') {
    return (
      <div className="vg-stage h-screen w-screen flex items-center justify-center">
        <p
          className="vg-title"
          style={{ fontSize: 15, color: 'var(--vg-text-muted)', letterSpacing: '0.02em' }}
        >
          Loading…
        </p>
      </div>
    )
  }

  if (screen === 'onboarding') {
    return (
      <OnboardingScreen
        initial={prereqs}
        onAllReady={() => setScreen('main')}
      />
    )
  }

  return (
    <div
      className="vg-stage flex flex-col"
      style={{ height: '100vh', width: '100vw' }}
    >
      {/* TopBar spans full width, floats above the stage */}
      <TopBar
        status={status}
        onStartRecording={handleStartRecording}
        onPauseRecording={handlePauseRecording}
        onStopRecording={handleStopRecording}
        liveViewerUrl={liveViewerUrl}
      />

      {/* Content row: floating transcript panel + floating diagram canvas */}
      <div
        className="flex flex-row min-h-0 relative"
        style={{
          flex: '1 1 0',
          padding: 14,
          gap: 14,
          zIndex: 1,
          minHeight: 0,
        }}
      >
        <div
          className="min-w-[220px] h-full"
          style={{ width: '22%' }}
        >
          <TranscriptPanel chunks={chunks} />
        </div>
        <div className="flex-1 min-w-0 h-full">
          <DiagramPanel code={diagramCode} htmlReportPath={htmlReportPath} />
        </div>
      </div>
    </div>
  )
}

export default App
