import type { ArrangementPart, ArrangementPlan } from '../../shared/arrangement.js'
import { formatDuration, formatPace, slugifyFilename } from '../../shared/format.js'
import { MUSIC_OPTIONS } from '../../shared/music.js'
import { LAP_MODE_LABELS } from '../../shared/workout.js'

export type ReelFormat = 'square' | 'vertical'

export interface ReelExportOptions {
  runName: string
  runDate: string
  plan: ArrangementPlan
  wavBlob: Blob
  peaks: Float32Array
  format: ReelFormat
  maxSeconds: number | null
  signal: AbortSignal
  onProgress: (message: string) => void
}

export interface MediaExportResult {
  blob: Blob
  filename: string
  mimeType: string
}

const VIDEO_MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
] as const

const AUDIO_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/ogg;codecs=opus',
  'audio/mp4',
  'audio/webm',
] as const

function pickSupportedMime(candidates: readonly string[]): string {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('This browser does not support in-browser media recording.')
  }
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime
  }
  return ''
}

function extensionForMime(mime: string, fallback: string): string {
  if (mime.includes('mp4')) return 'mp4'
  if (mime.includes('ogg')) return 'ogg'
  if (mime.includes('webm')) return 'webm'
  return fallback
}

function findPartAt(plan: ArrangementPlan, sec: number): ArrangementPart {
  for (const part of plan.parts) {
    if (sec >= part.start && sec < part.start + part.duration) return part
  }
  return plan.parts[plan.parts.length - 1]
}

function drawRoundedRect(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2)
  g.beginPath()
  g.moveTo(x + radius, y)
  g.arcTo(x + w, y, x + w, y + h, radius)
  g.arcTo(x + w, y + h, x, y + h, radius)
  g.arcTo(x, y + h, x, y, radius)
  g.arcTo(x, y, x + w, y, radius)
  g.closePath()
}

