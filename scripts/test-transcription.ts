/**
 * Test script for whisper transcription.
 * Usage: npx tsx scripts/test-transcription.ts /path/to/audio.wav
 */
import { Transcriber } from '../app/lib/transcriber'

async function main() {
  const wavPath = process.argv[2]

  if (!wavPath) {
    console.error('Usage: npx tsx scripts/test-transcription.ts <wav-file>')
    console.error('  The WAV file should be 16kHz mono for best results.')
    process.exit(1)
  }

  const transcriber = new Transcriber()

  if (!transcriber.isModelAvailable()) {
    console.error('Whisper model not found. Run: npm run download:model')
    process.exit(1)
  }

  console.log(`Transcribing: ${wavPath}`)
  const startTime = Date.now()

  const text = await transcriber.transcribe(wavPath)

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1)
  console.log(`\nElapsed: ${elapsed}s`)
  console.log(`Result: "${text}"`)
  console.log(`Length: ${text.length} characters`)
}

main().catch(console.error)
