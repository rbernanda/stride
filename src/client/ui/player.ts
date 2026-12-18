import type { ArrangementPart, ArrangementPlan } from '../../shared/arrangement.js'
import { formatDuration, formatPace, slugifyFilename } from '../../shared/format.js'
import { MUSIC_OPTIONS } from '../../shared/music.js'
import { LAP_MODE, LAP_MODE_LABELS } from '../../shared/workout.js'
import { createButton, getElement, setNotice } from './dom.js'
import { setPlayingLapIndex } from './lap-selector.js'

export interface RenderedTrackContext {
  runName: string
  runDate: string
  plan: ArrangementPlan
  wavBlobUrl: string
  wavBlob: Blob
  peaks: Float32Array
}

let activeContext: RenderedTrackContext | null = null
let rafId: number | null = null
let isScrubbing = false
let pointerHandlersBound = false

export function getActiveTrackContext(): RenderedTrackContext | null {
  return activeContext
}

function findPartAtTime(plan: ArrangementPlan, currentTime: number): ArrangementPart | null {
  for (const part of plan.parts) {
    if (currentTime >= part.start && currentTime < part.start + part.duration) {
      return part
    }
  }
  return plan.parts[plan.parts.length - 1] ?? null
}

function modeBarColor(mode: number, played: boolean): string {
  if (!played) return 'rgba(98, 64, 214, 0.28)'
  switch (mode) {
    case LAP_MODE.work:
      return '#6240d6'
    case LAP_MODE.recovery:
      return '#7c8ce0'
    case LAP_MODE.warmUp:
      return '#e0915a'
    case LAP_MODE.coolDown:
      return '#52a39e'
    default:
      return '#6240d6'
  }
}

function drawWaveform(currentTime: number): void {
  const ctx = activeContext
  if (!ctx) return
  const canvas = getElement('waveform')
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const cssWidth = Math.max(240, canvas.clientWidth || 600)
  const cssHeight = 76
  const targetWidth = Math.round(cssWidth * dpr)
  const targetHeight = Math.round(cssHeight * dpr)
  if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
    canvas.width = targetWidth
    canvas.height = targetHeight
  }

  const g = canvas.getContext('2d')
  if (!g) return

  g.save()
  g.scale(dpr, dpr)
  g.clearRect(0, 0, cssWidth, cssHeight)

  const duration = Math.max(0.01, ctx.plan.duration)
  const progress = Math.min(1, Math.max(0, currentTime / duration))
  const peaks = ctx.peaks
  const count = peaks.length
  const step = cssWidth / count
  const barWidth = Math.max(1.5, step - 1)
  const midY = cssHeight / 2

  // Draw lap section dividers
  g.strokeStyle = 'rgba(33, 29, 56, 0.14)'
  g.lineWidth = 1
  for (let i = 1; i < ctx.plan.parts.length; i++) {
    const x = (ctx.plan.parts[i].start / duration) * cssWidth
    g.beginPath()
    g.moveTo(x, 4)
    g.lineTo(x, cssHeight - 4)
    g.stroke()
  }

  // Draw waveform bars colored by lap mode and playback progress
  for (let i = 0; i < count; i++) {
    const barTime = ((i + 0.5) / count) * duration
    const part = findPartAtTime(ctx.plan, barTime)
    const played = i / count <= progress
    const h = Math.max(4, peaks[i] * (cssHeight - 16))
    g.fillStyle = modeBarColor(part?.mode ?? LAP_MODE.unclassified, played)
    g.fillRect(i * step, midY - h / 2, barWidth, h)
  }

  // Draw live playhead line
  const playX = progress * cssWidth
  g.fillStyle = '#211d38'
  g.fillRect(Math.max(0, Math.min(cssWidth - 2, playX - 1)), 0, 2, cssHeight)
  g.restore()
}

function updateLiveTelemetry(): void {
  const ctx = activeContext
  if (!ctx) return
  const audio = getElement('audio')
  const now = audio.currentTime || 0
  const part = findPartAtTime(ctx.plan, now)

  drawWaveform(now)

  const jumpButtons = getElement('jump').children
  const activePartIdx = part ? ctx.plan.parts.indexOf(part) : -1
  for (let i = 0; i < jumpButtons.length; i++) {
    if (i === activePartIdx && !audio.paused) {
      jumpButtons[i].setAttribute('aria-current', 'true')
    } else {
      jumpButtons[i].removeAttribute('aria-current')
    }
  }

  setPlayingLapIndex(!audio.paused && part ? part.i : null)

  const hud = getElement('nowPlaying')
  if (!part) {
    hud.textContent = ''
    return
  }

  const kind = LAP_MODE_LABELS[part.mode] || 'Lap'
  const pace = formatPace(part.km, part.sec)
  const hrText = part.hr ? ` · ${part.hr} bpm HR` : ''
  const stateLabel = audio.paused ? 'Ready' : 'Playing'
  hud.textContent = `${stateLabel} · ${formatDuration(now)} / ${formatDuration(ctx.plan.duration)} · Lap ${part.i + 1} (${kind}) · ${part.tempo} BPM · ${pace}${hrText}`
}

