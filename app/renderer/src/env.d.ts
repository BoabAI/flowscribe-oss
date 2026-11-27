/// <reference types="vite/client" />

interface TranscriptChunk {
  timestamp: string
  text: string
}

type AppStatus = 'idle' | 'recording' | 'transcribing' | 'generating' | 'stopping' | 'paused'

interface FlowScribeAPI {
  onTranscriptChunk: (callback: (chunk: TranscriptChunk) => void) => () => void
  onDiagramUpdate: (callback: (mermaid: string) => void) => () => void
  onStatusChange: (callback: (status: AppStatus) => void) => () => void
  onHtmlReady: (callback: (htmlPath: string) => void) => () => void
  onLiveViewerUrl: (callback: (url: string) => void) => () => void
  startRecording: () => Promise<void>
  stopRecording: () => Promise<void>
  pauseRecording: () => Promise<void>
  openHtmlReport: (htmlPath: string) => Promise<void>
  openLiveViewer: (url: string) => Promise<void>
  checkPrerequisites: () => Promise<{ claudeAuth: boolean; screenRecording: boolean }>
  openClaudeLogin: () => Promise<void>
  openScreenRecordingSettings: () => Promise<void>
}

interface Window {
  flowscribe: FlowScribeAPI
}
