/**
 * Test script for ClaudeClient diagram generation.
 *
 * Sends 3 hardcoded transcript chunks sequentially and prints the
 * Mermaid diagram after each update.
 *
 * Usage: npx tsx scripts/test-claude.ts
 */

import { ClaudeClient } from '../app/lib/claude-client'

const chunks = [
  'So the process starts when a customer submits a support ticket through our web portal.',
  'The ticket gets picked up by our triage bot which assigns a priority level and routes it to the right team.',
  'If it\'s a high priority issue, it goes straight to a senior engineer. Otherwise it joins the regular queue.',
]

async function main(): Promise<void> {
  const client = new ClaudeClient()

  // Check authentication first
  console.log('Checking Claude authentication...')
  const isAuthed = await client.checkAuth()
  if (!isAuthed) {
    console.error('Error: Claude CLI is not authenticated.')
    console.error('Run "claude auth login" to authenticate, then try again.')
    process.exit(1)
  }
  console.log('Authenticated.\n')

  let currentDiagram = ''

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]
    console.log(`--- Chunk ${i + 1}/${chunks.length} ---`)
    console.log(`Transcript: "${chunk}"`)
    console.log('Generating diagram...\n')

    try {
      const { diagram, wasRetried } = await client.generateDiagram(chunk, currentDiagram)

      if (wasRetried) {
        console.log('(Diagram required retry due to validation error)\n')
      }

      currentDiagram = diagram
      console.log('Mermaid output:')
      console.log('────────────────────────────────')
      console.log(currentDiagram)
      console.log('────────────────────────────────\n')
    } catch (err) {
      console.error(`Error generating diagram for chunk ${i + 1}:`, err)
    }
  }

  console.log('Done. Final diagram:')
  console.log('════════════════════════════════')
  console.log(currentDiagram)
  console.log('════════════════════════════════')
}

main().catch((err) => {
  console.error('Unhandled error:', err)
  process.exit(1)
})
