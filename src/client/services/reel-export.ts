import type { ArrangementPart, ArrangementPlan } from '../../shared/arrangement.js'
import {
  formatDuration,
  formatPace,
  slugifyFilename,
  type DistanceUnit,
} from '../../shared/format.js'
import { MUSIC_OPTIONS } from '../../shared/music.js'
import { LAP_MODE, LAP_MODE_LABELS } from '../../shared/workout.js'
import type { ChartMetric } from '../state/store.js'

export type ReelFormat = 'square' | 'vertical'
export type ReelAnchor = 'peak' | 'playhead' | 'start'
export type ReelTheme = 'dark' | 'light'

export interface ReelWindow {
  startSec: number
  durationSec: number
}

export interface ReelExportOptions {
  runName: string
  runDate: string
  plan: ArrangementPlan
  wavBlob: Blob
  peaks: Float32Array
  format: ReelFormat
  maxSeconds: number | null
  anchor?: ReelAnchor
  playheadSec?: number
  theme?: ReelTheme
  metric?: ChartMetric
  unit?: DistanceUnit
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

interface ReelPalette {
  bg: string
  panel: string
  panelBorder: string
  ink: string
  muted: string
  accent: string
  waveUnplayed: string
  work: string
  warmUp: string
  recovery: string
  coolDown: string
  inactiveAlpha: number
}

const REEL_PALETTES: Record<ReelTheme, ReelPalette> = {
  dark: {
    bg: '#121110',
    panel: '#1B1A18',
    panelBorder: '#2F2D29',
    ink: '#FAF7F0',
    muted: '#A8A298',
    accent: '#E85A34',
    waveUnplayed: 'rgba(181, 175, 164, 0.28)',
    work: '#E85A34',
    warmUp: '#DFA036',
    recovery: '#44B5AE',
    coolDown: '#8C9AA8',
    inactiveAlpha: 0.42,
  },
  light: {
    bg: '#F4F0E8',
    panel: '#FCFBF8',
    panelBorder: '#DDD7CB',
    ink: '#171614',
    muted: '#59554E',
    accent: '#B83716',
    waveUnplayed: 'rgba(90, 84, 76, 0.26)',
    work: '#C9431F',
    warmUp: '#C8881E',
    recovery: '#2B938D',
    coolDown: '#6B7A8A',
    inactiveAlpha: 0.36,
  },
}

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

function scorePartForHighlight(part: ArrangementPart): number {
  const modeBonus =
    part.mode === LAP_MODE.work
      ? 1000
      : part.mode === LAP_MODE.unclassified
        ? 400
        : part.mode === LAP_MODE.warmUp
          ? 200
          : 0
  const hrScore = part.hr ? part.hr * 2 : 0
  const paceScore = part.paceSecPerKm && part.paceSecPerKm > 0 ? 30_000 / part.paceSecPerKm : 0
  const powerScore = part.power ? part.power * 0.5 : 0
  return modeBonus + hrScore + paceScore + powerScore + part.tempo * 0.25
}

/**
 * Selects the start time and clip duration for a Run Reel based on the chosen
 * highlight anchor (`peak` work effort, current `playhead`, or `start` at 0:00).
 */
export function computeReelWindow(
  plan: ArrangementPlan,
  maxSeconds: number | null,
  anchor: ReelAnchor = 'peak',
  playheadSec = 0,
): ReelWindow {
  const totalDuration = Math.max(0.1, plan.duration)
  if (maxSeconds === null || maxSeconds >= totalDuration) {
    return { startSec: 0, durationSec: totalDuration }
  }

  const durationSec = Math.max(1, Math.min(totalDuration, maxSeconds))
  const maxStart = Math.max(0, totalDuration - durationSec)

  if (anchor === 'start' || !plan.parts.length) {
    return { startSec: 0, durationSec }
  }

  if (anchor === 'playhead') {
    const clamped = Math.min(maxStart, Math.max(0, Number.isFinite(playheadSec) ? playheadSec : 0))
    return { startSec: clamped, durationSec }
  }

  let bestPart = plan.parts[0]
  let bestScore = -Infinity
  for (const part of plan.parts) {
    const score = scorePartForHighlight(part)
    if (score > bestScore) {
      bestScore = score
      bestPart = part
    }
  }

  const startSec = Math.min(maxStart, Math.max(0, bestPart.start))
  return { startSec, durationSec }
}

function findPartAt(plan: ArrangementPlan, sec: number): ArrangementPart {
  for (const part of plan.parts) {
    if (sec >= part.start && sec < part.start + part.duration) return part
  }
  return plan.parts[plan.parts.length - 1]
}

function computeReelBarRatio(part: ArrangementPart, metric: ChartMetric): number {
  switch (metric) {
    case 'pace': {
      if (!part.paceSecPerKm || part.paceSecPerKm <= 0) return 0.35
      return Math.min(1, Math.max(0.22, (460 - part.paceSecPerKm) / 280))
    }
    case 'cadence':
      return Math.min(1, Math.max(0.22, ((part.spm || 160) - 125) / 75))
    case 'power':
      return Math.min(1, Math.max(0.22, ((part.power || 150) - 70) / 230))
    default:
      return Math.min(1, Math.max(0.22, ((part.hr || 148) - 105) / 85))
  }
}

function colorForMode(mode: number, palette: ReelPalette): string {
  switch (mode) {
    case LAP_MODE.warmUp:
      return palette.warmUp
    case LAP_MODE.recovery:
      return palette.recovery
    case LAP_MODE.coolDown:
      return palette.coolDown
    default:
      return palette.work
  }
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
  window: ReelWindow,
): void {
  const { plan, peaks, runName, runDate } = options
  const palette = REEL_PALETTES[options.theme ?? 'dark']
  const metric = options.metric ?? 'hr'
  const unit = options.unit ?? 'km'
  const songTime = Math.min(plan.duration, window.startSec + elapsedSec)
  const part = findPartAt(plan, songTime)
  const beatSec = 60 / Math.max(40, part.tempo)
  const beatPhase = (Math.max(0, songTime - part.start) % beatSec) / beatSec
  const pulse = Math.pow(Math.max(0, 1 - beatPhase), 3)
  const isVertical = height > width
  const pad = Math.round(width * 0.08)

  // Matte ground
  g.fillStyle = palette.bg
  g.fillRect(0, 0, width, height)

  // Top vermilion track-lane accent rule
  g.fillStyle = palette.accent
  g.fillRect(0, 0, width, 10)

  // Header branding
  g.fillStyle = palette.accent
  g.font = `700 ${Math.round(width * 0.026)}px 'Avenir Next', 'Helvetica Neue', sans-serif`
  g.fillText('STRIDE  ·  RUN SOUNDTRACK', pad, pad + 20)

  const genreLabel = MUSIC_OPTIONS.genre.choices[plan.genre]
  const moodLabel = MUSIC_OPTIONS.mood.choices[plan.mood]
  g.fillStyle = palette.muted
  g.font = `500 ${Math.round(width * 0.023)}px 'Avenir Next', 'Helvetica Neue', sans-serif`
  g.fillText(`${runDate}  ·  ${genreLabel} · ${moodLabel}`, pad, pad + 56)

  // Run title
  g.fillStyle = palette.ink
  g.font = `800 ${Math.round(width * (isVertical ? 0.068 : 0.06))}px 'Avenir Next', 'Helvetica Neue', sans-serif`
  const titleText = runName.length > 26 ? `${runName.slice(0, 25)}…` : runName
  g.fillText(titleText, pad, pad + (isVertical ? 160 : 136))

  // Lap bars stage
  const cardY = isVertical ? Math.round(height * 0.22) : Math.round(height * 0.24)
  const cardW = width - pad * 2
  const cardH = isVertical ? Math.round(height * 0.24) : Math.round(height * 0.28)
  drawRoundedRect(g, pad, cardY, cardW, cardH, 16)
  g.fillStyle = palette.panel
  g.fill()
  g.strokeStyle = palette.panelBorder
  g.lineWidth = 2
  g.stroke()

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
    const ratio = computeReelBarRatio(p, metric)
    const isActive = p === part
    const h = barAreaH * ratio * (isActive ? 0.94 + 0.06 * pulse : 0.88)
    const y = cardY + innerPad + (barAreaH - h)

    g.save()
    g.globalAlpha = isActive ? 1 : palette.inactiveAlpha
    drawRoundedRect(g, x, y, barW, h, 4)
    g.fillStyle = colorForMode(p.mode, palette)
    g.fill()
    if (isActive) {
      g.strokeStyle = palette.ink
      g.lineWidth = 2
      g.stroke()
    }
    g.restore()
  })

  // Active telemetry grid
  const statsY = cardY + cardH + (isVertical ? 90 : 62)
  const kind = LAP_MODE_LABELS[part.mode] || 'Lap'
  const rawPace = formatPace(part.km, part.sec, unit)
  const stats: readonly [string, string][] = [
    ['SECTION', `Lap ${part.i + 1} · ${kind}`],
    ['TEMPO', `${part.tempo} BPM`],
    ['PACE', rawPace === '—' ? '--' : rawPace],
    ['HEART RATE', part.hr ? `${part.hr} bpm` : '--'],
  ]

  const colW = cardW / 2
  stats.forEach(([label, value], index) => {
    const col = index % 2
    const row = Math.floor(index / 2)
    const x = pad + col * colW
    const y = statsY + row * (isVertical ? 140 : 96)

    g.fillStyle = palette.muted
    g.font = `700 ${Math.round(width * 0.021)}px ui-monospace, Menlo, monospace`
    g.fillText(label, x, y)

    g.fillStyle = palette.ink
    g.font = `800 ${Math.round(width * (isVertical ? 0.048 : 0.042))}px 'Avenir Next', 'Helvetica Neue', sans-serif`
    g.fillText(value, x, y + (isVertical ? 54 : 44))
  })

  // Reactive waveform at bottom (scoped to the clip window)
  const waveY = height - pad - (isVertical ? 220 : 128)
  const waveH = isVertical ? 150 : 94
  const waveBars = 96
  const waveStep = cardW / waveBars
  const clipProgress = Math.min(1, elapsedSec / Math.max(0.01, window.durationSec))

  for (let i = 0; i < waveBars; i++) {
    const barSongTime = window.startSec + ((i + 0.5) / waveBars) * window.durationSec
    const peakIndex = Math.min(
      peaks.length - 1,
      Math.max(0, Math.floor((barSongTime / Math.max(0.01, plan.duration)) * peaks.length)),
    )
    const barPart = findPartAt(plan, barSongTime)
    const played = i / waveBars <= clipProgress
    const amp = peaks[peakIndex] * (played ? 0.92 + 0.14 * pulse : 0.85)
    const h = Math.max(6, amp * waveH)
    const x = pad + i * waveStep
    const y = waveY + (waveH - h) / 2
    g.fillStyle = played ? colorForMode(barPart.mode, palette) : palette.waveUnplayed
    g.fillRect(x, y, Math.max(2, waveStep - 3), h)
  }

  // Footer timecode
  g.fillStyle = palette.muted
  g.font = `600 ${Math.round(width * 0.023)}px ui-monospace, Menlo, monospace`
  g.fillText(
    `${formatDuration(elapsedSec)} / ${formatDuration(window.durationSec)}`,
    pad,
    height - pad + 6,
  )
}

