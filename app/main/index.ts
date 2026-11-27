import { app, dialog, globalShortcut, ipcMain, Menu, nativeImage, powerSaveBlocker, shell } from 'electron'
import { menubar } from 'menubar'
import path from 'path'
import { Pipeline } from '../lib/pipeline'
import { getResourcePath } from '../lib/resource-paths'
import type { TranscriptChunk, PipelineStatus } from '../lib/pipeline'
import { checkClaudeAuth, openClaudeLogin } from '../lib/auth-checker'
import {
  checkScreenRecordingPermission,
  openScreenRecordingSettings,
} from '../lib/permission-checker'
import { SessionManager } from '../lib/session-manager'
import { LiveServer } from '../lib/live-server'
import fs from 'fs'

// Prevent GPU subprocess crashes — software rendering is fine for our SVG-based UI
app.disableHardwareAcceleration()

let mb: ReturnType<typeof menubar>
let pipeline: Pipeline
let liveServer: LiveServer
let liveViewerUrl: string | null = null
const sessionManager = new SessionManager()
let recordingStartTime: number | null = null
let accumulatedDuration = 0
let stopInProgress: Promise<void> | null = null

/** Accumulate active recording time before pausing */
function accumulateDuration(): void {
  if (recordingStartTime) {
    accumulatedDuration += Math.floor((Date.now() - recordingStartTime) / 1000)
    recordingStartTime = null
  }
}

function sendToRenderer(channel: string, ...args: unknown[]): void {
  try {
    if (mb?.window && !mb.window.isDestroyed() && mb.window.webContents && !mb.window.webContents.isDestroyed()) {
      mb.window.webContents.send(channel, ...args)
    }
  } catch (err) {
    // Silently ignore send failures (window may have been destroyed between checks)
  }
}

function createPipeline(): void {
  pipeline = new Pipeline()

  // Notify renderer when interactive HTML drill-down is ready
  sessionManager.onHtmlReady((htmlPath) => {
    sendToRenderer('html-ready', htmlPath)
  })

  pipeline.on('transcript-chunk', (chunk: TranscriptChunk) => {
    sendToRenderer('transcript-chunk', chunk)
    // Save to temp for crash recovery
    sessionManager.saveChunk(pipeline.chunks, pipeline.diagram)
  })

  pipeline.on('diagram-update', (mermaidCode: string) => {
    sendToRenderer('diagram-update', mermaidCode)
    sessionManager.saveChunk(pipeline.chunks, mermaidCode)
  })

  pipeline.on('status-change', (status: PipelineStatus) => {
    sendToRenderer('status-change', status)
  })

  pipeline.on('error', (error: Error) => {
    console.error('[pipeline error]', error.message)
    sendToRenderer('pipeline-error', error.message)
  })

  // Start the live phase viewer server
  liveServer = new LiveServer(pipeline)
  liveServer.start().then((url) => {
    console.log(`[live-server] Live viewer at ${url}`)
    liveViewerUrl = url
    sendToRenderer('live-viewer-url', url)
  }).catch((err) => {
    console.error('[live-server] Failed to start:', err)
  })
}

function createMenubar(): void {
  const iconPath = getResourcePath('tray-icon.png')

  // Create a fallback icon if the file doesn't exist
  let icon: Electron.NativeImage
  try {
    icon = nativeImage.createFromPath(iconPath)
    if (icon.isEmpty()) {
      icon = nativeImage.createEmpty()
    }
  } catch {
    icon = nativeImage.createEmpty()
  }

  mb = menubar({
    index: process.env.ELECTRON_RENDERER_URL
      || `file://${path.join(__dirname, '../renderer/index.html')}`,
    browserWindow: {
      width: 960,
      height: 640,
      // `menubar` defaults to `frame: false` (borderless popup), which is the
      // right look for a menu-bar-triggered app. We don't try to fight that
      // with `titleBarStyle: 'hiddenInset'` — those two options conflict on
      // macOS and the result is a frame-less window with no traffic lights
      // anyway, so we embrace the frameless look and rely on our custom
      // `.vg-chrome` toolbar (with `-webkit-app-region: drag`) to move the
      // window.
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false
      }
    },
    icon,
    preloadWindow: false,
    showDockIcon: false
  })

  mb.on('ready', () => {
    console.log('FlowScribe is ready')
    createPipeline()

    // In dev, auto-open DevTools once so we can inspect the renderer while
    // iterating on styles. Keep detached so the popup isn't covered by them.
    if (process.env.ELECTRON_RENDERER_URL) {
      mb.window?.webContents.openDevTools({ mode: 'detach' })
    }

    // Register global shortcut: Cmd+Shift+F to cycle recording state
    globalShortcut.register('CommandOrControl+Shift+F', async () => {
      try {
        if (pipeline.status === 'idle') {
          recordingStartTime = Date.now()
          accumulatedDuration = 0
          await sessionManager.startSession()
          await pipeline.start()
        } else if (pipeline.status === 'paused') {
          recordingStartTime = Date.now()
          await pipeline.start()
        } else if (pipeline.status === 'stopping') {
          // Already stopping, ignore shortcut
          return
        } else {
          // recording/transcribing/generating → pause
          accumulateDuration()
          await pipeline.pause()
        }
      } catch (error) {
        console.error('[shortcut] Cmd+Shift+F action failed:', error)
        sendToRenderer('pipeline-error', error instanceof Error ? error.message : String(error))
      }
    })

    // Right-click context menu on tray icon
    const contextMenu = Menu.buildFromTemplate([
      { label: 'About FlowScribe', click: () => showAboutDialog() },
      { type: 'separator' },
      { label: 'Quit FlowScribe', click: () => app.quit() },
    ])
    mb.tray.on('right-click', () => {
      mb.tray.popUpContextMenu(contextMenu)
    })

    // Clean stale temp WAV files on startup
    cleanupStaleTempFiles()
  })

  mb.on('after-create-window', () => {
    // Send the live viewer URL once the window is ready to receive IPC
    if (liveViewerUrl) {
      sendToRenderer('live-viewer-url', liveViewerUrl)
    }
  })
}

