import { useEffect, useRef } from 'react'
import mermaid from 'mermaid'

mermaid.initialize({
  startOnLoad: false,
  theme: 'base',
  themeVariables: {
    // Vision Glass palette — soft, luminous, reads well on the dark canvas.
    darkMode: true,
    background: 'transparent',
    primaryColor: 'rgba(156, 200, 255, 0.14)',
    primaryTextColor: 'rgba(255, 255, 255, 0.92)',
    primaryBorderColor: 'rgba(156, 200, 255, 0.45)',
    secondaryColor: 'rgba(196, 167, 231, 0.14)',
    secondaryBorderColor: 'rgba(196, 167, 231, 0.45)',
    tertiaryColor: 'rgba(255, 255, 255, 0.06)',
    tertiaryBorderColor: 'rgba(255, 255, 255, 0.25)',
    lineColor: 'rgba(255, 255, 255, 0.55)',
    textColor: 'rgba(255, 255, 255, 0.85)',
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", sans-serif',
    fontSize: '13px',
    nodeBorder: 'rgba(156, 200, 255, 0.45)',
    clusterBkg: 'rgba(255, 255, 255, 0.03)',
    clusterBorder: 'rgba(255, 255, 255, 0.10)',
    edgeLabelBackground: 'rgba(10, 10, 16, 0.85)',
  },
  flowchart: { curve: 'basis' },
})

export interface ZoomControls {
  zoomIn: () => void
  zoomOut: () => void
  reset: () => void
}

interface MermaidRendererProps {
  code: string
  /** Called with imperative zoom controls once the SVG is mounted,
   *  and null when it's torn down. The toolbar drives zoom buttons
   *  through these. */
  onControlsReady?: (controls: ZoomControls | null) => void
  /** Fires when the zoom level changes (wheel, button, or programmatic). */
  onZoomChange?: (zoom: number) => void
  /** Minimum zoom as a multiple of fit (1 = fit). Default 0.5. */
  minZoom?: number
  /** Baseline max zoom. The actual ceiling is max(maxZoom, 2x natural pixel
   *  size), so large diagrams can always be zoomed in until text is readable. */
  maxZoom?: number
}

let renderCounter = 0

