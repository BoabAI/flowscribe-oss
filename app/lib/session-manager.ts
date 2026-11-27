import fs from 'fs'
import path from 'path'
import os from 'os'
import { generateInteractiveHtml } from './html-generator'
import type { WorkflowQuestion } from './html-generator'

export interface TranscriptChunk {
  timestamp: string
  text: string
}

export interface SessionMetadata {
  date: string
  duration: number
  chunks: number
  model: string
}

export class SessionManager {
  private tempDir = '/tmp/flowscribe/session'
  private sessionsDir: string
  private _onHtmlReady: ((htmlPath: string) => void) | null = null

  constructor() {
    this.sessionsDir = path.join(
      os.homedir(),
      'Documents',
      'FlowScribe',
      'sessions'
    )
  }

  /**
   * Register a callback to be notified when the interactive HTML is ready.
   * The callback receives the full path to the generated HTML file.
   */
  onHtmlReady(callback: (htmlPath: string) => void): void {
    this._onHtmlReady = callback
  }

  /**
   * Prepare the temp directory for a new recording session.
   * Creates the directory and writes empty initial files.
   */
  async startSession(): Promise<void> {
    try {
      fs.mkdirSync(this.tempDir, { recursive: true })
      fs.writeFileSync(
        path.join(this.tempDir, 'transcript_chunks.json'),
        '[]',
        'utf-8'
      )
      fs.writeFileSync(
        path.join(this.tempDir, 'current_diagram.mmd'),
        '',
        'utf-8'
      )
    } catch (error) {
      console.error('[SessionManager] Failed to start session:', error)
      throw error
    }
  }

  /**
   * Persist the current transcript chunks and diagram to temp storage.
   * Called periodically during a recording session so data survives a crash.
   */
  async saveChunk(chunks: TranscriptChunk[], diagram: string): Promise<void> {
    try {
      fs.mkdirSync(this.tempDir, { recursive: true })
      fs.writeFileSync(
        path.join(this.tempDir, 'transcript_chunks.json'),
        JSON.stringify(chunks, null, 2),
        'utf-8'
      )
      fs.writeFileSync(
        path.join(this.tempDir, 'current_diagram.mmd'),
        diagram,
        'utf-8'
      )
    } catch (error) {
      console.error('[SessionManager] Failed to save chunk:', error)
    }
  }

  /**
   * Finalize a completed session by writing all artifacts to the
   * permanent sessions directory and cleaning up temp files.
   * Returns the path to the saved session directory.
   */
  async finalizeSession(metadata: SessionMetadata): Promise<string> {
    const dateObj = new Date(metadata.date)
    const dirName = this.formatSessionDirName(dateObj)
    const sessionDir = path.join(this.sessionsDir, dirName)

    fs.mkdirSync(sessionDir, { recursive: true })

    // Read chunks from temp storage
    const chunks = this.readTempChunks()

    // Generate and write transcript.md
    const transcriptMd = this.formatTranscriptMarkdown(dateObj, chunks)
    fs.writeFileSync(
      path.join(sessionDir, 'transcript.md'),
      transcriptMd,
      'utf-8'
    )

    // Copy diagram
    const diagramPath = path.join(this.tempDir, 'current_diagram.mmd')
    const diagram = this.readFileOrDefault(diagramPath, '')
    fs.writeFileSync(
      path.join(sessionDir, 'diagram.mmd'),
      diagram,
      'utf-8'
    )

    // Write metadata
    fs.writeFileSync(
      path.join(sessionDir, 'metadata.json'),
      JSON.stringify(metadata, null, 2),
      'utf-8'
    )

    // Generate interactive HTML drill-down (non-blocking — don't hold up session save)
    if (diagram && diagram.trim().length > 0) {
      this.generateHtmlAsync(sessionDir, diagram, metadata)
    }

    // Clean up temp files
    this.cleanupTemp()

    return sessionDir
  }

  /**
   * Check for orphaned session data from a previous crash.
   * If found, finalize it as a recovered session and return the data.
   * Returns null if no recovery is needed.
   */
  async recoverSession(): Promise<{
    chunks: TranscriptChunk[]
    diagram: string
  } | null> {
    try {
      const chunksPath = path.join(this.tempDir, 'transcript_chunks.json')
      const diagramPath = path.join(this.tempDir, 'current_diagram.mmd')

      if (!fs.existsSync(chunksPath) && !fs.existsSync(diagramPath)) {
        return null
      }

      const chunks = this.readTempChunks()
      const diagram = this.readFileOrDefault(diagramPath, '')

      // Nothing meaningful to recover
      if (chunks.length === 0 && diagram.length === 0) {
        this.cleanupTemp()
        return null
      }

      // Finalize the orphaned data as a recovered session
      const recoveredMetadata: SessionMetadata = {
        date: new Date().toISOString(),
        duration: 0,
        chunks: chunks.length,
        model: 'unknown (recovered)',
      }

      const dirName =
        this.formatSessionDirName(new Date()) + '-recovered'
      const sessionDir = path.join(this.sessionsDir, dirName)

      fs.mkdirSync(sessionDir, { recursive: true })

      const transcriptMd = this.formatTranscriptMarkdown(new Date(), chunks)
      fs.writeFileSync(
        path.join(sessionDir, 'transcript.md'),
        transcriptMd,
        'utf-8'
      )
      fs.writeFileSync(
        path.join(sessionDir, 'diagram.mmd'),
        diagram,
        'utf-8'
      )
      fs.writeFileSync(
        path.join(sessionDir, 'metadata.json'),
        JSON.stringify(recoveredMetadata, null, 2),
        'utf-8'
      )

      // Clean up temp files now that recovery is complete
      this.cleanupTemp()

      return { chunks, diagram }
    } catch (error) {
      console.error('[SessionManager] Recovery failed:', error)
      // Don't leave behind corrupt temp files
      this.cleanupTemp()
      return null
    }
  }

