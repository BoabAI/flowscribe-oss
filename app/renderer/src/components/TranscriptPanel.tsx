import { useEffect, useRef, useCallback, useState } from 'react'

interface TranscriptPanelProps {
  chunks: TranscriptChunk[]
}

export default function TranscriptPanel({ chunks }: TranscriptPanelProps) {
  const bottomRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const [isUserScrolled, setIsUserScrolled] = useState(false)

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current
    if (!el) return
    const threshold = 50
    const isAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight < threshold
    setIsUserScrolled(!isAtBottom)
  }, [])

  useEffect(() => {
    if (!isUserScrolled) {
      // IMPORTANT: use `block: 'nearest'` — without it, Chromium's
      // `scrollIntoView` walks up every scrollable ancestor (including the
      // window) to center the target, which on first mount shoves the
      // TopBar off the top of the popup. `nearest` only scrolls the
      // direct overflow-y:auto container (the transcript scroll area).
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [chunks.length, isUserScrolled])

  return (
    <div
      className="vg-glass flex flex-col h-full"
      style={{ overflow: 'hidden' }}
    >
      <div
        className="flex items-center justify-between"
        style={{
          padding: '16px 18px 12px',
          borderBottom: '1px solid var(--vg-glass-stroke)',
        }}
      >
        <h2 className="vg-eyebrow">Transcript</h2>
        {isUserScrolled && chunks.length > 0 && (
          <button
            onClick={() => {
              setIsUserScrolled(false)
              bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
            }}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#9cc8ff',
              fontSize: 11,
              fontWeight: 500,
              letterSpacing: '-0.005em',
              cursor: 'pointer',
              padding: 0,
            }}
          >
            ↓ Jump to latest
          </button>
        )}
      </div>

      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto"
        style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}
      >
        {chunks.length === 0 ? (
          <p
            style={{
              fontSize: 13,
              color: 'var(--vg-text-dim)',
              fontStyle: 'italic',
              letterSpacing: '-0.005em',
            }}
          >
            No transcript yet
          </p>
        ) : (
          chunks.map((chunk, i) => (
            <div
              key={i}
              style={{
                fontSize: 13,
                lineHeight: 1.55,
                letterSpacing: '-0.005em',
                animation: 'vg-transcript-in 420ms ease-out both',
              }}
            >
              <span
                className="vg-mono"
                style={{
                  color: 'var(--vg-text-dim)',
                  fontSize: 10.5,
                  letterSpacing: '0.04em',
                  marginRight: 6,
                }}
              >
                {chunk.timestamp}
              </span>
              <span style={{ color: 'var(--vg-text)' }}>{chunk.text}</span>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* local keyframes for transcript entry */}
      <style>
        {`@keyframes vg-transcript-in {
            from { opacity: 0; transform: translateY(4px); filter: blur(4px); }
            to   { opacity: 1; transform: translateY(0);   filter: blur(0);    }
          }`}
      </style>
    </div>
  )
}
