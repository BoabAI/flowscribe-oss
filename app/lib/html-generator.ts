import { query } from '@anthropic-ai/claude-agent-sdk'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { INTERACTIVE_HTML_PROMPT } from './prompts'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PhaseData {
  title: string
  summary: string
  mermaidCode: string
}

export interface WorkflowQuestion {
  question: string
  category: 'gap' | 'ambiguity' | 'missing-context' | 'process-risk'
  priority: number
}

export interface DiagramAnalysis {
  title: string
  overviewMermaid: string
  phases: PhaseData[]
  questions: WorkflowQuestion[]
}

// ---------------------------------------------------------------------------
// Phase colors — maps to the .phase-N .phase-number background
// ---------------------------------------------------------------------------

export const PHASE_COLORS = [
  '#3b82f6', // blue
  '#8b5cf6', // purple
  '#f59e0b', // amber
  '#f97316', // orange
  '#10b981', // green
  '#06b6d4', // cyan
  '#ef4444', // red
  '#22c55e', // emerald
  '#6366f1', // indigo
  '#ec4899', // pink
  '#14b8a6', // teal
  '#a855f7', // violet
]

// ---------------------------------------------------------------------------
// Extract text from Claude Agent SDK message stream
// ---------------------------------------------------------------------------

async function extractResult(queryStream: AsyncIterable<SDKMessage>): Promise<string> {
  let resultText = ''
  let lastAssistantText = ''

  for await (const message of queryStream) {
    if (message.type === 'result' && message.subtype === 'success') {
      resultText = message.result
    } else if (message.type === 'assistant' && message.message) {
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

// ---------------------------------------------------------------------------
// Call Claude to analyze the diagram into phases
// ---------------------------------------------------------------------------

export async function analyzeDiagram(mermaidCode: string): Promise<DiagramAnalysis> {
  const userPrompt = `Here is the Mermaid diagram to analyze and reorganize into phases:\n\n\`\`\`\n${mermaidCode}\n\`\`\`\n\nBreak this into logical phases and return the JSON structure as specified.`

  const result = query({
    prompt: userPrompt,
    options: {
      maxTurns: 1,
      tools: [],
      persistSession: false,
      systemPrompt: INTERACTIVE_HTML_PROMPT,
    },
  })

  const raw = await extractResult(result)

  // Strip markdown code fences if present
  let jsonStr = raw.trim()
  const fenceMatch = jsonStr.match(/```(?:json)?\n?([\s\S]*?)\n?```/)
  if (fenceMatch) {
    jsonStr = fenceMatch[1].trim()
  }

  try {
    const parsed = JSON.parse(jsonStr)
    if (!parsed.title || !parsed.phases || !Array.isArray(parsed.phases)) {
      throw new Error('Missing required fields in analysis result')
    }
    return parsed as DiagramAnalysis
  } catch (err) {
    console.error('[html-generator] Failed to parse Claude response as JSON:', err)
    console.error('[html-generator] Raw response:', raw.substring(0, 500))
    throw new Error(`Failed to parse diagram analysis: ${err}`)
  }
}

// ---------------------------------------------------------------------------
// Escape HTML special characters for safe embedding in attributes
// ---------------------------------------------------------------------------

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

// ---------------------------------------------------------------------------
// Build phase color CSS
// ---------------------------------------------------------------------------

function buildPhaseColorCSS(phaseCount: number): string {
  let css = ''
  for (let i = 0; i < phaseCount; i++) {
    const color = PHASE_COLORS[i % PHASE_COLORS.length]
    css += `    .phase-${i + 1} .phase-number { background: ${color}; }\n`
  }
  return css
}

// ---------------------------------------------------------------------------
// Build phase cards HTML
// ---------------------------------------------------------------------------

function buildPhaseCards(phases: PhaseData[]): string {
  return phases.map((phase, i) => {
    const n = i + 1
    return `  <div class="phase-card phase-${n}" id="phase-${n}">
    <div class="phase-header" onclick="toggle(${n})">
      <div class="phase-number">${n}</div>
      <div style="flex:1">
        <div class="phase-title">${escapeHtml(phase.title)}</div>
        <div class="phase-summary">${escapeHtml(phase.summary)}</div>
      </div>
      <div class="phase-chevron">&#x203A;</div>
    </div>
    <div class="phase-detail">
      <div class="diagram-container" id="diagram-${n}" data-diagram="${escapeHtmlAttr(phase.mermaidCode)}"></div>
    </div>
  </div>`
  }).join('\n\n')
}

// ---------------------------------------------------------------------------
// Category display config
// ---------------------------------------------------------------------------

const CATEGORY_CONFIG: Record<string, { label: string; bg: string; text: string }> = {
  'gap':             { label: 'Gap',             bg: '#fef3c7', text: '#92400e' },
  'ambiguity':       { label: 'Ambiguity',       bg: '#ede9fe', text: '#5b21b6' },
  'missing-context': { label: 'Missing Context', bg: '#dbeafe', text: '#1e40af' },
  'process-risk':    { label: 'Process Risk',    bg: '#fee2e2', text: '#991b1b' },
}

// ---------------------------------------------------------------------------
// Build questions section HTML
// ---------------------------------------------------------------------------

function buildQuestionsSection(questions: WorkflowQuestion[]): string {
  if (!questions || questions.length === 0) return ''

  const sorted = [...questions].sort((a, b) => a.priority - b.priority)

  const cards = sorted.map((q) => {
    const cat = CATEGORY_CONFIG[q.category] || CATEGORY_CONFIG['gap']
    return `    <div class="question-card">
      <div class="question-priority">${q.priority}</div>
      <div style="flex:1">
        <div class="question-text">${escapeHtml(q.question)}</div>
        <span class="question-category" style="background:${cat.bg};color:${cat.text}">${cat.label}</span>
      </div>
    </div>`
  }).join('\n')

  return `
  <!-- POTENTIAL QUESTIONS -->
  <div class="questions-section" id="questions-section">
    <div class="questions-header" onclick="toggleQuestions()">
      <h2>Potential Questions</h2>
      <div class="questions-chevron">&#x203A;</div>
    </div>
    <div class="questions-body">
      <p class="questions-subtitle">Clarifying questions to improve this process map, ordered by importance.</p>
${cards}
    </div>
  </div>`
}

// ---------------------------------------------------------------------------
// Assemble the full interactive HTML page
// ---------------------------------------------------------------------------

function buildHtml(analysis: DiagramAnalysis, metadata: {
  date: string
  chunkCount: number
  duration: number
}): string {
  const phaseCount = analysis.phases.length
  const durationMin = Math.ceil(metadata.duration / 60)
  const dateStr = new Date(metadata.date).toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>FlowScribe — ${escapeHtml(analysis.title)}</title>
  <script src="https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js"><\/script>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #f8fafc; color: #1e293b; }
    header { background: #1e293b; color: white; padding: 24px 32px; display: flex; align-items: center; justify-content: space-between; }
    header h1 { font-size: 20px; font-weight: 600; }
    header p { font-size: 13px; color: #94a3b8; margin-top: 4px; }
    .header-actions { display: flex; gap: 8px; }
    .header-btn {
      background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2);
      color: #cbd5e1; font-size: 13px; padding: 6px 14px; border-radius: 6px;
      cursor: pointer; transition: all 0.15s;
    }
    .header-btn:hover { background: rgba(255,255,255,0.2); color: white; }
    .container { max-width: 1100px; margin: 0 auto; padding: 24px; }

    .overview { background: white; border-radius: 12px; padding: 24px; box-shadow: 0 1px 3px rgba(0,0,0,0.08); margin-bottom: 24px; }
    .overview h2 { font-size: 15px; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 16px; }

    .phase-card {
      background: white; border-radius: 12px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.08);
      margin-bottom: 12px; overflow: hidden;
      transition: box-shadow 0.2s;
    }
    .phase-card:hover { box-shadow: 0 4px 12px rgba(0,0,0,0.12); }
    .phase-header {
      display: flex; align-items: center; gap: 12px;
      padding: 16px 20px; cursor: pointer; user-select: none;
    }
    .phase-header:hover { background: #f1f5f9; }
    .phase-number {
      width: 32px; height: 32px; border-radius: 8px;
      display: flex; align-items: center; justify-content: center;
      font-weight: 700; font-size: 14px; color: white; flex-shrink: 0;
    }
    .phase-title { font-weight: 600; font-size: 15px; flex: 1; }
    .phase-summary { font-size: 13px; color: #64748b; }
    .phase-chevron { font-size: 18px; color: #94a3b8; transition: transform 0.2s; }
    .phase-card.open .phase-chevron { transform: rotate(90deg); }
    .phase-detail { display: none; padding: 0 20px 20px; border-top: 1px solid #e2e8f0; }
    .phase-card.open .phase-detail { display: block; }
    .diagram-container { padding-top: 16px; }

${buildPhaseColorCSS(phaseCount)}

    .questions-section {
      background: white; border-radius: 12px; padding: 24px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.08); margin-top: 24px;
    }
    .questions-header {
      display: flex; align-items: center; justify-content: space-between;
      cursor: pointer; user-select: none;
    }
    .questions-header:hover .questions-chevron { color: #64748b; }
    .questions-section h2 {
      font-size: 15px; color: #64748b; text-transform: uppercase;
      letter-spacing: 0.05em; margin: 0;
    }
    .questions-chevron {
      font-size: 18px; color: #94a3b8; transition: transform 0.2s;
    }
    .questions-section.open .questions-chevron { transform: rotate(90deg); }
    .questions-subtitle {
      font-size: 13px; color: #94a3b8; margin-top: 4px; margin-bottom: 16px;
    }
    .questions-body { display: none; }
    .questions-section.open .questions-body { display: block; }
    .question-card {
      display: flex; align-items: flex-start; gap: 12px;
      padding: 14px 16px; border-radius: 8px; border: 1px solid #e2e8f0;
      margin-bottom: 8px; transition: box-shadow 0.15s;
    }
    .question-card:hover { box-shadow: 0 2px 8px rgba(0,0,0,0.08); }
    .question-priority {
      width: 28px; height: 28px; border-radius: 50%;
      background: #1e293b; color: white; font-weight: 700;
      font-size: 13px; display: flex; align-items: center;
      justify-content: center; flex-shrink: 0;
    }
    .question-text { font-size: 14px; line-height: 1.5; color: #1e293b; margin-bottom: 6px; }
    .question-category {
      display: inline-block; font-size: 11px; font-weight: 600;
      padding: 2px 8px; border-radius: 4px; text-transform: uppercase;
      letter-spacing: 0.03em;
    }
  </style>
</head>
<body>

<header>
  <div>
    <h1>${escapeHtml(analysis.title)}</h1>
    <p>Process map generated by FlowScribe — ${dateStr} | ${metadata.chunkCount} transcript chunks | ~${durationMin} min recording</p>
  </div>
  <div class="header-actions">
    <button class="header-btn" onclick="expandAll()">Expand All</button>
    <button class="header-btn" onclick="collapseAll()">Collapse All</button>
  </div>
</header>

<div class="container">

  <!-- OVERVIEW -->
  <div class="overview">
    <h2>Overview — click a phase below to expand</h2>
    <pre class="mermaid">
${analysis.overviewMermaid}
    </pre>
  </div>

  <!-- PHASE CARDS -->
${buildPhaseCards(analysis.phases)}

${buildQuestionsSection(analysis.questions)}

</div>

<script>
  mermaid.initialize({
    startOnLoad: true,
    theme: 'base',
    themeVariables: {
      primaryColor: '#e0e7ff',
      primaryTextColor: '#1e293b',
      primaryBorderColor: '#6366f1',
      lineColor: '#94a3b8',
      secondaryColor: '#f0fdf4',
      tertiaryColor: '#fef3c7',
      fontSize: '14px',
    },
    flowchart: { curve: 'basis', padding: 16 },
    securityLevel: 'loose',
  });

  const rendered = {};
  const totalPhases = ${phaseCount};

  function navigateToPhase(n) {
    const card = document.getElementById('phase-' + n);
    if (!card) return;

    if (!card.classList.contains('open')) {
      toggle(n);
    }

    setTimeout(() => {
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  }

  // After rendering SVG, scan text nodes for "Continue to Phase X" and attach click handlers
  function wirePhaseLinks(container) {
    const textEls = container.querySelectorAll('text, tspan, span');
    textEls.forEach(el => {
      const text = el.textContent || '';
      const match = text.match(/Continue to Phase (\\d+)/);
      if (match) {
        const targetPhase = parseInt(match[1]);
        let node = el.closest('.node') || el.closest('g');
        if (node) {
          node.style.cursor = 'pointer';
          node.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateToPhase(targetPhase);
          });
        }
      }
    });
  }

  async function toggle(n) {
    const card = document.getElementById('phase-' + n);
    const isOpening = !card.classList.contains('open');
    card.classList.toggle('open');

    if (isOpening && !rendered[n]) {
      rendered[n] = true;
      const container = document.getElementById('diagram-' + n);
      const code = container.getAttribute('data-diagram');
      const id = 'mermaid-phase-' + n;
      try {
        const { svg } = await mermaid.render(id, code);
        container.innerHTML = svg;
        wirePhaseLinks(container);
      } catch (err) {
        container.innerHTML = '<p style="color:red;">Diagram render error: ' + err.message + '</p>';
        console.error('Phase ' + n + ' render error:', err);
      }
    }
  }

  function collapseAll() {
    for (let i = 1; i <= totalPhases; i++) {
      const card = document.getElementById('phase-' + i);
      if (card) card.classList.remove('open');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function expandAll() {
    for (let i = 1; i <= totalPhases; i++) {
      const card = document.getElementById('phase-' + i);
      if (card && !card.classList.contains('open')) {
        toggle(i);
      }
    }
  }

  function toggleQuestions() {
    const section = document.getElementById('questions-section');
    if (section) section.classList.toggle('open');
  }
<\/script>

</body>
</html>`
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Generate an interactive HTML drill-down page from a completed Mermaid diagram.
 *
 * Calls Claude to analyze the diagram and split it into logical phases,
 * then assembles a self-contained HTML page with:
 * - High-level overview flowchart
 * - Expandable phase cards with lazy-rendered Mermaid diagrams
 * - "Continue to Phase X" nodes that auto-navigate between phases
 * - Collapse All / Expand All controls
 *
 * Returns the complete HTML string ready to be written to a file.
 */
export async function generateInteractiveHtml(
  mermaidCode: string,
  metadata: { date: string; chunkCount: number; duration: number }
): Promise<{ html: string; questions: WorkflowQuestion[] }> {
  console.log('[html-generator] Analyzing diagram for interactive HTML...')

  const analysis = await analyzeDiagram(mermaidCode)

  console.log(
    `[html-generator] Created ${analysis.phases.length} phases: ` +
    analysis.phases.map((p, i) => `${i + 1}. ${p.title}`).join(', ')
  )

  const questions = analysis.questions || []
  if (questions.length > 0) {
    console.log(
      `[html-generator] Generated ${questions.length} clarifying questions`
    )
  }

  const html = buildHtml(analysis, metadata)
  return { html, questions }
}
