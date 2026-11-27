import { query } from '@anthropic-ai/claude-agent-sdk'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { execFileSync } from 'child_process'
import { MERMAID_EXPERT_PROMPT } from './prompts'
import { validateMermaid } from './mermaid-validator'
import { resolveClaudeCliPath } from './claude-cli-path'

const MAX_RETRIES = 2

/**
 * Strip markdown code fences from Claude's output if present.
 * Handles both ```mermaid and plain ``` fences.
 */
function stripCodeFences(text: string): string {
  const fenceMatch = text.match(/```(?:mermaid)?\n?([\s\S]*?)\n?```/)
  if (fenceMatch) {
    return fenceMatch[1].trim()
  }
  return text.trim()
}

/**
 * Build the user prompt for diagram generation.
 */
function buildPrompt(transcriptChunk: string, currentDiagram: string): string {
  const diagramSection = currentDiagram
    ? `Here is the current diagram:\n\`\`\`\n${currentDiagram}\n\`\`\``
    : 'No diagram exists yet. Create one from scratch.'

  return `${diagramSection}

New transcript chunk:
${transcriptChunk}

Update the diagram to incorporate the new information. Output only valid Mermaid code.`
}

/**
 * Extract the final text result from a query's async message stream.
 * Iterates all SDKMessages and returns the result string from the
 * final 'result' message with subtype 'success', or collects text
 * from assistant messages as a fallback.
 */
async function extractResult(queryStream: AsyncIterable<SDKMessage>): Promise<string> {
  let resultText = ''
  let lastAssistantText = ''

  for await (const message of queryStream) {
    if (message.type === 'result' && message.subtype === 'success') {
      resultText = message.result
    } else if (message.type === 'assistant' && message.message) {
      // Extract text blocks from the assistant's BetaMessage content
      const content = message.message.content
      if (Array.isArray(content)) {
        const textParts: string[] = []
        for (const block of content) {
          if (block.type === 'text') {
            textParts.push(block.text)
          }
        }
        if (textParts.length > 0) {
          lastAssistantText = textParts.join('\n')
        }
      }
    }
  }

  return resultText || lastAssistantText
}

export class ClaudeClient {
  private cliBinaryPath: string

  constructor(cliBinaryPath?: string) {
    // Resolve `claude` from known locations when not explicitly supplied.
    // Packaged Electron apps launched from Finder inherit only the macOS
    // system PATH, so we cannot rely on bare-name resolution.
    this.cliBinaryPath = cliBinaryPath || resolveClaudeCliPath()
  }

  /**
   * Generate or update a Mermaid diagram based on a transcript chunk.
   *
   * Sends the current diagram and new transcript to Claude, validates
   * the returned Mermaid code, and retries up to MAX_RETRIES times
   * if the output has syntax errors. Returns the previous diagram
   * unchanged if all retries fail.
   */
  async generateDiagram(
    transcriptChunk: string,
    currentDiagram: string
  ): Promise<{ diagram: string; wasRetried: boolean }> {
    const fullPrompt = buildPrompt(transcriptChunk, currentDiagram)
    let wasRetried = false

    // Initial generation
    let mermaidCode = await this.callClaude(fullPrompt)
    mermaidCode = stripCodeFences(mermaidCode)

    let validation = await validateMermaid(mermaidCode)

    // Retry loop if validation fails
    let retries = 0
    while (!validation.valid && retries < MAX_RETRIES) {
      wasRetried = true
      retries++

      const retryPrompt =
        `The Mermaid code you generated has a syntax error: ${validation.error}\n\n` +
        `Here was the invalid code:\n\`\`\`\n${mermaidCode}\n\`\`\`\n\n` +
        `Fix it and output only valid Mermaid code.`

      mermaidCode = await this.callClaude(retryPrompt)
      mermaidCode = stripCodeFences(mermaidCode)
      validation = await validateMermaid(mermaidCode)
    }

    // If still invalid after retries, return previous diagram unchanged
    if (!validation.valid) {
      console.warn(
        `[ClaudeClient] Failed to generate valid Mermaid after ${MAX_RETRIES} retries. ` +
          `Keeping previous diagram. Last error: ${validation.error}`
      )
      return { diagram: currentDiagram, wasRetried }
    }

    return { diagram: mermaidCode, wasRetried }
  }

  /**
   * Check if Claude CLI is authenticated.
   * Spawns `claude auth status` and inspects the output.
   */
  async checkAuth(): Promise<boolean> {
    try {
      const output = execFileSync(this.cliBinaryPath, ['auth', 'status'], {
        encoding: 'utf-8',
        timeout: 10_000,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      // Check for indicators of successful authentication
      const lowerOutput = output.toLowerCase()
      return (
        lowerOutput.includes('logged in') ||
        lowerOutput.includes('authenticated') ||
        lowerOutput.includes('active')
      )
    } catch {
      // Command failed or timed out — not authenticated
      return false
    }
  }

  /**
   * Send a prompt to Claude via the Agent SDK and return the text response.
   */
  private async callClaude(prompt: string): Promise<string> {
    const result = query({
      prompt,
      options: {
        maxTurns: 1,
        tools: [],
        persistSession: false,
        systemPrompt: MERMAID_EXPERT_PROMPT,
        // Packaged Electron apps don't inherit the user's shell PATH, so
        // the SDK's default `spawn('claude', ...)` would ENOENT. Point it
        // at the resolved absolute path.
        pathToClaudeCodeExecutable: this.cliBinaryPath,
      },
    })

    return extractResult(result)
  }
}
