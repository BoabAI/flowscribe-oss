import fs from 'fs'
import { execFile } from 'child_process'
import { getResourcePath } from './resource-paths'

/**
 * Transcriber that calls the whisper.cpp binary directly.
 *
 * We bypass the whisper-node npm wrapper because it uses shelljs.cd()
 * to change the process CWD at import time, which corrupts Electron's
 * internal path resolution and causes delayed crashes.
 */
export class Transcriber {
  private modelPath: string
  private whisperBinary: string

  constructor(modelPath?: string) {
    this.modelPath = modelPath || getResourcePath('models/ggml-base.en.bin')
    this.whisperBinary = getResourcePath('whisper-main')
  }

  /**
   * Check if the whisper model file exists
   */
  isModelAvailable(): boolean {
    return fs.existsSync(this.modelPath)
  }

  /**
   * Transcribe a WAV file to text.
   * @param wavPath - Path to a 16kHz mono WAV file
   * @returns Plain text transcription, or empty string on failure
   */
  async transcribe(wavPath: string): Promise<string> {
    if (!fs.existsSync(wavPath)) {
      console.error(`[transcriber] WAV file not found: ${wavPath}`)
      return ''
    }

    if (!this.isModelAvailable()) {
      console.error(
        `[transcriber] Model not found at ${this.modelPath}. Run: npm run download:model`
      )
      return ''
    }

    if (!fs.existsSync(this.whisperBinary)) {
      console.error(
        `[transcriber] Whisper binary not found at ${this.whisperBinary}`
      )
      return ''
    }

    try {
      const text = await new Promise<string>((resolve, reject) => {
        execFile(
          this.whisperBinary,
          [
            '-m', this.modelPath,
            '-f', wavPath,
            '--no-timestamps',
            '-l', 'en',
            '--print-special', 'false',
          ],
          { timeout: 30_000 },
          (error, stdout, stderr) => {
            if (error) {
              reject(error)
              return
            }
            resolve(stdout.trim())
          }
        )
      })

      // Filter out blank audio markers
      const cleaned = text
        .replace(/\[BLANK_AUDIO\]/g, '')
        .replace(/\s+/g, ' ')
        .trim()

      return cleaned
    } catch (error) {
      console.error(`[transcriber] Transcription failed:`, error)
      return ''
    }
  }
}