  /**
   * Generate the interactive HTML page asynchronously.
   * Runs in the background so it doesn't block session finalization.
   * Notifies via the onHtmlReady callback when complete.
   */
  private async generateHtmlAsync(
    sessionDir: string,
    diagram: string,
    metadata: SessionMetadata
  ): Promise<void> {
    try {
      console.log('[SessionManager] Generating interactive HTML...')
      const { html, questions } = await generateInteractiveHtml(diagram, {
        date: metadata.date,
        chunkCount: metadata.chunks,
        duration: metadata.duration,
      })

      const htmlPath = path.join(sessionDir, 'diagram.html')
      fs.writeFileSync(htmlPath, html, 'utf-8')
      console.log(`[SessionManager] Interactive HTML saved to ${htmlPath}`)

      // Append questions to metadata.json
      if (questions.length > 0) {
        this.appendQuestionsToMetadata(sessionDir, questions)
      }

      if (this._onHtmlReady) {
        this._onHtmlReady(htmlPath)
      }
    } catch (error) {
      console.error('[SessionManager] Failed to generate interactive HTML:', error)
      // Non-fatal — the session is already saved with .mmd and .md files
    }
  }

  /**
   * Update the existing metadata.json with the generated workflow questions.
   * Called after HTML generation completes (which runs async after initial save).
   */
  private appendQuestionsToMetadata(
    sessionDir: string,
    questions: WorkflowQuestion[]
  ): void {
    const metadataPath = path.join(sessionDir, 'metadata.json')
    try {
      const existing = JSON.parse(fs.readFileSync(metadataPath, 'utf-8'))
      existing.questions = questions
      fs.writeFileSync(metadataPath, JSON.stringify(existing, null, 2), 'utf-8')
      console.log(
        `[SessionManager] Saved ${questions.length} questions to metadata.json`
      )
    } catch (error) {
      console.error('[SessionManager] Failed to update metadata with questions:', error)
    }
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private readTempChunks(): TranscriptChunk[] {
    const chunksPath = path.join(this.tempDir, 'transcript_chunks.json')
    try {
      const raw = fs.readFileSync(chunksPath, 'utf-8')
      const parsed: unknown = JSON.parse(raw)
      if (!Array.isArray(parsed)) return []
      // Validate each element has the expected shape
      return parsed.filter(
        (item): item is TranscriptChunk =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as TranscriptChunk).timestamp === 'string' &&
          typeof (item as TranscriptChunk).text === 'string'
      )
    } catch {
      return []
    }
  }

  private readFileOrDefault(filePath: string, defaultValue: string): string {
    try {
      return fs.readFileSync(filePath, 'utf-8')
    } catch {
      return defaultValue
    }
  }

  private formatSessionDirName(date: Date): string {
    const yyyy = date.getFullYear()
    const mm = String(date.getMonth() + 1).padStart(2, '0')
    const dd = String(date.getDate()).padStart(2, '0')
    const hh = String(date.getHours()).padStart(2, '0')
    const min = String(date.getMinutes()).padStart(2, '0')
    return `${yyyy}-${mm}-${dd}-${hh}${min}`
  }

  private formatTranscriptMarkdown(
    date: Date,
    chunks: TranscriptChunk[]
  ): string {
    const dateStr = date.toLocaleString('en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })

    let md = `# Call Transcript — ${dateStr}\n\n`

    for (const chunk of chunks) {
      md += `**[${chunk.timestamp}]** ${chunk.text}\n`
    }

    return md
  }

  private cleanupTemp(): void {
    try {
      const chunksPath = path.join(this.tempDir, 'transcript_chunks.json')
      const diagramPath = path.join(this.tempDir, 'current_diagram.mmd')
      if (fs.existsSync(chunksPath)) fs.unlinkSync(chunksPath)
      if (fs.existsSync(diagramPath)) fs.unlinkSync(diagramPath)
      // Remove the directory if empty
      if (fs.existsSync(this.tempDir)) {
        const remaining = fs.readdirSync(this.tempDir)
        if (remaining.length === 0) {
          fs.rmdirSync(this.tempDir)
        }
      }
    } catch (error) {
      console.error('[SessionManager] Cleanup failed:', error)
    }
  }
}
