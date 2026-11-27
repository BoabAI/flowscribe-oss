# Installing FlowScribe

## Prerequisites

- Apple Silicon Mac (M1 or newer), macOS 13 or later
- [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code) installed and authenticated (`claude auth login`)

No compilers or Xcode tools required — FlowScribe ships with pre-compiled binaries.

## Install (recommended: hand this to Claude Code)

Download the latest `FlowScribe-<version>-arm64.zip` from the [Releases page](../../releases), then open a terminal and run `claude`, and paste:

> Install the FlowScribe app from `~/Downloads/FlowScribe-<version>-arm64.zip`:
> 1. Unzip it to `/Applications`, replacing any existing `FlowScribe.app`
> 2. Run `xattr -dr com.apple.quarantine /Applications/FlowScribe.app` to strip the Gatekeeper quarantine
> 3. Open System Settings to **Privacy & Security → Screen Recording** so I can grant permission
> 4. Confirm `claude auth status` shows me logged in
> 5. Launch FlowScribe

## Manual install (no Claude Code)

```bash
cd ~/Downloads
unzip -o FlowScribe-*-arm64.zip -d /Applications
xattr -dr com.apple.quarantine /Applications/FlowScribe.app
open /Applications/FlowScribe.app
```

Grant Screen Recording permission in **System Settings → Privacy & Security → Screen Recording** when macOS prompts on first record.

## First launch

- A menubar icon appears (no dock icon).
- Click the icon to open the FlowScribe window.
- `Cmd+Shift+F` toggles recording start/stop from anywhere.
- Sessions are saved to `~/Documents/FlowScribe/sessions/YYYY-MM-DD-HHmm/`.

## Why the quarantine step?

FlowScribe is ad-hoc signed (not signed with a paid Apple Developer ID) because this is an internal-distribution app. Without `xattr -dr com.apple.quarantine`, macOS Gatekeeper will block first launch with an "Apple could not verify…" dialog. Stripping the quarantine attribute is the standard workaround and does not affect runtime safety — you're telling macOS "I trust this file I just downloaded." Once launched, FlowScribe runs exactly like any signed app.

## Updating to a new version

1. Download the new zip from Releases.
2. Re-run the install steps above (replacing the existing `FlowScribe.app`).

**Heads up:** macOS ties Screen Recording permission to the app's signing hash. After an update, you may need to re-add FlowScribe in **Privacy & Security → Screen Recording**: remove the old entry and the next recording attempt will prompt for permission again.

## Troubleshooting

**"FlowScribe is damaged and can't be opened"** — You skipped the `xattr` step. Run it and try again.

**Menubar icon does not appear** — Quit any old FlowScribe process (`pkill -x FlowScribe`), then re-launch.

**"No Mermaid diagram appears"** — Confirm `claude auth status` in a terminal shows you are logged in. FlowScribe uses your local Claude Code authentication.
