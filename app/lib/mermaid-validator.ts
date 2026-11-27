/**
 * Lightweight Mermaid syntax validator for the main process.
 *
 * The full mermaid library requires a DOM and only runs in the renderer.
 * This validator performs basic structural checks to catch obvious errors
 * from Claude's output (missing diagram type, empty code, etc.).
 * The renderer's MermaidRenderer component does the definitive validation.
 */

const VALID_DIAGRAM_TYPES = [
  'flowchart',
  'graph',
  'sequenceDiagram',
  'classDiagram',
  'stateDiagram',
  'stateDiagram-v2',
  'erDiagram',
  'gantt',
  'pie',
  'journey',
  'gitGraph',
  'mindmap',
  'timeline',
  'quadrantChart',
  'sankey-beta',
  'xychart-beta',
  'block-beta',
  'kanban',
]

export async function validateMermaid(
  code: string
): Promise<{ valid: boolean; error?: string }> {
  if (!code || !code.trim()) {
    return { valid: false, error: 'Empty diagram code' }
  }

  const trimmed = code.trim()
  const firstLine = trimmed.split('\n')[0].trim()

  // Check that the code starts with a known diagram type
  const hasValidType = VALID_DIAGRAM_TYPES.some(
    (type) =>
      firstLine.startsWith(type + ' ') ||
      firstLine.startsWith(type + '\n') ||
      firstLine === type
  )

  if (!hasValidType) {
    return {
      valid: false,
      error: `Diagram must start with a valid type (e.g., flowchart LR, sequenceDiagram). Got: "${firstLine.slice(0, 60)}"`,
    }
  }

  // Check for minimum content (at least 2 lines)
  const lines = trimmed.split('\n').filter((l) => l.trim().length > 0)
  if (lines.length < 2) {
    return {
      valid: false,
      error: 'Diagram appears to be empty (only has the type declaration)',
    }
  }

  return { valid: true }
}