// --- Helpers ---

function showAboutDialog(): void {
  const version = app.getVersion()
  dialog.showMessageBox({
    type: 'info',
    title: 'About FlowScribe',
    message: 'FlowScribe',
    detail: `Version ${version}\n\nReal-time audio to Mermaid process diagrams.`,
    buttons: ['OK'],
    noLink: true,
  })
}

async function stopAndSave(): Promise<void> {
  if (stopInProgress) return stopInProgress

  stopInProgress = (async () => {
    try {
      await pipeline.stop()
      // Accumulate any remaining active time, then use total
      accumulateDuration()
      const duration = accumulatedDuration
      const sessionDir = await sessionManager.finalizeSession({
        date: new Date().toISOString(),
        duration,
        chunks: pipeline.chunks.length,
        model: 'claude-sonnet'
      })
      console.log(`[main] Session saved to ${sessionDir}`)
    } finally {
      stopInProgress = null
    }
  })()

  return stopInProgress
}

function cleanupStaleTempFiles(): void {
  const tmpDir = '/tmp/flowscribe'
  try {
    if (!fs.existsSync(tmpDir)) return
    const files = fs.readdirSync(tmpDir)
    for (const file of files) {
      if (file.endsWith('.wav')) {
        const filePath = path.join(tmpDir, file)
        const stat = fs.statSync(filePath)
        if (Date.now() - stat.mtimeMs > 3600000) {
          fs.unlinkSync(filePath)
        }
      }
    }
  } catch (err) {
    console.warn('[main] Temp cleanup failed:', err)
  }
}

// --- IPC handlers ---

ipcMain.handle('start-recording', async () => {
  try {
    // Only start a new session on fresh start, not when resuming from paused
    if (pipeline.status === 'idle') {
      recordingStartTime = Date.now()
      accumulatedDuration = 0
      await sessionManager.startSession()
    } else if (pipeline.status === 'paused') {
      // Resuming — restart the clock segment
      recordingStartTime = Date.now()
    }
    // pipeline.start() handles both fresh start (from idle) and resume (from paused)
    await pipeline.start()
  } catch (error) {
    console.error('[ipc] start-recording failed:', error)
    throw error
  }
})

ipcMain.handle('stop-recording', async () => {
  try {
    await stopAndSave()
  } catch (error) {
    console.error('[ipc] stop-recording failed:', error)
    throw error
  }
})

ipcMain.handle('pause-recording', async () => {
  try {
    accumulateDuration()
    await pipeline.pause()
  } catch (error) {
    console.error('[ipc] pause-recording failed:', error)
    throw error
  }
})

// Onboarding / prerequisite IPC handlers
ipcMain.handle('check-prerequisites', async () => {
  const audioHelperPath = getResourcePath('audio-helper')
  const [claudeAuth, screenRecording] = await Promise.all([
    checkClaudeAuth(),
    checkScreenRecordingPermission(audioHelperPath),
  ])
  return { claudeAuth, screenRecording }
})

ipcMain.handle('open-claude-login', async () => {
  openClaudeLogin()
})

ipcMain.handle('open-screen-recording-settings', async () => {
  openScreenRecordingSettings()
})

ipcMain.handle('open-html-report', async (_event, htmlPath: string) => {
  shell.openPath(htmlPath)
})

ipcMain.handle('open-live-viewer', async (_event, url: string) => {
  shell.openExternal(url)
})

app.whenReady().then(async () => {
  // Prevent macOS App Nap from suspending us
  powerSaveBlocker.start('prevent-app-suspension')

  // Attempt to recover any orphaned session data from a previous crash
  const recovered = await sessionManager.recoverSession()
  if (recovered) {
    console.log(
      `[session] Recovered orphaned session: ${recovered.chunks.length} chunks`
    )
  }

  createMenubar()
})

app.on('window-all-closed', () => {
  // Keep running in menu bar on macOS
})

// Handle child process (GPU/renderer) crashes without dying
app.on('child-process-gone', (_event, details) => {
  console.warn(`[main] Child process gone: ${details.type} (reason: ${details.reason})`)
  // Don't quit — the menubar app should keep running
})

// Graceful shutdown: stop recording and save session before quitting
app.on('before-quit', async (event) => {
  if (liveServer) {
    liveServer.stop().catch(() => {})
  }
  if (pipeline && pipeline.status !== 'idle') {
    event.preventDefault()
    await stopAndSave()
    app.quit()
  }
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})