export async function exportRunReel(options: ReelExportOptions): Promise<MediaExportResult> {
  const mimeType = pickSupportedMime(VIDEO_MIME_CANDIDATES)
  const width = 1080
  const height = options.format === 'vertical' ? 1920 : 1080
  const window = computeReelWindow(
    options.plan,
    options.maxSeconds,
    options.anchor ?? 'peak',
    options.playheadSec ?? 0,
  )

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
  const gainNode = audioCtx.createGain()
  source.buffer = decoded
  source.connect(gainNode)
  gainNode.connect(destination)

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

    // Apply subtle fade-in/out when clipping mid-track
    const ctxNow = audioCtx.currentTime
    const fadeInSec = window.startSec > 0.05 ? Math.min(0.25, window.durationSec * 0.15) : 0
    const fadeOutSec =
      window.startSec + window.durationSec < options.plan.duration - 0.1
        ? Math.min(0.45, window.durationSec * 0.2)
        : 0

    if (fadeInSec > 0) {
      gainNode.gain.setValueAtTime(0, ctxNow)
      gainNode.gain.linearRampToValueAtTime(1, ctxNow + fadeInSec)
    } else {
      gainNode.gain.setValueAtTime(1, ctxNow)
    }
    if (fadeOutSec > 0) {
      gainNode.gain.setValueAtTime(1, ctxNow + window.durationSec - fadeOutSec)
      gainNode.gain.linearRampToValueAtTime(0, ctxNow + window.durationSec)
    }

    const startWallTime = performance.now()
    renderReelFrame(context2d, width, height, options, 0, window)
    recorder.start(250)
    source.start(ctxNow, window.startSec, window.durationSec)

    const drawLoop = () => {
      if (finished) return
      const elapsedSec = (performance.now() - startWallTime) / 1000
      if (elapsedSec >= window.durationSec) {
        renderReelFrame(context2d, width, height, options, window.durationSec, window)
        if (recorder.state !== 'inactive') recorder.stop()
        return
      }
      renderReelFrame(context2d, width, height, options, elapsedSec, window)
      options.onProgress(
        `Recording Run Reel… ${Math.min(Math.ceil(elapsedSec), Math.ceil(window.durationSec))} / ${Math.ceil(window.durationSec)}s`,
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
