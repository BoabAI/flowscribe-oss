import { useCallback, useRef, useState } from 'react'
import MermaidRenderer, { type ZoomControls } from './MermaidRenderer'

interface DiagramPanelProps {
  code: string
  htmlReportPath?: string | null
}

export default function DiagramPanel({ code, htmlReportPath }: DiagramPanelProps) {
  const [zoom, setZoom] = useState(1)
  const controlsRef = useRef<ZoomControls | null>(null)

  const handleReady = useCallback((controls: ZoomControls | null) => {
    controlsRef.current = controls
  }, [])

  const zoomIn = useCallback(() => controlsRef.current?.zoomIn(), [])
  const zoomOut = useCallback(() => controlsRef.current?.zoomOut(), [])
  const zoomReset = useCallback(() => controlsRef.current?.reset(), [])

  return (
    <div
      className="vg-glass flex flex-col h-full"
      style={{ overflow: 'hidden' }}
    >
      {/* Zoom toolbar — shown only once a diagram exists */}
      {code && (
        <div
          className="flex items-center"
          style={{
            padding: '10px 14px',
            gap: 6,
            borderBottom: '1px solid var(--vg-glass-stroke)',
            fontSize: 12,
            color: 'var(--vg-text-muted)',
          }}
        >
          <button onClick={zoomOut} className="vg-icon-btn" title="Zoom out">−</button>
          <button
            onClick={zoomReset}
            className="vg-icon-btn vg-mono"
            style={{ minWidth: 54, fontSize: 11 }}
            title="Reset zoom"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button onClick={zoomIn} className="vg-icon-btn" title="Zoom in">+</button>

          <span
            style={{
              marginLeft: 10,
              fontSize: 11,
              color: 'var(--vg-text-dim)',
              letterSpacing: '-0.005em',
            }}
          >
            drag to pan · scroll to zoom
          </span>

          <div className="flex-1" />

          {htmlReportPath ? (
            <button
              className="vg-pill vg-pill--blue"
              style={{ fontSize: 12, padding: '5px 14px' }}
              onClick={() => window.flowscribe?.openHtmlReport(htmlReportPath)}
            >
              Open Interactive Report
            </button>
          ) : (
            <span
              style={{
                fontSize: 11,
                color: 'var(--vg-text-dim)',
                fontStyle: 'italic',
                letterSpacing: '-0.005em',
              }}
            >
              Interactive report generates after recording stops
            </span>
          )}
        </div>
      )}

      {/* Soft depth-field canvas */}
      <div className="vg-canvas-bg flex-1 relative">
        {code ? (
          <MermaidRenderer
            code={code}
            onControlsReady={handleReady}
            onZoomChange={setZoom}
          />
        ) : (
          <div
            className="flex items-center justify-center h-full relative"
            style={{ zIndex: 1 }}
          >
            <p
              className="vg-title"
              style={{
                fontSize: 15,
                color: 'var(--vg-text-dim)',
                maxWidth: 420,
                textAlign: 'center',
                lineHeight: 1.5,
                letterSpacing: '-0.008em',
                fontWeight: 400,
                textShadow: '0 0 14px rgba(255,255,255,0.08)',
              }}
            >
              No diagram yet — start recording to generate a workflow diagram
            </p>
          </div>
        )}
      </div>

      {/* Local styles for the zoom icon buttons */}
      <style>
        {`.vg-icon-btn {
            background: transparent;
            border: 1px solid transparent;
            color: var(--vg-text-muted);
            padding: 3px 10px;
            font-size: 15px;
            font-weight: 500;
            line-height: 1;
            border-radius: 8px;
            cursor: pointer;
            transition: background 160ms ease, color 160ms ease, border-color 160ms ease;
            font-family: var(--vg-font-text);
          }
          .vg-icon-btn:hover {
            background: rgba(255, 255, 255, 0.06);
            border-color: var(--vg-glass-stroke);
            color: var(--vg-text);
          }`}
      </style>
    </div>
  )
}
