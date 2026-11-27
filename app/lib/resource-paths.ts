import path from 'path'
import { app } from 'electron'

/**
 * Logical resource names bundled with the app.
 * These are the names used on disk inside `.app/Contents/Resources/`
 * (as configured in `electron-builder.yml` `extraResources`).
 */
export type ResourceName =
  | 'audio-helper'
  | 'whisper-main'
  | 'tray-icon.png'
  | 'models/ggml-base.en.bin'

/**
 * Resolve the on-disk absolute path for a bundled resource.
 *
 * - In development (`app.isPackaged === false`), resources live in the repo
 *   at `<repo>/app/resources/...` or `<repo>/node_modules/...`.
 * - In production (packaged), they live under `process.resourcesPath`,
 *   flattened according to the `extraResources` mapping in
 *   `electron-builder.yml`.
 *
 * NOTE: `__dirname` at runtime points at `out/main/`, so dev paths are
 * relative to that.
 */
export function getResourcePath(name: ResourceName): string {
  if (app.isPackaged) {
    // electron-builder `extraResources` maps:
    //   audio-helper           -> Resources/audio-helper
    //   whisper-main           -> Resources/whisper-main
    //   tray-icon.png          -> Resources/tray-icon.png
    //   models/ggml-base.en.bin -> Resources/models/ggml-base.en.bin
    return path.join(process.resourcesPath, name)
  }

  switch (name) {
    case 'audio-helper':
      return path.join(__dirname, '../../app/resources/audio-helper')
    case 'whisper-main':
      return path.join(
        __dirname,
        '../../node_modules/whisper-node/lib/whisper.cpp/main'
      )
    case 'tray-icon.png':
      return path.join(__dirname, '../../app/resources/tray-icon.png')
    case 'models/ggml-base.en.bin':
      return path.join(
        __dirname,
        '../../app/resources/models/ggml-base.en.bin'
      )
  }
}
