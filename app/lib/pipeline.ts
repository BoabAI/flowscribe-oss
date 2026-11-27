import { ChildProcess, spawn } from 'child_process'
import { createInterface } from 'readline'
import fs from 'fs'
import { EventEmitter } from 'events'
import { Transcriber } from './transcriber'
import { ClaudeClient } from './claude-client'
import { getResourcePath } from './resource-paths'

export interface TranscriptChunk {
  timestamp: string
  text: string
}

export type PipelineStatus = 'idle' | 'recording' | 'transcribing' | 'generating' | 'stopping' | 'paused'

export interface PipelineEvents {
  'transcript-chunk': (chunk: TranscriptChunk) => void
  'diagram-update': (mermaidCode: string) => void
  'status-change': (status: PipelineStatus) => void
  'error': (error: Error) => void
}

/**
 * Format a chunk index into a MM:SS timestamp string.
 * Each chunk represents 30 seconds of audio.
 */
function formatTimestamp(chunkIndex: number): string {
  const totalSeconds = chunkIndex * 30
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export class Pipeline extends EventEmitter {
  private audioProcess: ChildProcess | null = null
  private transcriber: Transcriber
  private claude: ClaudeClient
  private chunkQueue: string[] = []
  private isProcessing = false
  private currentDiagram = ''
  private transcriptChunks: TranscriptChunk[] = []
  private chunkIndex = 0
  private audioHelperPath: string
  private _status: PipelineStatus = 'idle'
  private _stopPromise: Promise<void> | null = null
  private _pausePromise: Promise<void> | null = null

  constructor(options?: { audioHelperPath?: string; modelPath?: string }) {
    super()
    this.audioHelperPath =
      options?.audioHelperPath || getResourcePath('audio-helper')
    this.transcriber = new Transcriber(options?.modelPath)
    this.claude = new ClaudeClient()
  }

  get status(): PipelineStatus {
    return this._status
  }

  /**
   * Read the current status without flow-narrowing.
   *
   * TypeScript narrows `this._status` through control-flow (`if (this._status
   * === 'idle') return`) and does not re-widen it across `await` points, even
   * though concurrent callers (`stop()`, `pause()`) can mutate it while we're
   * awaiting. Reading through this method hides the narrow from the checker
   * so defensive re-checks after awaits typecheck correctly.
   */
  private currentStatus(): PipelineStatus {
    return this._status
  }

  get diagram(): string {
    return this.currentDiagram
  }

  get chunks(): TranscriptChunk[] {
    return [...this.transcriptChunks]
  }

  /**
   * Start the recording pipeline.
   * Spawns the audio-helper process and begins listening for chunks.
   */
  async start(): Promise<void> {
    if (this._status !== 'idle' && this._status !== 'paused') {
      throw new Error('Pipeline can only start from idle or paused state')
    }

    // Ensure temp directory exists
    const tmpDir = '/tmp/flowscribe'
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true })
    }

    // Reset state only on fresh start, not when resuming from paused
    if (this._status === 'idle') {
      this.chunkQueue = []
      this.isProcessing = false
      this.currentDiagram = ''
      this.transcriptChunks = []
      this.chunkIndex = 0
      this._stopPromise = null
      this._pausePromise = null
    }

    this.setStatus('recording')

    // Spawn the audio helper
    this.audioProcess = spawn(this.audioHelperPath, [], {
      stdio: ['pipe', 'pipe', 'pipe']
    })

    // Listen for chunk file paths on stdout (one per line)
    if (this.audioProcess.stdout) {
      const rl = createInterface({ input: this.audioProcess.stdout })
      rl.on('line', (line: string) => {
        const trimmed = line.trim()
        if (trimmed && trimmed.endsWith('.wav')) {
          this.enqueueChunk(trimmed)
        }
      })
    }

    // Log stderr
    if (this.audioProcess.stderr) {
      this.audioProcess.stderr.on('data', (data: Buffer) => {
        console.error(`[audio-helper] ${data.toString().trim()}`)
      })
    }

    // Handle process exit
    this.audioProcess.on('exit', (code, signal) => {
      if (this._status !== 'idle' && this._status !== 'paused') {
        if (code !== 0 && signal !== 'SIGTERM') {
          this.emit('error', new Error(`Audio helper exited with code ${code}`))
        }
      }
    })

    this.audioProcess.on('error', (err) => {
      this.emit('error', new Error(`Failed to start audio helper: ${err.message}`))
      this.setStatus('idle')
    })
  }

  /**
   * Stop the recording pipeline.
   * Kills the audio helper, waits for any in-flight chunk to finish, then
   * discards remaining queued chunks. Concurrent calls are deduplicated.
   */
  async stop(): Promise<void> {
    if (this._status === 'idle') return
    // If a pause is in-flight, wait for it to finish first
    if (this._pausePromise) await this._pausePromise
    if (this.currentStatus() === 'idle') return
    if (this._stopPromise) return this._stopPromise

    this._stopPromise = this._doStop()
    try {
      await this._stopPromise
    } finally {
      this._stopPromise = null
    }
  }

  /**
   * Pause the recording pipeline.
   * Kills the audio helper and waits for any in-flight chunk to finish,
   * but preserves transcript, diagram, and chunk index state so recording
   * can be resumed via start(). Concurrent calls are deduplicated.
   */
  async pause(): Promise<void> {
    if (this._status !== 'recording' && this._status !== 'transcribing' && this._status !== 'generating') {
      return
    }
    if (this._pausePromise) return this._pausePromise

    this._pausePromise = this._doPause()
    try {
      await this._pausePromise
    } finally {
      this._pausePromise = null
    }
  }

  private async _doPause(): Promise<void> {
    // Set paused immediately to prevent processNextChunk from starting new work
    // and to guard against concurrent stop() calls
    this.setStatus('paused')

    if (this.audioProcess) {
      this.audioProcess.kill('SIGTERM')
      this.audioProcess = null
    }

    await new Promise((resolve) => setTimeout(resolve, 2000))

    if (this.isProcessing) {
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          console.warn('[pipeline] Timed out waiting for in-flight chunk to finish during pause')
          resolve()
        }, 30_000)

        this.once('_chunk-done', () => {
          clearTimeout(timeout)
          resolve()
        })
      })
    }

    this.chunkQueue = []
    this.setStatus('paused')
  }

  private async _doStop(): Promise<void> {
    this.setStatus('stopping')

    // Kill the audio helper (sends SIGTERM which triggers flush)
    if (this.audioProcess) {
      this.audioProcess.kill('SIGTERM')
      this.audioProcess = null
    }

    // Wait a moment for the final flush chunk to arrive via stdout
    await new Promise((resolve) => setTimeout(resolve, 2000))

    // If a chunk is currently being processed, wait for it to finish (with timeout)
    if (this.isProcessing) {
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          console.warn('[pipeline] Timed out waiting for in-flight chunk to finish')
          resolve()
        }, 30_000)

        this.once('_chunk-done', () => {
          clearTimeout(timeout)
          resolve()
        })
      })
    }

    // Discard any remaining queued chunks — the user asked to stop
    this.chunkQueue = []

    this.setStatus('idle')
  }

  /**
   * Add a WAV chunk path to the processing queue.
   */
  private enqueueChunk(wavPath: string): void {
    this.chunkQueue.push(wavPath)
    this.processNextChunk()
  }

  /**
   * Process the next chunk in the queue.
   * Implements the concurrency guard — only one chunk processed at a time.
   */
  private async processNextChunk(): Promise<void> {
    if (this._status === 'stopping' || this._status === 'paused') return
    if (this.isProcessing || this.chunkQueue.length === 0) return

    this.isProcessing = true
    const wavPath = this.chunkQueue.shift()!

    try {
      // Step 1: Transcribe
      this.setStatus('transcribing')
      const text = await this.transcriber.transcribe(wavPath)

      if (!text || text.trim().length === 0) {
        console.log(`[pipeline] Empty transcription for chunk ${this.chunkIndex}, skipping`)
        this.isProcessing = false
        this.emit('_chunk-done')
        if (this.currentStatus() !== 'stopping' && this.currentStatus() !== 'paused') {
          this.setStatus('recording')
          this.processNextChunk()
        }
        return
      }

      // Step 2: Emit transcript chunk
      const timestamp = formatTimestamp(this.chunkIndex)
      const chunk: TranscriptChunk = { timestamp, text: text.trim() }
      this.transcriptChunks.push(chunk)
      this.chunkIndex++
      this.emit('transcript-chunk', chunk)

      // Step 3: Generate/update diagram
      this.setStatus('generating')
      const { diagram } = await this.claude.generateDiagram(text, this.currentDiagram)
      this.currentDiagram = diagram
      this.emit('diagram-update', diagram)

      // Step 4: Clean up WAV file
      try {
        if (fs.existsSync(wavPath)) {
          fs.unlinkSync(wavPath)
        }
      } catch (err) {
        console.warn(`[pipeline] Failed to clean up WAV: ${wavPath}`, err)
      }
    } catch (error) {
      console.error(`[pipeline] Error processing chunk:`, error)
      this.emit('error', error instanceof Error ? error : new Error(String(error)))
    } finally {
      this.isProcessing = false
      this.emit('_chunk-done')

      if (this.currentStatus() !== 'stopping' && this.currentStatus() !== 'paused') {
        this.setStatus(this.audioProcess ? 'recording' : 'idle')
        // Process next chunk in queue if any
        this.processNextChunk()
      }
    }
  }

  private setStatus(status: PipelineStatus): void {
    if (this._status !== status) {
      this._status = status
      this.emit('status-change', status)
    }
  }
}