function stopSyncLoop(): void {
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
}

function startSyncLoop(): void {
  stopSyncLoop()
  const tick = () => {
    if (!activeContext) return
    const audio = getElement('audio')
    updateLiveTelemetry()
    if (!audio.paused && !audio.ended) {
      rafId = requestAnimationFrame(tick)
    } else {
      rafId = null
    }
  }
  rafId = requestAnimationFrame(tick)
}

function seekCanvasFromClientX(clientX: number): void {
  const ctx = activeContext
  if (!ctx) return
  const canvas = getElement('waveform')
  const rect = canvas.getBoundingClientRect()
  if (rect.width <= 0) return
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
  const audio = getElement('audio')
  audio.currentTime = ratio * ctx.plan.duration
  updateLiveTelemetry()
}

function bindWaveformInteractions(): void {
  if (pointerHandlersBound) return
  pointerHandlersBound = true

  const canvas = getElement('waveform')
  canvas.addEventListener('pointerdown', (event) => {
    isScrubbing = true
    canvas.setPointerCapture(event.pointerId)
    seekCanvasFromClientX(event.clientX)
  })
  canvas.addEventListener('pointermove', (event) => {
    if (!isScrubbing) return
    seekCanvasFromClientX(event.clientX)
  })
  canvas.addEventListener('pointerup', () => {
    isScrubbing = false
  })
  canvas.addEventListener('pointercancel', () => {
    isScrubbing = false
  })

  const audio = getElement('audio')
  audio.addEventListener('play', startSyncLoop)
  audio.addEventListener('pause', () => {
    stopSyncLoop()
    updateLiveTelemetry()
  })
  audio.addEventListener('ended', () => {
    stopSyncLoop()
    updateLiveTelemetry()
  })
  audio.addEventListener('seeked', updateLiveTelemetry)
  audio.addEventListener('timeupdate', updateLiveTelemetry)
}

export function jumpRelativeLap(delta: -1 | 1): void {
  const ctx = activeContext
  if (!ctx || !ctx.plan.parts.length) return
  const audio = getElement('audio')
  const current = findPartAtTime(ctx.plan, audio.currentTime)
  const index = current ? ctx.plan.parts.indexOf(current) : 0
  const nextIndex = Math.max(0, Math.min(ctx.plan.parts.length - 1, index + delta))
  audio.currentTime = ctx.plan.parts[nextIndex].start
  updateLiveTelemetry()
}

export function resetPlayerUi(): void {
  stopSyncLoop()
  activeContext = null
  setPlayingLapIndex(null)
  getElement('progress').textContent = ''
  getElement('nowPlaying').textContent = ''
  getElement('reelStatus').textContent = ''
  const audio = getElement('audio')
  audio.pause()
  audio.removeAttribute('src')
  audio.load()
  getElement('download').removeAttribute('href')
  getElement('player').hidden = true
}

export function showRenderedTrack(context: RenderedTrackContext): void {
  bindWaveformInteractions()
  activeContext = context

  const { runName, plan, wavBlobUrl } = context
  const audio = getElement('audio')
  const download = getElement('download')
  const jumpContainer = getElement('jump')
  const genreLabel = MUSIC_OPTIONS.genre.choices[plan.genre]

  audio.src = wavBlobUrl
  download.href = wavBlobUrl
  download.download = slugifyFilename(runName, genreLabel, 'wav')
  getElement('track').textContent =
    `${runName} · ${genreLabel} · ${MUSIC_OPTIONS.mood.choices[plan.mood]}`

  jumpContainer.replaceChildren()
  plan.parts.forEach((part) => {
    const kind = LAP_MODE_LABELS[part.mode]
    const label = kind
      ? `Lap ${part.i + 1} · ${kind} · ${part.tempo}`
      : `Lap ${part.i + 1} · ${part.tempo}`
    jumpContainer.append(
      createButton(label, () => {
        audio.currentTime = part.start
        updateLiveTelemetry()
        void audio.play().catch((error: unknown) => {
          if (!(error instanceof DOMException && error.name === 'AbortError')) {
            setNotice('Playback failed. Use the audio controls to retry.')
          }
        })
      }),
    )
  })

  const player = getElement('player')
  player.hidden = false
  getElement('generate').disabled = false
  getElement('reelStatus').textContent = ''
  getElement('progress').textContent =
    'Ready. Click the waveform or a lap below, download WAV, or export a Run Reel.'

  updateLiveTelemetry()
  player.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}