export default function MermaidRenderer({
  code,
  onControlsReady,
  onZoomChange,
  minZoom = 0.5,
  maxZoom = 4,
}: MermaidRendererProps) {
  const containerRef = useRef<HTMLDivElement>(null)

  // Zoom/pan state persists across Mermaid re-renders so the user's view
  // isn't reset each time a new transcript chunk updates the diagram.
  const zoomRef = useRef(1)
  const panRef = useRef({ x: 0, y: 0 })
  const hasInitialisedRef = useRef(false)

  // Stable refs for prop callbacks so our effect doesn't re-run when
  // the parent re-renders and produces fresh callback identities.
  const onZoomChangeRef = useRef(onZoomChange)
  const onControlsReadyRef = useRef(onControlsReady)
  useEffect(() => {
    onZoomChangeRef.current = onZoomChange
    onControlsReadyRef.current = onControlsReady
  })

  // Reset view when the diagram code is cleared (new session).
  useEffect(() => {
    if (!code) {
      zoomRef.current = 1
      panRef.current = { x: 0, y: 0 }
      hasInitialisedRef.current = false
    }
  }, [code])

  // Render the Mermaid → SVG and set up zoom/pan in one effect. We own the
  // container's innerHTML imperatively so React never touches our SVG on
  // subsequent re-renders (which would otherwise wipe our event listeners).
  useEffect(() => {
    if (!code) return
    const container = containerRef.current
    if (!container) return

    let cancelled = false
    let teardownZoom: (() => void) | null = null
    const id = `mermaid-${++renderCounter}`

    ;(async () => {
      let svgString: string
      try {
        const result = await mermaid.render(id, code)
        svgString = result.svg
      } catch (err) {
        // Clean up Mermaid's stray error DOM and bail — keep whatever was there.
        document.getElementById('d' + id)?.remove()
        console.warn('[MermaidRenderer] parse error, keeping last diagram:', err)
        return
      }
      if (cancelled) return

      // Inject imperatively — React never sees this HTML.
      container.innerHTML = svgString
      const svgEl = container.querySelector('svg') as SVGSVGElement | null
      if (!svgEl) return

      // Parse the viewBox Mermaid emitted — our "home" frame.
      const vbAttr = svgEl.getAttribute('viewBox')
      if (!vbAttr) return
      const [vbX, vbY, vbW, vbH] = vbAttr.split(/[\s,]+/).map(Number)
      if (!Number.isFinite(vbW) || !Number.isFinite(vbH) || vbW <= 0 || vbH <= 0) {
        console.warn('[MermaidRenderer] bad viewBox:', vbAttr)
        return
      }

      // Strip Mermaid's inline sizing so the SVG fills the container.
      svgEl.style.maxWidth = 'none'
      svgEl.style.width = '100%'
      svgEl.style.height = '100%'
      svgEl.style.display = 'block'
      svgEl.style.cursor = 'grab'
      svgEl.removeAttribute('width')
      svgEl.removeAttribute('height')
      svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet')

      // Compute an effective max zoom from the diagram's actual size. At
      // zoom=1 we fit the diagram into the container, so a viewBox unit
      // maps to `pixelScaleAtFit` CSS pixels. For text to be readable we
      // want to reach at least ~2x natural pixel size (zoom=2/pixelScale),
      // so large diagrams get a larger ceiling automatically.
      const containerRect = container.getBoundingClientRect()
      const pixelScaleAtFit = Math.min(
        containerRect.width / vbW,
        containerRect.height / vbH
      ) || 1
      const effectiveMaxZoom = Math.max(maxZoom, 2 / pixelScaleAtFit)
      // Discrete zoom steps get larger as the range grows so +/- feel snappy
      // on big diagrams (≈10 clicks to traverse the full range).
      const stepFactor = Math.exp(
        (Math.log(effectiveMaxZoom) - Math.log(minZoom)) / 10
      )

      // Apply zoom/pan by rewriting viewBox — keeps vectors crisp.
      const apply = () => {
        const z = zoomRef.current
        const { x: px, y: py } = panRef.current
        const w = vbW / z
        const h = vbH / z
        const cx = vbX + vbW / 2 + px
        const cy = vbY + vbH / 2 + py
        svgEl.setAttribute('viewBox', `${cx - w / 2} ${cy - h / 2} ${w} ${h}`)
        onZoomChangeRef.current?.(z)
      }

      if (!hasInitialisedRef.current) {
        zoomRef.current = 1
        panRef.current = { x: 0, y: 0 }
        hasInitialisedRef.current = true
      }
      apply()

      // --- Event handlers ---
      const onWheel = (e: WheelEvent) => {
        e.preventDefault()
        const oldZ = zoomRef.current
        const factor = Math.exp(-e.deltaY * 0.0015)
        const newZ = Math.max(minZoom, Math.min(effectiveMaxZoom, oldZ * factor))
        if (newZ === oldZ) return

        // Anchor zoom on cursor: compute cursor point in viewBox coords,
        // then solve pan so that point stays fixed after zoom.
        const rect = svgEl.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return
        const oldEffW = vbW / oldZ
        const oldEffH = vbH / oldZ
        const scale = Math.min(rect.width / oldEffW, rect.height / oldEffH)
        const renderedW = oldEffW * scale
        const renderedH = oldEffH * scale
        const padX = (rect.width - renderedW) / 2
        const padY = (rect.height - renderedH) / 2
        const relX = (e.clientX - rect.left - padX) / renderedW
        const relY = (e.clientY - rect.top - padY) / renderedH
        const oldCx = vbX + vbW / 2 + panRef.current.x
        const oldCy = vbY + vbH / 2 + panRef.current.y
        const sx = oldCx - oldEffW / 2 + relX * oldEffW
        const sy = oldCy - oldEffH / 2 + relY * oldEffH

        zoomRef.current = newZ
        const newEffW = vbW / newZ
        const newEffH = vbH / newZ
        const newCx = sx + (0.5 - relX) * newEffW
        const newCy = sy + (0.5 - relY) * newEffH
        panRef.current = {
          x: newCx - (vbX + vbW / 2),
          y: newCy - (vbY + vbH / 2),
        }
        apply()
      }

      let dragging = false
      let lastX = 0
      let lastY = 0
      const onPointerDown = (e: PointerEvent) => {
        if (e.button !== 0) return
        dragging = true
        lastX = e.clientX
        lastY = e.clientY
        svgEl.style.cursor = 'grabbing'
        // Capture so we keep receiving moves even if cursor leaves the SVG.
        container.setPointerCapture(e.pointerId)
        e.preventDefault()
      }
      const onPointerMove = (e: PointerEvent) => {
        if (!dragging) return
        const dx = e.clientX - lastX
        const dy = e.clientY - lastY
        lastX = e.clientX
        lastY = e.clientY
        const rect = svgEl.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return
        const effW = vbW / zoomRef.current
        const effH = vbH / zoomRef.current
        // With preserveAspectRatio=meet the scale is uniform, larger axis wins.
        const pxToVb = Math.max(effW / rect.width, effH / rect.height)
        panRef.current.x -= dx * pxToVb
        panRef.current.y -= dy * pxToVb
        apply()
      }
      const onPointerUp = (e: PointerEvent) => {
        if (!dragging) return
        dragging = false
        svgEl.style.cursor = 'grab'
        try {
          container.releasePointerCapture(e.pointerId)
        } catch {
          /* no-op */
        }
      }

      // Listen on the container div (stable) not the SVG (possibly replaced).
      container.addEventListener('wheel', onWheel, { passive: false })
      container.addEventListener('pointerdown', onPointerDown)
      container.addEventListener('pointermove', onPointerMove)
      container.addEventListener('pointerup', onPointerUp)
      container.addEventListener('pointercancel', onPointerUp)

      // Toolbar controls
      const stepZoom = (factor: number) => {
        const oldZ = zoomRef.current
        const newZ = Math.max(minZoom, Math.min(effectiveMaxZoom, oldZ * factor))
        if (newZ === oldZ) return
        zoomRef.current = newZ
        apply()
      }
      const controls: ZoomControls = {
        zoomIn: () => stepZoom(stepFactor),
        zoomOut: () => stepZoom(1 / stepFactor),
        reset: () => {
          zoomRef.current = 1
          panRef.current = { x: 0, y: 0 }
          apply()
        },
      }
      onControlsReadyRef.current?.(controls)

      teardownZoom = () => {
        container.removeEventListener('wheel', onWheel)
        container.removeEventListener('pointerdown', onPointerDown)
        container.removeEventListener('pointermove', onPointerMove)
        container.removeEventListener('pointerup', onPointerUp)
        container.removeEventListener('pointercancel', onPointerUp)
        onControlsReadyRef.current?.(null)
      }
    })()

    return () => {
      cancelled = true
      if (teardownZoom) teardownZoom()
    }
  }, [code, minZoom, maxZoom])

  return <div ref={containerRef} className="w-full h-full" />
}
