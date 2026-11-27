# FlowScribe

A macOS menubar app that captures system audio in real-time, transcribes it with whisper.cpp, and generates interactive Mermaid process diagrams using Claude.

Record a video call, tutorial, or meeting and FlowScribe automatically produces a flowchart of the process being discussed, with an interactive HTML drill-down report.

## How It Works

```
System Audio --> 30s WAV chunks --> whisper.cpp --> transcript --> Claude --> Mermaid diagram
                                                                        --> Interactive HTML report
```

1. **Audio Capture** -- A Swift ScreenCaptureKit helper captures system audio and writes 30-second WAV chunks to `/tmp/flowscribe/`
2. **Transcription** -- Each chunk is transcribed locally using whisper.cpp (base.en model, ~142 MB)
3. **Diagram Generation** -- Transcripts are sent to Claude via the Agent SDK, which builds/updates a Mermaid flowchart incrementally
4. **Interactive Report** -- After recording stops, Claude reorganizes the diagram into logical phases and generates a self-contained HTML page with overview + expandable drill-down cards
5. **Crash Recovery** -- Session data is persisted to temp files during recording and recovered automatically on next launch if the app crashes

## Installing

**Most users should download a pre-built release rather than build from source.** Grab the latest `FlowScribe-<version>-arm64.zip` from the [Releases page](../../releases) and follow [INSTALL.md](./INSTALL.md) — it walks through unzipping to `/Applications`, stripping the Gatekeeper quarantine, and granting Screen Recording permission.

The rest of this README covers building from source for development.

## Prerequisites (for building from source)

- **macOS 13.0+** (ScreenCaptureKit requirement)
- **Node.js 18+**
- **Claude Code CLI** authenticated (`claude auth login`) -- FlowScribe uses the Claude Agent SDK which piggybacks on your local Claude Code authentication
- **Xcode Command Line Tools** (`xcode-select --install`) -- needed to compile the Swift audio helper
- **Screen Recording permission** -- macOS will prompt on first run; grant permission in System Settings > Privacy & Security > Screen Recording

## Setup (from source)

```bash
# Clone and install dependencies
git clone <repo-url>
cd flowscribe
npm install

# Download the whisper.cpp model (~142 MB)
npm run download:model

# Build the whisper.cpp transcription binary
npm run build:whisper

# Build the Swift audio capture helper
npm run build:audio-helper

# Verify Claude Code is authenticated
claude auth status
```

### Apple CLT Modulemap Bug

On macOS with Command Line Tools 16+, you may hit a `redefinition of module 'SwiftBridging'` error when building the audio helper. The build script detects this and prompts you to run:

```bash
sudo mv '/Library/Developer/CommandLineTools/usr/include/swift/module.modulemap' \
        '/Library/Developer/CommandLineTools/usr/include/swift/module.modulemap.bak'
```

This only needs to be done once.

## Running

```bash
# Build and run (recommended -- avoids electron-vite killing the app on GPU subprocess crashes)
npm run dev

# Or with HMR for UI development (less stable)
npm run dev:hmr
```

The app runs as a **menubar icon** (no dock icon). Click the tray icon to open the window.

### Keyboard Shortcut

**Cmd+Shift+F** -- Toggle recording start/stop from anywhere

## Usage

1. Click the tray icon to open FlowScribe
2. Click **Start Recording** (or press Cmd+Shift+F)
3. Play/join the video call, tutorial, or meeting you want to map
4. Watch the transcript and diagram build in real-time
5. Click **Stop Recording** when done
6. The interactive HTML report generates automatically -- click **Open Interactive Report** in the toolbar when it appears

## Output

Sessions are saved to `~/Documents/FlowScribe/sessions/YYYY-MM-DD-HHmm/`:

| File | Description |
|------|-------------|
| `transcript.md` | Timestamped transcript chunks |
| `diagram.mmd` | Raw Mermaid flowchart code |
| `diagram.html` | Interactive HTML drill-down report (overview + expandable phase cards) |
| `metadata.json` | Session metadata (date, duration, chunk count) |

## Project Structure