function renderReelFrame(
  g: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: ReelExportOptions,
  elapsedSec: number,
  clipDuration: number,
): void {
  const { plan, peaks, runName, runDate } = options
  const part = findPartAt(plan, elapsedSec)
  const beatSec = 60 / Math.max(40, part.tempo)
  const beatPhase = ((elapsedSec - part.start) % beatSec) / beatSec
  const pulse = Math.pow(Math.max(0, 1 - beatPhase), 3)
  const isVertical = height > width
  const pad = Math.round(width * 0.08)

  // Background gradient
  const bg = g.createLinearGradient(0, 0, width, height)
  bg.addColorStop(0, '#171429')
  bg.addColorStop(0.6, '#231d42')
  bg.addColorStop(1, '#18142b')
  g.fillStyle = bg
  g.fillRect(0, 0, width, height)

  // Beat-reactive ambient glow
  const glow = g.createRadialGradient(
    width * 0.5,
    height * 0.36,
    20,
    width * 0.5,
    height * 0.36,
    width * (0.48 + 0.14 * pulse),
  )
  glow.addColorStop(0, `rgba(116, 82, 232, ${0.22 + 0.2 * pulse})`)
  glow.addColorStop(1, 'rgba(116, 82, 232, 0)')
  g.fillStyle = glow
  g.fillRect(0, 0, width, height)

  // Header branding
  g.fillStyle = '#c8c0eb'
  g.font = `700 ${Math.round(width * 0.028)}px -apple-system, BlinkMacSystemFont, sans-serif`
  g.fillText('STRIDE  ·  RUN SOUNDTRACK', pad, pad + 18)

  const genreLabel = MUSIC_OPTIONS.genre.choices[plan.genre]
  const moodLabel = MUSIC_OPTIONS.mood.choices[plan.mood]
  g.fillStyle = '#9b91c4'
  g.font = `500 ${Math.round(width * 0.024)}px -apple-system, BlinkMacSystemFont, sans-serif`
  g.fillText(`${runDate}  ·  ${genreLabel} · ${moodLabel}`, pad, pad + 56)

  // Run title
  g.fillStyle = '#ffffff'
  g.font = `800 ${Math.round(width * (isVertical ? 0.068 : 0.06))}px -apple-system, BlinkMacSystemFont, sans-serif`
  const titleText = runName.length > 26 ? `${runName.slice(0, 25)}…` : runName
  g.fillText(titleText, pad, pad + (isVertical ? 160 : 136))

  // Lap bars card
  const cardY = isVertical ? Math.round(height * 0.22) : Math.round(height * 0.24)
  const cardW = width - pad * 2
  const cardH = isVertical ? Math.round(height * 0.24) : Math.round(height * 0.28)
  drawRoundedRect(g, pad, cardY, cardW, cardH, 28)
  g.fillStyle = 'rgba(255, 255, 255, 0.06)'
  g.fill()

  const innerPad = 28
  const barAreaW = cardW - innerPad * 2
  const barAreaH = cardH - innerPad * 2 - 24
  const gap = Math.max(4, Math.min(12, Math.floor(barAreaW / Math.max(1, plan.parts.length * 6))))
  const barW = Math.max(
    8,
    (barAreaW - gap * (plan.parts.length - 1)) / Math.max(1, plan.parts.length),
  )

  plan.parts.forEach((p, idx) => {
    const x = pad + innerPad + idx * (barW + gap)
    const hrRatio = Math.min(1, Math.max(0.22, ((p.hr || 148) - 105) / 85))
    const isActive = p === part
    const h = barAreaH * hrRatio * (isActive ? 0.94 + 0.06 * pulse : 0.88)
    const y = cardY + innerPad + (barAreaH - h)

    drawRoundedRect(g, x, y, barW, h, 8)
    if (isActive) {
      const activeGrad = g.createLinearGradient(0, y, 0, y + h)
      activeGrad.addColorStop(0, '#ffbc83')
      activeGrad.addColorStop(0.45, '#fc7a7b')
      activeGrad.addColorStop(1, '#b17aff')
      g.fillStyle = activeGrad
    } else {
      g.fillStyle = 'rgba(182, 173, 224, 0.34)'
    }
    g.fill()
  })

  // Active telemetry grid
  const statsY = cardY + cardH + (isVertical ? 90 : 62)
  const kind = LAP_MODE_LABELS[part.mode] || 'Lap'
  const stats: readonly [string, string][] = [
    ['SECTION', `Lap ${part.i + 1} · ${kind}`],
    ['TEMPO', `${part.tempo} BPM`],
    ['PACE', formatPace(part.km, part.sec)],
    ['HEART RATE', part.hr ? `${part.hr} bpm` : '—'],
  ]

  const colW = cardW / 2
  stats.forEach(([label, value], index) => {
    const col = index % 2
    const row = Math.floor(index / 2)
    const x = pad + col * colW
    const y = statsY + row * (isVertical ? 140 : 96)

    g.fillStyle = '#9f96c7'
    g.font = `700 ${Math.round(width * 0.021)}px -apple-system, BlinkMacSystemFont, sans-serif`
    g.fillText(label, x, y)

    g.fillStyle = '#ffffff'
    g.font = `800 ${Math.round(width * (isVertical ? 0.048 : 0.042))}px -apple-system, BlinkMacSystemFont, sans-serif`
    g.fillText(value, x, y + (isVertical ? 54 : 44))
  })

  // Reactive waveform at bottom
  const waveY = height - pad - (isVertical ? 220 : 128)
  const waveH = isVertical ? 150 : 94
  const waveBars = 96
  const waveStep = cardW / waveBars
  const progress = Math.min(1, elapsedSec / Math.max(0.01, plan.duration))

  for (let i = 0; i < waveBars; i++) {
    const peakIndex = Math.min(peaks.length - 1, Math.floor((i / waveBars) * peaks.length))
    const played = i / waveBars <= progress
    const amp = peaks[peakIndex] * (played ? 0.92 + 0.14 * pulse : 0.85)
    const h = Math.max(6, amp * waveH)
    const x = pad + i * waveStep
    const y = waveY + (waveH - h) / 2
    g.fillStyle = played ? '#ff9f7c' : 'rgba(202, 194, 238, 0.25)'
    g.fillRect(x, y, Math.max(2, waveStep - 3), h)
  }

  // Footer timecode
  g.fillStyle = '#b9b1dc'
  g.font = `600 ${Math.round(width * 0.023)}px -apple-system, BlinkMacSystemFont, sans-serif`
  g.fillText(
    `${formatDuration(elapsedSec)} / ${formatDuration(clipDuration)}`,
    pad,
    height - pad + 6,
  )
}

