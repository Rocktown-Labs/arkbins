import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import jsQR from 'jsqr'

interface BarcodeDetectorResult {
  rawValue?: string
}

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<BarcodeDetectorResult[]>
}

type BarcodeDetectorConstructor = new (options?: {
  formats?: string[]
}) => BarcodeDetectorLike

export interface QrCameraScannerProps {
  onScan: (rawValue: string) => void
  title?: string
  subtitle?: string
  autoStart?: boolean
  compact?: boolean
  cooldownMs?: number
  onClose?: () => void
}

type CameraStatus =
  | 'idle'
  | 'requesting'
  | 'live'
  | 'denied'
  | 'unsupported'
  | 'no-camera'
  | 'error'

function playScanChime() {
  if (typeof window === 'undefined') return
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(880, ctx.currentTime)
    osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.08)
    gain.gain.setValueAtTime(0.08, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.15)
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined)
    }, 240)
  } catch {
    // Ignore autoplay / audio context restrictions
  }
}

export function QrCameraScanner({
  onScan,
  title = 'Live Camera QR Scanner',
  subtitle = 'Point your phone or webcam at any ArkBins QR sticker to scan automatically.',
  autoStart = false,
  compact = false,
  cooldownMs = 2000,
  onClose,
}: QrCameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number | null>(null)
  const detectorRef = useRef<BarcodeDetectorLike | null>(null)
  const busyRef = useRef(false)
  const lastFrameTimeRef = useRef(0)
  const lastScanRef = useRef<{ value: string; at: number } | null>(null)
  const onScanRef = useRef(onScan)

  const [status, setStatus] = useState<CameraStatus>('idle')
  const [errorDetail, setErrorDetail] = useState<string | null>(null)
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment')
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [torchSupported, setTorchSupported] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [recentHit, setRecentHit] = useState<string | null>(null)
  const [engineLabel, setEngineLabel] = useState<'Native' | 'Universal'>('Universal')

  useEffect(() => {
    onScanRef.current = onScan
  }, [onScan])

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop()
      }
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setTorchOn(false)
    setTorchSupported(false)
    setStatus('idle')
  }, [])

  const triggerDetection = useCallback(
    (rawValue: string) => {
      const cleaned = rawValue.trim()
      if (!cleaned) return
      const now = Date.now()
      if (
        lastScanRef.current &&
        lastScanRef.current.value === cleaned &&
        now - lastScanRef.current.at < cooldownMs
      ) {
        return
      }
      lastScanRef.current = { value: cleaned, at: now }
      setRecentHit(cleaned)
      window.setTimeout(() => {
        setRecentHit((curr) => (curr === cleaned ? null : curr))
      }, 1500)

      if (soundEnabled) {
        playScanChime()
      }
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(25)
        } catch {
          // Ignore unsupported vibrate
        }
      }

      onScanRef.current(cleaned)
    },
    [cooldownMs, soundEnabled],
  )

  const startDecodeLoop = useCallback(() => {
    const tick = async (timestamp: number) => {
      rafRef.current = window.requestAnimationFrame(tick)
      if (busyRef.current) return
      if (timestamp - lastFrameTimeRef.current < 140) return

      const video = videoRef.current
      if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
        return
      }

      lastFrameTimeRef.current = timestamp
      busyRef.current = true

      try {
        // 1. Prefer hardware-accelerated BarcodeDetector when available
        if (detectorRef.current) {
          const hits = await detectorRef.current.detect(video)
          const raw = hits.find((h) => h.rawValue)?.rawValue
          if (raw) {
            triggerDetection(raw)
            busyRef.current = false
            return
          }
        }

        // 2. Universal jsQR canvas fallback (iOS Safari, Desktop Safari, Firefox)
        let canvas = canvasRef.current
        if (!canvas) {
          canvas = document.createElement('canvas')
          canvasRef.current = canvas
        }
        const targetWidth = Math.min(540, video.videoWidth)
        const scale = targetWidth / video.videoWidth
        const targetHeight = Math.max(1, Math.round(video.videoHeight * scale))
        if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
          canvas.width = targetWidth
          canvas.height = targetHeight
        }
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (ctx) {
          ctx.drawImage(video, 0, 0, targetWidth, targetHeight)
          const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight)
          const decoded = jsQR(imageData.data, targetWidth, targetHeight, {
            inversionAttempts: 'dontInvert',
          })
          if (decoded?.data) {
            triggerDetection(decoded.data)
          }
        }
      } catch {
        // Silently ignore single-frame decode hiccups
      } finally {
        busyRef.current = false
      }
    }

    rafRef.current = window.requestAnimationFrame(tick)
  }, [triggerDetection])

  const startCamera = useCallback(
    async (requestedFacing: 'environment' | 'user' = facingMode) => {
      if (typeof window === 'undefined') return
      setErrorDetail(null)

      if (!window.isSecureContext && window.location.hostname !== 'localhost') {
        setStatus('unsupported')
        setErrorDetail(
          'Live camera requires HTTPS (or localhost). Use “Scan from Photo” below or open over HTTPS.',
        )
        return
      }

      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setStatus('unsupported')
        setErrorDetail(
          'This browser does not expose camera access. Use “Scan from Photo” or type the bin code below.',
        )
        return
      }

      // Clean up any existing stream first
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop()
        }
        streamRef.current = null
      }

      setStatus('requesting')

      // Check native BarcodeDetector support once
      if (!detectorRef.current && 'BarcodeDetector' in window) {
        try {
          const Ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor })
            .BarcodeDetector
          if (Ctor) {
            detectorRef.current = new Ctor({ formats: ['qr_code'] })
            setEngineLabel('Native')
          }
        } catch {
          detectorRef.current = null
          setEngineLabel('Universal')
        }
      }

      let stream: MediaStream | null = null
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: requestedFacing },
            width: { ideal: 1080 },
            height: { ideal: 1440 },
          },
          audio: false,
        })
      } catch (primaryErr) {
        // Fallback for desktop webcams that reject facingMode constraints
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          })
        } catch (fallbackErr) {
          const err = (fallbackErr ?? primaryErr) as { name?: string; message?: string }
          if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
            setStatus('denied')
            setErrorDetail(
              'Camera permission was blocked. Allow camera access in your browser bar, or use “Scan from Photo” below.',
            )
          } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
            setStatus('no-camera')
            setErrorDetail(
              'No camera detected on this device. Use “Scan from Photo” or type/beep a bin ID below.',
            )
          } else {
            setStatus('error')
            setErrorDetail(
              err?.message || 'Could not start camera. Try again or use “Scan from Photo” below.',
            )
          }
          return
        }
      }

      streamRef.current = stream
      const track = stream.getVideoTracks()[0]
      if (track && typeof track.getCapabilities === 'function') {
        try {
          const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean }
          setTorchSupported(Boolean(caps.torch))
        } catch {
          setTorchSupported(false)
        }
      }

      const video = videoRef.current
      if (video) {
        video.srcObject = stream
        try {
          await video.play()
        } catch {
          // iOS Safari playsInline autoPlay handles playback
        }
      }

      setStatus('live')
      startDecodeLoop()
    },
    [facingMode, startDecodeLoop],
  )

  useEffect(() => {
    if (autoStart) {
      void startCamera(facingMode)
    }
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current)
      }
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop()
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function handleFlipCamera() {
    const next = facingMode === 'environment' ? 'user' : 'environment'
    setFacingMode(next)
    if (status === 'live') {
      await startCamera(next)
    }
  }

  async function handleToggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track || !torchSupported) return
    const next = !torchOn
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      })
      setTorchOn(next)
    } catch {
      setTorchSupported(false)
    }
  }

  function handlePhotoQrDecode(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setErrorDetail(null)
    const img = new Image()
    const objectUrl = URL.createObjectURL(file)
    img.onload = () => {
      try {
        const maxDim = 1000
        const ratio = Math.min(1, maxDim / Math.max(img.width, img.height))
        const w = Math.max(1, Math.round(img.width * ratio))
        const h = Math.max(1, Math.round(img.height * ratio))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.drawImage(img, 0, 0, w, h)
        const data = ctx.getImageData(0, 0, w, h)
        const decoded = jsQR(data.data, w, h, { inversionAttempts: 'attemptBoth' })
        if (decoded?.data) {
          triggerDetection(decoded.data)
        } else {
          setErrorDetail('No QR code found in that photo. Try getting closer to the sticker.')
        }
      } finally {
        URL.revokeObjectURL(objectUrl)
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      setErrorDetail('Could not read that image file.')
    }
    img.src = objectUrl
  }

  return (
    <div className={`qr-camera-card${compact ? ' is-compact' : ''}${recentHit ? ' is-hit' : ''}`}>
      <div className="qr-camera-head">
        <div>
          <div className="qr-camera-title-row">
            <strong>{title}</strong>
            <span className={`qr-cam-badge state-${status}`}>
              {status === 'live'
                ? `Live · ${engineLabel}`
                : status === 'requesting'
                  ? 'Opening Camera…'
                  : status === 'denied'
                    ? 'Permission Needed'
                    : status === 'no-camera'
                      ? 'No Camera'
                      : status === 'unsupported'
                        ? 'HTTPS Needed'
                        : 'Camera Ready'}
            </span>
          </div>
          {!compact && <p className="qr-camera-sub">{subtitle}</p>}
        </div>

        <div className="qr-camera-head-actions">
          {status === 'live' ? (
            <>
              <button
                type="button"
                className="btn btn-outline-clean btn-sm"
                onClick={() => void handleFlipCamera()}
              >
                Flip Camera
              </button>
              {torchSupported && (
                <button
                  type="button"
                  className={`btn btn-outline-clean btn-sm${torchOn ? ' is-active-toggle' : ''}`}
                  onClick={() => void handleToggleTorch()}
                >
                  {torchOn ? 'Light On' : 'Light'}
                </button>
              )}
              <button
                type="button"
                className="btn btn-outline-clean btn-sm"
                onClick={() => setSoundEnabled((v) => !v)}
              >
                {soundEnabled ? 'Beep On' : 'Muted'}
              </button>
              <button
                type="button"
                className="btn btn-outline-clean btn-sm"
                onClick={stopCamera}
              >
                Stop
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={status === 'requesting'}
              onClick={() => void startCamera(facingMode)}
            >
              {status === 'requesting' ? 'Requesting Access…' : 'Start Live Camera'}
            </button>
          )}

          <label className="btn btn-outline-clean btn-sm qr-photo-fallback-btn">
            Scan from Photo
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handlePhotoQrDecode}
            />
          </label>

          {onClose && (
            <button
              type="button"
              className="btn btn-outline-clean btn-sm"
              onClick={() => {
                stopCamera()
                onClose()
              }}
            >
              Close
            </button>
          )}
        </div>
      </div>

      <div className="qr-viewfinder-stage" style={{ display: status === 'idle' ? 'none' : undefined }}>
        <div className={`qr-viewfinder${status === 'live' ? ' is-live' : ''}${recentHit ? ' is-hit' : ''}`}>
          <video
            ref={videoRef}
            className="qr-video-el"
            playsInline
            muted
            autoPlay
          />

          {status === 'live' ? (
            <div className="qr-reticle-overlay" aria-hidden="true">
              <div className="qr-reticle-box">
                <span className="qr-corner tl" />
                <span className="qr-corner tr" />
                <span className="qr-corner bl" />
                <span className="qr-corner br" />
                <span className="qr-laser-line" />
              </div>
              <div className="qr-hud-pill">
                {recentHit ? `Scanned ✓ ${recentHit}` : 'Hold sticker inside frame · scans automatically'}
              </div>
            </div>
          ) : (
            <div className="qr-idle-stage">
              <div className="qr-idle-reticle" aria-hidden="true">
                <span className="qr-corner tl" />
                <span className="qr-corner tr" />
                <span className="qr-corner bl" />
                <span className="qr-corner br" />
                <div className="qr-idle-icon">
                  <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 8V6a2 2 0 0 1 2-2h2M20 8V6a2 2 0 0 0-2-2h-2M4 16v2a2 2 0 0 0 2 2h2M20 16v2a2 2 0 0 1-2 2h-2" />
                    <rect x="8.5" y="8.5" width="7" height="7" rx="1.2" />
                  </svg>
                </div>
              </div>
              <strong>
                {status === 'requesting'
                  ? 'Allow camera access in your browser prompt…'
                  : status === 'denied'
                    ? 'Camera permission is currently blocked'
                    : status === 'no-camera'
                      ? 'No camera found on this device'
                      : 'Tap “Start Live Camera” to scan QR stickers'}
              </strong>
              <span>
                Portrait viewfinder for your phone’s rear camera, Mac webcam, or a snapped sticker photo.
              </span>
              {status !== 'requesting' && (
                <button
                  type="button"
                  className="btn btn-accent btn-sm"
                  style={{ marginTop: 6 }}
                  onClick={() => void startCamera(facingMode)}
                >
                  Enable Camera Viewfinder
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {errorDetail && (
        <p className="field-error" style={{ marginTop: 10 }}>
          {errorDetail}
        </p>
      )}
    </div>
  )
}
