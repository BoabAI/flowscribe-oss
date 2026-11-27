#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

echo "Building audio-helper..."

mkdir -p "$PROJECT_DIR/app/resources"

# ---------------------------------------------------------------------------
# Workaround: Apple Command Line Tools 16+ ships two modulemap files that
# both define "SwiftBridging", causing any import of Foundation/frameworks to
# fail with "redefinition of module 'SwiftBridging'".
#
# The fix is to rename the older duplicate. This needs to be done once and
# survives until the next CLT update.
#
# If the script cannot sudo (e.g. non-interactive), it prints the manual
# command the user should run in their terminal.
# ---------------------------------------------------------------------------
DUPLICATE="/Library/Developer/CommandLineTools/usr/include/swift/module.modulemap"
BACKUP="${DUPLICATE}.bak"

if [ -f "$DUPLICATE" ] && [ -f "${DUPLICATE%module.modulemap}bridging.modulemap" ]; then
  # Both files exist -- the bug is present
  if [ -f "$BACKUP" ]; then
    echo "Duplicate modulemap already backed up -- skipping."
  else
    echo ""
    echo "*** Apple CLT modulemap bug detected ***"
    echo "Two files both define SwiftBridging, which breaks framework imports."
    echo ""
    if sudo -n true 2>/dev/null; then
      echo "Fixing automatically (passwordless sudo available)..."
      sudo mv "$DUPLICATE" "$BACKUP"
      echo "Fixed."
    else
      echo "Run this command once in your terminal, then re-run this script:"
      echo ""
      echo "  sudo mv '$DUPLICATE' '${DUPLICATE}.bak'"
      echo ""
      exit 1
    fi
  fi
fi

swiftc \
  -o "$PROJECT_DIR/app/resources/audio-helper" \
  -framework ScreenCaptureKit \
  -framework AVFoundation \
  -framework CoreMedia \
  -target arm64-apple-macos13.0 \
  "$PROJECT_DIR/audio-helper/Sources/main.swift"

echo "Done. Binary at app/resources/audio-helper"