```
flowscribe/
  app/
    main/index.ts           # Electron main process -- tray, IPC, pipeline orchestration
    preload/index.ts         # Context-isolated IPC bridge
    renderer/
      src/
        App.tsx              # Root component -- onboarding, split-panel layout
        components/
          TopBar.tsx          # Record/stop button, status indicator, timer
          TranscriptPanel.tsx # Left panel -- scrollable timestamped transcript
          DiagramPanel.tsx    # Right panel -- zoomable Mermaid diagram + report button
          MermaidRenderer.tsx # SVG rendering via mermaid.render()
          OnboardingScreen.tsx # First-run auth + permission checks
        env.d.ts             # Global type declarations
    lib/
      pipeline.ts            # Core orchestration -- audio capture, transcription, diagram generation
      transcriber.ts         # whisper.cpp wrapper (calls binary directly via child_process)
      claude-client.ts       # Claude Agent SDK wrapper with retry loop and validation
      html-generator.ts      # Post-session interactive HTML report generation
      prompts.ts             # System prompts for diagram generation and HTML analysis
      session-manager.ts     # Temp persistence, finalization, crash recovery
      mermaid-validator.ts   # Lightweight structural validation (regex-based, not browser-dependent)
      auth-checker.ts        # Claude CLI auth status check
      permission-checker.ts  # macOS screen recording permission check
    resources/
      audio-helper           # Compiled Swift binary (arm64, built locally)
      models/                # Whisper model (gitignored, downloaded via script)
      tray-icon.png          # Menubar icon
  audio-helper/
    Sources/main.swift       # Swift source -- ScreenCaptureKit audio capture
    Package.swift            # Swift package manifest
  scripts/
    build-audio-helper.sh    # Compile Swift binary
    download-model.sh        # Download whisper model from HuggingFace
  electron.vite.config.ts    # Vite config for main/preload/renderer builds
  package.json
  tsconfig.json
```

## Architecture

### Pipeline Flow

The `Pipeline` class (EventEmitter) manages a sequential processing queue:

1. Audio helper spawns and writes WAV chunk paths to stdout
2. Each chunk enters a FIFO queue with a concurrency guard (one at a time)
3. Per chunk: transcribe -> emit transcript -> generate/update diagram -> cleanup WAV
4. On stop: SIGTERM audio helper (triggers flush), drain remaining queue, finalize session

### IPC

| Direction | Channel | Payload |
|-----------|---------|---------|
| Main -> Renderer | `transcript-chunk` | `{ timestamp, text }` |
| Main -> Renderer | `diagram-update` | Mermaid code string |
| Main -> Renderer | `status-change` | `idle \| recording \| transcribing \| generating` |
| Main -> Renderer | `html-ready` | File path to generated HTML |
| Renderer -> Main | `start-recording` | -- |
| Renderer -> Main | `stop-recording` | -- |
| Renderer -> Main | `open-html-report` | HTML file path |

### Interactive HTML Report

After recording stops, the session manager calls Claude to analyze the completed Mermaid diagram and break it into logical phases. Claude returns JSON (not HTML) with phase titles, summaries, and sub-diagrams. The HTML is assembled from a fixed template that includes:

- High-level overview flowchart
- Expandable phase cards with lazy-rendered Mermaid diagrams
- "Continue to Phase X" nodes that auto-navigate between phases (wired via DOM scanning, not Mermaid click directives)
- Collapse All / Expand All controls

## Known Issues and Gotchas

### ELECTRON_RUN_AS_NODE

Claude Code sets `ELECTRON_RUN_AS_NODE=1` in its environment, which breaks Electron's `app` and `ipcMain` modules. The dev script explicitly unsets it: `ELECTRON_RUN_AS_NODE= npx electron .`

### electron-vite and GPU crashes

`electron-vite dev` kills the entire Electron process when a GPU subprocess crashes (common on macOS). The `npm run dev` script works around this by building first, then launching Electron directly.

### whisper-node CWD corruption

The `whisper-node` npm package calls `shelljs.cd()` at import time, corrupting Electron's working directory. FlowScribe bypasses the wrapper entirely and calls the whisper.cpp binary directly via `child_process.execFile`.

### Mermaid click directives

Mermaid's `click NodeId callback "functionName"` syntax is fragile -- the function name must be quoted, it passes the node ID (not a custom argument), and SVG click bindings don't survive `innerHTML` replacement. FlowScribe uses DOM-based click handlers instead: after rendering, it scans SVG text nodes for "Continue to Phase X" and attaches event listeners directly.

### Binary compatibility

The `audio-helper` binary (built by `npm run build:audio-helper`, not committed) is compiled for **arm64** (Apple Silicon). For Intel Macs, rebuild with:

```bash
npm run build:audio-helper
```

## Tech Stack

- **Electron** + **menubar** -- tray-only macOS app
- **electron-vite** -- build tooling
- **React 19** + **TypeScript** + **Tailwind CSS 4** -- renderer UI
- **Swift / ScreenCaptureKit** -- system audio capture
- **whisper.cpp** (via whisper-node binary) -- local speech-to-text
- **Claude Agent SDK** -- diagram generation and analysis
- **Mermaid.js** -- flowchart rendering

## License

MIT. See [LICENSE](./LICENSE). Published by BoabAI.
