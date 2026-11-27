import { contextBridge, ipcRenderer } from 'electron'

export interface TranscriptChunk {
  timestamp: string
  text: string
}

export type AppStatus = 'idle' | 'recording' | 'transcribing' | 'generating' | 'stopping' | 'paused'

export interface FlowScribeAPI {
  // Main -> Renderer (events)
  onTranscriptChunk: (callback: (chunk: TranscriptChunk) => void) => () => void
  onDiagramUpdate: (callback: (mermaid: string) => void) => () => void
  onStatusChange: (callback: (status: AppStatus) => void) => () => void
  onHtmlReady: (callback: (htmlPath: string) => void) => () => void
  onLiveViewerUrl: (callback: (url: string) => void) => () => void
  // Renderer -> Main (commands)
  startRecording: () => Promise<void>
  stopRecording: () => Promise<void>
  pauseRecording: () => Promise<void>
  openHtmlReport: (htmlPath: string) => Promise<void>
  openLiveViewer: (url: string) => Promise<void>
  // Onboarding / prerequisites
  checkPrerequisites: () => Promise<{ claudeAuth: boolean; screenRecording: boolean }>
  openClaudeLogin: () => Promise<void>
  openScreenRecordingSettings: () => Promise<void>
}

const api: FlowScribeAPI = {
  onTranscriptChunk: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, chunk: TranscriptChunk) => callback(chunk)
    ipcRenderer.on('transcript-chunk', handler)
    return () => ipcRenderer.removeListener('transcript-chunk', handler)
  },
  onDiagramUpdate: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, mermaid: string) => callback(mermaid)
    ipcRenderer.on('diagram-update', handler)
    return () => ipcRenderer.removeListener('diagram-update', handler)
  },
  onStatusChange: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, status: AppStatus) => callback(status)
    ipcRenderer.on('status-change', handler)
    return () => ipcRenderer.removeListener('status-change', handler)
  },
  onHtmlReady: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, htmlPath: string) => callback(htmlPath)
    ipcRenderer.on('html-ready', handler)
    return () => ipcRenderer.removeListener('html-ready', handler)
  },
  onLiveViewerUrl: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, url: string) => callback(url)
    ipcRenderer.on('live-viewer-url', handler)
    return () => ipcRenderer.removeListener('live-viewer-url', handler)
  },
  startRecording: () => ipcRenderer.invoke('start-recording'),
  stopRecording: () => ipcRenderer.invoke('stop-recording'),
  pauseRecording: () => ipcRenderer.invoke('pause-recording'),
  openHtmlReport: (htmlPath: string) => ipcRenderer.invoke('open-html-report', htmlPath),
  openLiveViewer: (url: string) => ipcRenderer.invoke('open-live-viewer', url),
  checkPrerequisites: () => ipcRenderer.invoke('check-prerequisites'),
  openClaudeLogin: () => ipcRenderer.invoke('open-claude-login'),
  openScreenRecordingSettings: () => ipcRenderer.invoke('open-screen-recording-settings'),
}

contextBridge.exposeInMainWorld('flowscribe', api)