export async function exportRunReel(options: ReelExportOptions): Promise<MediaExportResult> {
  const mimeType = pickSupportedMime(VIDEO_MIME_CANDIDATES)
  const width = 1080
  const height = options.format === 'vertical' ? 1920 : 1080
  const clipDuration = Math.min(options.plan.duration, options.maxSeconds ?? options.plan.duration)

  options.onProgress('Preparing audio and canvas…')

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context2d = canvas.getContext('2d')
  if (!context2d) throw new Error('Canvas 2D context unavailable.')

  const audioCtx = new AudioContext()
  const arrayBuffer = await options.wavBlob.arrayBuffer()
  const decoded = await audioCtx.decodeAudioData(arrayBuffer)
  const destination = audioCtx.createMediaStreamDestination()
  const source = audioCtx.createBufferSource()
  source.buffer = decoded
  source.connect(destination)

  const canvasStream = canvas.captureStream(30)
  const combined = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...destination.stream.getAudioTracks(),
  ])

  const chunks: BlobPart[] = []
  const recorder = mimeType
    ? new MediaRecorder(combined, { mimeType, videoBitsPerSecond: 4_500_000 })
    : new MediaRecorder(combined)

  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }

  return new Promise<MediaExportResult>((resolve, reject) => {
    let rafHandle: number | null = null
    let finished = false

    const cleanup = () => {
      if (rafHandle !== null) cancelAnimationFrame(rafHandle)
      try {
        source.stop()
      } catch {
        // Already stopped
      }
      for (const track of combined.getTracks()) track.stop()
      void audioCtx.close()
    }

    const abortHandler = () => {
      if (finished) return
      finished = true
      if (recorder.state !== 'inactive') recorder.stop()
      cleanup()
      reject(new Error('Run Reel export cancelled.'))
    }
    options.signal.addEventListener('abort', abortHandler, { once: true })

    recorder.onerror = () => {
      if (finished) return
      finished = true
      cleanup()
      reject(new Error('Could not record Run Reel in this browser.'))
    }

    recorder.onstop = () => {
      options.signal.removeEventListener('abort', abortHandler)
      if (finished) return
      finished = true
      cleanup()
      const finalMime = recorder.mimeType || mimeType || 'video/webm'
      const ext = extensionForMime(finalMime, 'webm')
      const blob = new Blob(chunks, { type: finalMime })
      resolve({
        blob,
        mimeType: finalMime,
        filename: slugifyFilename(options.runName, `reel-${options.format}`, ext),
      })
    }

    const startWallTime = performance.now()
    renderReelFrame(context2d, width, height, options, 0, clipDuration)
    recorder.start(250)
    source.start(0, 0, clipDuration)

    const drawLoop = () => {
      if (finished) return
      const elapsedSec = (performance.now() - startWallTime) / 1000
      if (elapsedSec >= clipDuration) {
        renderReelFrame(context2d, width, height, options, clipDuration, clipDuration)
        if (recorder.state !== 'inactive') recorder.stop()
        return
      }
      renderReelFrame(context2d, width, height, options, elapsedSec, clipDuration)
      options.onProgress(
        `Recording Run Reel… ${Math.min(Math.ceil(elapsedSec), Math.ceil(clipDuration))} / ${Math.ceil(clipDuration)}s`,
      )
      rafHandle = requestAnimationFrame(drawLoop)
    }

    rafHandle = requestAnimationFrame(drawLoop)
  })
}

export async function exportCompressedAudio(
  wavBlob: Blob,
  runName: string,
  genreLabel: string,
  durationSec: number,
  signal: AbortSignal,
  onProgress: (message: string) => void,
): Promise<MediaExportResult> {
  const mimeType = pickSupportedMime(AUDIO_MIME_CANDIDATES)
  onProgress('Encoding compressed audio…')

  const audioCtx = new AudioContext()
  const decoded = await audioCtx.decodeAudioData(await wavBlob.arrayBuffer())
  const destination = audioCtx.createMediaStreamDestination()
  const source = audioCtx.createBufferSource()
  source.buffer = decoded
  source.connect(destination)

  const chunks: BlobPart[] = []
  const recorder = mimeType
    ? new MediaRecorder(destination.stream, { mimeType, audioBitsPerSecond: 160_000 })
    : new MediaRecorder(destination.stream)

  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }

  return new Promise<MediaExportResult>((resolve, reject) => {
    let timer: ReturnType<typeof setInterval> | null = null
    let finished = false

    const cleanup = () => {
      if (timer) clearInterval(timer)
      try {
        source.stop()
      } catch {
        // Already stopped
      }
      for (const track of destination.stream.getTracks()) track.stop()
      void audioCtx.close()
    }

    const abortHandler = () => {
      if (finished) return
      finished = true
      if (recorder.state !== 'inactive') recorder.stop()
      cleanup()
      reject(new Error('Audio export cancelled.'))
    }
    signal.addEventListener('abort', abortHandler, { once: true })

    recorder.onerror = () => {
      if (finished) return
      finished = true
      cleanup()
      reject(new Error('Could not encode compressed audio in this browser.'))
    }

    recorder.onstop = () => {
      signal.removeEventListener('abort', abortHandler)
      if (finished) return
      finished = true
      cleanup()
      const finalMime = recorder.mimeType || mimeType || 'audio/webm'
      const ext = extensionForMime(finalMime, 'webm')
      resolve({
        blob: new Blob(chunks, { type: finalMime }),
        mimeType: finalMime,
        filename: slugifyFilename(runName, genreLabel, ext),
      })
    }

    const startedAt = performance.now()
    recorder.start(250)
    source.onended = () => {
      if (!finished && recorder.state !== 'inactive') recorder.stop()
    }
    source.start(0)

    timer = setInterval(() => {
      const elapsed = Math.min(
        Math.ceil((performance.now() - startedAt) / 1000),
        Math.ceil(durationSec),
      )
      onProgress(`Encoding compressed audio… ${elapsed} / ${Math.ceil(durationSec)}s`)
    }, 500)
  })
}
