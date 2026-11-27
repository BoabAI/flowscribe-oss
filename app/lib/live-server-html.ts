import { PHASE_COLORS } from './html-generator'

// ---------------------------------------------------------------------------
// Live Viewer HTML Template
// ---------------------------------------------------------------------------

/**
 * Returns a self-contained HTML page for the live phase viewer.
 *
 * The page connects to /events via Server-Sent Events and dynamically
 * builds/updates the phase drill-down view as analysis results arrive.
 *
 * UI states:
 * 1. Waiting — "Waiting for first diagram update..." with pulse animation
 * 2. Analyzing — spinner overlay on current content
 * 3. Phase view — overview flowchart + expandable phase cards
 */
export function getLiveViewerHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>FlowScribe — Live Phase Viewer</title>
  <script src="https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js"><\/script>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #f8fafc; color: #1e293b; }
    header { background: #1e293b; color: white; padding: 24px 32px; display: flex; align-items: center; justify-content: space-between; }
    header h1 { font-size: 20px; font-weight: 600; }
    header p { font-size: 13px; color: #94a3b8; margin-top: 4px; }
    .header-actions { display: flex; gap: 8px; align-items: center; }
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

    /* Dynamic phase colors — generated in JS */

    /* Waiting state */
    .waiting-container {
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      min-height: 60vh; gap: 16px;
    }
    .waiting-dot {
      width: 12px; height: 12px; border-radius: 50%; background: #6366f1;
      animation: pulse 1.5s ease-in-out infinite;
    }
    .waiting-text { font-size: 15px; color: #64748b; }
    @keyframes pulse {
      0%, 100% { opacity: 0.3; transform: scale(0.8); }
      50% { opacity: 1; transform: scale(1.2); }
    }

    /* Analyzing overlay */
    .analyzing-overlay {
      position: fixed; top: 0; left: 0; right: 0;
      background: rgba(99, 102, 241, 0.9); color: white;
      padding: 10px 24px; font-size: 13px; font-weight: 500;
      display: flex; align-items: center; gap: 10px;
      z-index: 1000; transition: opacity 0.3s;
    }
    .analyzing-overlay.hidden { opacity: 0; pointer-events: none; }
    .analyzing-spinner {
      width: 16px; height: 16px; border: 2px solid rgba(255,255,255,0.3);
      border-top-color: white; border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }

    /* Error toast */
    .error-toast {
      position: fixed; bottom: 24px; right: 24px;
      background: #fef2f2; border: 1px solid #fecaca; color: #991b1b;
      padding: 12px 20px; border-radius: 8px; font-size: 13px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.15);
      z-index: 1001; transition: opacity 0.3s, transform 0.3s;
      max-width: 400px;
    }
    .error-toast.hidden { opacity: 0; transform: translateY(10px); pointer-events: none; }

    /* Connection status indicator */
    .connection-dot {
      width: 8px; height: 8px; border-radius: 50%; background: #22c55e;
      display: inline-block; margin-right: 4px;
    }
    .connection-dot.disconnected { background: #ef4444; }
    .connection-status { font-size: 12px; color: #94a3b8; }

    /* Questions section */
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

    ${buildPhaseColorStyles()}
  </style>
</head>
<body>

<header>
  <div>
    <h1 id="page-title">FlowScribe — Live Phase Viewer</h1>
    <p id="page-subtitle">Waiting for diagram data...</p>
  </div>
  <div class="header-actions">
    <span class="connection-status"><span class="connection-dot" id="conn-dot"></span><span id="conn-text">Connected</span></span>
    <button class="header-btn" onclick="expandAll()" id="btn-expand" style="display:none">Expand All</button>
    <button class="header-btn" onclick="collapseAll()" id="btn-collapse" style="display:none">Collapse All</button>
  </div>
</header>

<div class="analyzing-overlay hidden" id="analyzing-bar">
  <div class="analyzing-spinner"></div>
  <span>Analyzing diagram into phases...</span>
</div>

<div class="error-toast hidden" id="error-toast"></div>

<div class="container" id="main-container">
  <div class="waiting-container" id="waiting-state">
    <div class="waiting-dot"></div>
    <div class="waiting-text">Waiting for first diagram update...</div>
  </div>
</div>

<script>
  // -----------------------------------------------------------------------
  // Constants
  // -----------------------------------------------------------------------

  const PHASE_COLORS = ${JSON.stringify(PHASE_COLORS)};
  let renderCounter = 0;

  // -----------------------------------------------------------------------
  // Mermaid initialization
  // -----------------------------------------------------------------------

  mermaid.initialize({
    startOnLoad: false,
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

  // -----------------------------------------------------------------------
  // State
  // -----------------------------------------------------------------------

  let currentAnalysis = null;
  let expandedPhases = new Set();
  let renderedPhases = {};
  let totalPhases = 0;

  // -----------------------------------------------------------------------
  // DOM helpers
  // -----------------------------------------------------------------------

  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function escapeHtmlAttr(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  // -----------------------------------------------------------------------
  // Build phase view
  // -----------------------------------------------------------------------

  async function renderPhaseView(analysis) {
    currentAnalysis = analysis;
    totalPhases = analysis.phases.length;
    renderedPhases = {};

    const container = document.getElementById('main-container');
    const waitingState = document.getElementById('waiting-state');
    if (waitingState) waitingState.remove();

    // Update header
    document.getElementById('page-title').textContent = 'FlowScribe — ' + analysis.title;
    document.getElementById('page-subtitle').textContent = 'Live process map — ' + analysis.phases.length + ' phases';
    document.getElementById('btn-expand').style.display = '';
    document.getElementById('btn-collapse').style.display = '';

    // Build overview
    let overviewEl = document.getElementById('overview-section');
    if (!overviewEl) {
      overviewEl = document.createElement('div');
      overviewEl.id = 'overview-section';
      overviewEl.className = 'overview';
      container.insertBefore(overviewEl, container.firstChild);
    }

    renderCounter++;
    const overviewId = 'mermaid-overview-' + renderCounter;
    overviewEl.innerHTML = '<h2>Overview — click a phase below to expand</h2><div id="overview-diagram"></div>';
    try {
      const { svg } = await mermaid.render(overviewId, analysis.overviewMermaid);
      document.getElementById('overview-diagram').innerHTML = svg;
    } catch (err) {
      document.getElementById('overview-diagram').innerHTML = '<p style="color:#ef4444;">Overview render error: ' + escapeHtml(err.message) + '</p>';
    }

    // Build phase cards
    let cardsContainer = document.getElementById('phase-cards');
    if (!cardsContainer) {
      cardsContainer = document.createElement('div');
      cardsContainer.id = 'phase-cards';
      container.appendChild(cardsContainer);
    }
    cardsContainer.innerHTML = '';

    for (let i = 0; i < analysis.phases.length; i++) {
      const phase = analysis.phases[i];
      const n = i + 1;
      const isExpanded = expandedPhases.has(n);

      const card = document.createElement('div');
      card.className = 'phase-card phase-' + n + (isExpanded ? ' open' : '');
      card.id = 'phase-' + n;

      card.innerHTML =
        '<div class="phase-header" onclick="toggle(' + n + ')">' +
          '<div class="phase-number">' + n + '</div>' +
          '<div style="flex:1">' +
            '<div class="phase-title">' + escapeHtml(phase.title) + '</div>' +
            '<div class="phase-summary">' + escapeHtml(phase.summary) + '</div>' +
          '</div>' +
          '<div class="phase-chevron">\\u203A</div>' +
        '</div>' +
        '<div class="phase-detail">' +
          '<div class="diagram-container" id="diagram-' + n + '" data-diagram="' + escapeHtmlAttr(phase.mermaidCode) + '"></div>' +
        '</div>';

      cardsContainer.appendChild(card);

      // If the phase was previously expanded, re-render its diagram
      if (isExpanded) {
        renderPhaseDiagram(n);
      }
    }

    // Render questions
    renderQuestions(analysis.questions);
  }

  // -----------------------------------------------------------------------
  // Phase interaction
  // -----------------------------------------------------------------------

  async function renderPhaseDiagram(n) {
    if (renderedPhases[n]) return;
    renderedPhases[n] = true;

    const container = document.getElementById('diagram-' + n);
    if (!container) return;

    const code = container.getAttribute('data-diagram');
    renderCounter++;
    const id = 'mermaid-phase-' + renderCounter + '-' + n;

    try {
      const { svg } = await mermaid.render(id, code);
      container.innerHTML = svg;
      wirePhaseLinks(container);
    } catch (err) {
      container.innerHTML = '<p style="color:#ef4444;">Diagram render error: ' + escapeHtml(err.message) + '</p>';
      console.error('Phase ' + n + ' render error:', err);
    }
  }

  function toggle(n) {
    const card = document.getElementById('phase-' + n);
    if (!card) return;

    const isOpening = !card.classList.contains('open');
    card.classList.toggle('open');

    if (isOpening) {
      expandedPhases.add(n);
      renderPhaseDiagram(n);
    } else {
      expandedPhases.delete(n);
    }
  }
  // Make toggle globally accessible for onclick handlers
  window.toggle = toggle;

  function navigateToPhase(n) {
    const card = document.getElementById('phase-' + n);
    if (!card) return;

    if (!card.classList.contains('open')) {
      toggle(n);
    }

    setTimeout(function() {
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  }

  function wirePhaseLinks(container) {
    const textEls = container.querySelectorAll('text, tspan, span');
    textEls.forEach(function(el) {
      const text = el.textContent || '';
      const match = text.match(/Continue to Phase (\\d+)/);
      if (match) {
        const targetPhase = parseInt(match[1]);
        const node = el.closest('.node') || el.closest('g');
        if (node) {
          node.style.cursor = 'pointer';
          node.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            navigateToPhase(targetPhase);
          });
        }
      }
    });
  }

  function collapseAll() {
    for (let i = 1; i <= totalPhases; i++) {
      const card = document.getElementById('phase-' + i);
      if (card) card.classList.remove('open');
    }
    expandedPhases.clear();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  window.collapseAll = collapseAll;

  function expandAll() {
    for (let i = 1; i <= totalPhases; i++) {
      const card = document.getElementById('phase-' + i);
      if (card && !card.classList.contains('open')) {
        toggle(i);
      }
    }
  }
  window.expandAll = expandAll;

  // -----------------------------------------------------------------------
  // Questions rendering
  // -----------------------------------------------------------------------

  const CATEGORY_CONFIG = {
    'gap':             { label: 'Gap',             bg: '#fef3c7', text: '#92400e' },
    'ambiguity':       { label: 'Ambiguity',       bg: '#ede9fe', text: '#5b21b6' },
    'missing-context': { label: 'Missing Context', bg: '#dbeafe', text: '#1e40af' },
    'process-risk':    { label: 'Process Risk',    bg: '#fee2e2', text: '#991b1b' },
  };

  let questionsExpanded = false;

  function renderQuestions(questions) {
    if (!questions || questions.length === 0) {
      const existing = document.getElementById('questions-section');
      if (existing) existing.remove();
      return;
    }

    const sorted = questions.slice().sort(function(a, b) { return a.priority - b.priority; });
    const container = document.getElementById('main-container');

    let section = document.getElementById('questions-section');
    if (!section) {
      section = document.createElement('div');
      section.id = 'questions-section';
      section.className = 'questions-section' + (questionsExpanded ? ' open' : '');
      container.appendChild(section);
    } else {
      section.className = 'questions-section' + (questionsExpanded ? ' open' : '');
    }

    let cardsHtml = '';
    for (let i = 0; i < sorted.length; i++) {
      const q = sorted[i];
      const cat = CATEGORY_CONFIG[q.category] || CATEGORY_CONFIG['gap'];
      cardsHtml +=
        '<div class="question-card">' +
          '<div class="question-priority">' + q.priority + '</div>' +
          '<div style="flex:1">' +
            '<div class="question-text">' + escapeHtml(q.question) + '</div>' +
            '<span class="question-category" style="background:' + cat.bg + ';color:' + cat.text + '">' + cat.label + '</span>' +
          '</div>' +
        '</div>';
    }

    section.innerHTML =
      '<div class="questions-header" onclick="toggleQuestions()">' +
        '<h2>Potential Questions</h2>' +
        '<div class="questions-chevron">\\u203A</div>' +
      '</div>' +
      '<div class="questions-body">' +
        '<p class="questions-subtitle">Clarifying questions to improve this process map, ordered by importance.</p>' +
        cardsHtml +
      '</div>';
  }

  function toggleQuestions() {
    const section = document.getElementById('questions-section');
    if (!section) return;
    questionsExpanded = !questionsExpanded;
    section.classList.toggle('open');
  }
  window.toggleQuestions = toggleQuestions;

  // -----------------------------------------------------------------------
  // UI state helpers
  // -----------------------------------------------------------------------

  function showAnalyzing() {
    document.getElementById('analyzing-bar').classList.remove('hidden');
  }

  function hideAnalyzing() {
    document.getElementById('analyzing-bar').classList.add('hidden');
  }

  function showError(message) {
    const toast = document.getElementById('error-toast');
    toast.textContent = 'Phase analysis error: ' + message;
    toast.classList.remove('hidden');
    setTimeout(function() {
      toast.classList.add('hidden');
    }, 5000);
  }

  function setConnected(connected) {
    const dot = document.getElementById('conn-dot');
    const text = document.getElementById('conn-text');
    if (connected) {
      dot.classList.remove('disconnected');
      text.textContent = 'Connected';
    } else {
      dot.classList.add('disconnected');
      text.textContent = 'Reconnecting...';
    }
  }

  // -----------------------------------------------------------------------
  // SSE connection
  // -----------------------------------------------------------------------

  function connectSSE() {
    const es = new EventSource('/events');

    es.addEventListener('phase-update', function(e) {
      hideAnalyzing();
      const analysis = JSON.parse(e.data);
      renderPhaseView(analysis);
    });

    es.addEventListener('analyzing', function() {
      showAnalyzing();
    });

    es.addEventListener('waiting', function() {
      // Already in waiting state on first load
    });

    es.addEventListener('error', function(e) {
      if (e.data) {
        hideAnalyzing();
        const data = JSON.parse(e.data);
        showError(data.message || 'Unknown error');
      }
    });

    es.addEventListener('heartbeat', function() {
      // Connection alive — no action needed
    });

    es.onopen = function() {
      setConnected(true);
    };

    es.onerror = function() {
      setConnected(false);
    };
  }

  // Start the SSE connection
  connectSSE();
<\/script>

</body>
</html>`
}

// ---------------------------------------------------------------------------
// Build phase color CSS for all possible phase indices
// ---------------------------------------------------------------------------

function buildPhaseColorStyles(): string {
  let css = ''
  for (let i = 0; i < PHASE_COLORS.length; i++) {
    css += `    .phase-${i + 1} .phase-number { background: ${PHASE_COLORS[i]}; }\n`
  }
  return css
}
