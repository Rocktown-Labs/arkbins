import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

interface SlideToConfirmProps {
  label: string
  onConfirm: () => void
  disabled?: boolean
  tone?: 'dark' | 'light'
}

const THRESHOLD = 0.85

export function SlideToConfirm({ label, onConfirm, disabled = false, tone = 'dark' }: SlideToConfirmProps) {
  const trackRef = useRef<HTMLDivElement | null>(null)
  const [dragX, setDragX] = useState(0)
  const [dragging, setDragging] = useState(false)
  const startRef = useRef<{ x: number; start: number } | null>(null)

  function maxTravel(): number {
    const track = trackRef.current
    if (!track) return 0
    return Math.max(0, track.clientWidth - 56)
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (disabled) return
    startRef.current = { x: event.clientX, start: dragX }
    setDragging(true)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const origin = startRef.current
    if (!origin || disabled) return
    const next = Math.min(maxTravel(), Math.max(0, origin.start + (event.clientX - origin.x)))
    setDragX(next)
  }

  function finish() {
    const travel = maxTravel()
    const reached = travel > 0 && dragX / travel >= THRESHOLD
    startRef.current = null
    setDragging(false)
    if (reached) {
      setDragX(0)
      onConfirm()
    } else {
      setDragX(0)
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (disabled) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onConfirm()
    }
  }

  const travel = maxTravel()
  const progress = travel > 0 ? dragX / travel : 0

  return (
    <div
      ref={trackRef}
      className={`slide-confirm slide-confirm-${tone}${disabled ? ' is-disabled' : ''}`}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      aria-label={label}
      onKeyDown={handleKeyDown}
      style={{ ['--progress' as string]: progress }}
    >
      <span className="slide-confirm-label">{label}</span>
      <div
        className="slide-confirm-thumb"
        style={{ transform: `translateX(${dragX}px)`, transition: dragging ? 'none' : 'transform 180ms ease' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        aria-hidden="true"
      >
        →
      </div>
    </div>
  )
}
