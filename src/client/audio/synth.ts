export const SAMPLE_RATE = 32_000
export const TAU = 2 * Math.PI

const DEFAULT_PRNG_SEED = 37_447
const FADE_OUT_SAMPLES = 180
const CHOP_SAMPLE_LENGTH = 11_200
const CHOP_FORMANTS_HZ = [730, 300, 530, 400, 600, 350] as const

export type SampleGenerator = (timeSec: number, progress: number, sampleIndex: number) => number

export type RandomFn = () => number

export type BassStyle = 'sub808' | 'reese' | 'house' | 'analog' | 'warm'

export type SynthTimbre = 'pad' | 'pluck' | 'stab' | 'sawArp' | 'shimmer'

export interface StereoCanvas {
  left: Float32Array
  right: Float32Array
  sampleRate: number
  rand: RandomFn
}

export function createPrng(initialSeed = DEFAULT_PRNG_SEED): RandomFn {
  let seed = initialSeed
  return () => (seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0) / 2_147_483_648 - 1
}

export function midiToHz(midiNote: number): number {
  return 440 * 2 ** ((midiNote - 69) / 12)
}

function sawWave(phaseRadians: number): number {
  const cycle = phaseRadians / TAU
  return 2 * (cycle - Math.floor(cycle + 0.5))
}

function lowPassAlpha(cutoffHz: number, sampleRate: number): number {
  const clamped = Math.max(80, Math.min(sampleRate * 0.45, cutoffHz))
  const omega = (TAU * clamped) / sampleRate
  return omega / (1 + omega)
}

/**
 * Synthesizes short vowel-like formant tones from harmonics, without recorded speech.
 */
export function synthesizeVocalChops(): Int16Array[] {
  return CHOP_FORMANTS_HZ.map((formant, index) =>
    Int16Array.from({ length: CHOP_SAMPLE_LENGTH }, (_, sampleIndex) => {
      const timeSec = sampleIndex / SAMPLE_RATE
      const fundamental = 140 + index * 12
      const phase = TAU * (fundamental * timeSec - 30 * timeSec * timeSec)
      let amplitude = 0

      for (let harmonic = 1; harmonic <= 18; harmonic++) {
        const harmonicHz = harmonic * fundamental
        const primaryFormant = Math.exp(-(((harmonicHz - formant) / 170) ** 2))
        const secondaryFormant = 0.45 * Math.exp(-(((harmonicHz - 1300 - 160 * index) / 240) ** 2))
        amplitude += Math.sin(phase * harmonic) * (primaryFormant + secondaryFormant)
      }

      return 6500 * amplitude * Math.min(timeSec * 80, 1) * Math.exp(-8 * timeSec)
    }),
  )
}

/**
 * Trims silence from raw PCM vocal samples and applies soft-clipping normalization.
 */
export function normalizeVoiceSamples(voices: Int16Array[]): Float32Array[] {
  return voices.map((sample) => {
    let start = 0
    let end = sample.length - 1
    let peak = 0
    for (const value of sample) peak = Math.max(peak, Math.abs(value))
    if (peak <= 0) return new Float32Array(0)
    while (start < end && Math.abs(sample[start]) < peak * 0.025) start++
    while (end > start && Math.abs(sample[end]) < peak * 0.025) end--
    return Float32Array.from(sample.slice(Math.max(0, start - 250), end + 130), (value) =>
      Math.tanh((2.7 * value) / peak),
    )
  })
}

export function mixSound(
  canvas: StereoCanvas,
  startSec: number,
  durationSec: number,
  pan: number,
  generate: SampleGenerator,
): void {
  if (!(durationSec > 0)) return
  const { left, right, sampleRate } = canvas
  const startIndex = Math.max(0, Math.round(startSec * sampleRate))
  const frameCount = Math.min(left.length - startIndex, Math.floor(durationSec * sampleRate))
  if (frameCount <= 0) return

  const clampedPan = Math.max(-1, Math.min(1, pan))
  const leftGain = 1 - clampedPan
  const rightGain = 1 + clampedPan

  for (let k = 0; k < frameCount; k++) {
    const sample =
      generate(k / sampleRate, k / frameCount, k) * Math.min(1, (frameCount - k) / FADE_OUT_SAMPLES)
    left[startIndex + k] += sample * leftGain
    right[startIndex + k] += sample * rightGain
  }
}

export function playKick(
  canvas: StereoCanvas,
  startSec: number,
  velocity: number,
  pitchHz = 49,
  decayRate = 12,
): void {
  mixSound(canvas, startSec, 0.42, 0, (t) => {
    const body =
      0.86 *
      Math.sin(TAU * (pitchHz * t + 2.9 * (1 - Math.exp(-46 * t)))) *
      Math.exp(-decayRate * t)
    const click = 0.16 * canvas.rand() * Math.exp(-260 * t)
    return velocity * (body + click)
  })
}

export function playClap(canvas: StereoCanvas, startSec: number, velocity: number): void {
  for (const delay of [0, 0.013, 0.025]) {
    mixSound(canvas, startSec + delay, 0.21, delay * 14 - 0.15, (t) => {
      const layerGain = delay ? 0.12 : 0.31
      return (
        velocity * layerGain * (canvas.rand() + 0.45 * Math.sin(TAU * 185 * t)) * Math.exp(-21 * t)
      )
    })
  }
}

export function playSnare(
  canvas: StereoCanvas,
  startSec: number,
  velocity: number,
  gated = false,
): void {
  let lp = 0
  const alpha = lowPassAlpha(gated ? 4200 : 5800, canvas.sampleRate)
  const duration = gated ? 0.3 : 0.2
  mixSound(canvas, startSec, duration, 0, (t) => {
    const noise = canvas.rand()
    lp += alpha * (noise - lp)
    const body = Math.sin(TAU * (195 * t - 26 * t * t)) * Math.exp(-26 * t)
    const snareEnv = gated ? Math.min(1, t * 220) * Math.exp(-9 * t) : Math.exp(-22 * t)
    return velocity * (0.48 * body + 0.38 * (noise - 0.35 * lp) * snareEnv)
  })
}

export function playHiHat(
  canvas: StereoCanvas,
  startSec: number,
  velocity: number,
  pan: number,
  decaySec = 0.021,
): void {
  let previous = 0
  mixSound(canvas, startSec, 0.19, pan, (t) => {
    const noise = canvas.rand()
    const highPassed = noise - previous
    previous = noise
    return velocity * highPassed * Math.exp(-t / decaySec)
  })
}

export function playSynthNote(
  canvas: StereoCanvas,
  startSec: number,
  midiNote: number,
  durationSec: number,
  velocity: number,
  pan: number,
  timbre: SynthTimbre = 'pluck',
  brightness = 0.8,
): void {
  const freqHz = midiToHz(midiNote)
  const angularFreq = TAU * freqHz
  let filterState = 0

  mixSound(canvas, startSec, durationSec, pan, (t, progress) => {
    const phase = angularFreq * t
    let raw: number
    let attack: number
    let decay: number
    let cutoff: number

    switch (timbre) {
      case 'pad':
        raw =
          0.6 * Math.sin(phase) +
          0.45 * Math.sin(phase * 1.004) +
          0.25 * sawWave(phase * 0.997) +
          0.2 * Math.sin(phase * 2.002)
        attack = Math.min(1, t * 5.5)
        decay = Math.exp(-1.5 * progress)
        cutoff = 380 + brightness * 2400
        break
      case 'shimmer':
        raw =
          0.55 * Math.sin(phase) +
          0.35 * Math.sin(phase * 2.003 + 0.4 * Math.sin(TAU * 3.2 * t)) +
          0.22 * Math.sin(phase * 3.005)
        attack = Math.min(1, t * 3.2)
        decay = Math.exp(-1.25 * progress)
        cutoff = 650 + brightness * 3400
        break
      case 'sawArp':
        raw = 0.55 * sawWave(phase) + 0.45 * sawWave(phase * 1.007) + 0.25 * Math.sin(phase * 0.5)
        attack = Math.min(1, t * 280)
        decay = Math.exp(-4.8 * progress)
        cutoff = 520 + brightness * 4200 * Math.exp(-5.5 * t)
        break
      case 'stab':
        raw = 0.5 * sawWave(phase) + 0.42 * sawWave(phase * 1.005) + 0.35 * Math.sin(phase * 2)
        attack = Math.min(1, t * 360)
        decay = Math.exp(-6.2 * progress)
        cutoff = 450 + brightness * 4800 * Math.exp(-8 * t)
        break
      default:
        raw =
          Math.sin(phase + 1.8 * Math.sin(phase * 2.003) * Math.exp(-9 * t)) +
          0.36 * Math.sin(phase * 1.006) +
          0.24 * Math.sin(phase * 3)
        attack = Math.min(1, t * 330)
        decay = Math.exp(-4 * progress)
        cutoff = 700 + brightness * 4600
        break
    }

    const alpha = lowPassAlpha(cutoff, canvas.sampleRate)
    filterState += alpha * (raw - filterState)
    return velocity * filterState * attack * decay
  })
}

export function playBassNote(
  canvas: StereoCanvas,
  startSec: number,
  durationSec: number,
  frequencyHz: number,
  amplitude: number,
  style: BassStyle = 'sub808',
  enableSlide = false,
  brightness = 0.75,
): void {
  let phaseA = 0
  let phaseB = 0
  let lp = 0

  mixSound(canvas, startSec, durationSec, 0, (t, progress) => {
    const slide = enableSlide ? Math.max(0, progress - 0.57) * 2.3 : 0
    const instFreq = frequencyHz * (1 + slide)
    phaseA += (TAU * instFreq) / canvas.sampleRate
    phaseB += (TAU * instFreq * 1.009) / canvas.sampleRate

    if (style === 'reese') {
      const dualSaw = 0.55 * sawWave(phaseA) + 0.55 * sawWave(phaseB) + 0.35 * Math.sin(phaseA)
      const cutoff = 180 + brightness * 900 * (0.55 + 0.45 * Math.sin(TAU * 1.4 * t))
      lp += lowPassAlpha(cutoff, canvas.sampleRate) * (dualSaw - lp)
      const env = Math.min(1, t * 80) * Math.exp(-0.55 * progress)
      return amplitude * Math.tanh(1.65 * lp) * env
    }

    if (style === 'analog') {
      const saw = 0.65 * sawWave(phaseA) + 0.35 * Math.sin(phaseA)
      const cutoff = 170 + brightness * 1300 * Math.exp(-6 * t)
      lp += lowPassAlpha(cutoff, canvas.sampleRate) * (saw - lp)
      const env = Math.min(1, t * 180) * Math.exp(-2.2 * progress)
      return amplitude * Math.tanh(1.5 * lp) * env
    }

    if (style === 'house') {
      const fm = Math.sin(phaseA + 1.4 * Math.sin(phaseA * 2) * Math.exp(-14 * t))
      const env = Math.min(1, t * 240) * Math.exp(-3.1 * progress)
      return amplitude * Math.tanh(1.45 * fm) * env
    }

    if (style === 'warm') {
      const tone = 0.85 * Math.sin(phaseA) + 0.2 * Math.sin(phaseA * 2)
      const env = Math.min(1, t * 16) * Math.exp(-0.9 * progress)
      return amplitude * tone * env
    }

    // Default: punchy 808 sub
    const modulated = phaseA + 1.25 * (1 - Math.exp(-38 * t))
    const saturated = Math.tanh(
      1.55 * Math.sin(modulated) + 0.36 * Math.sin(modulated * 2) + 0.18 * Math.sin(3 * modulated),
    )
    const envelope = (1 - 0.96 * Math.exp(-21 * t)) * Math.exp(-progress * 0.8)
    return amplitude * saturated * envelope
  })
}

export function playSectionSweep(canvas: StereoCanvas, startSec: number, gain = 0.067): void {
  let lp = 0
  mixSound(canvas, startSec, 1.25, 0.25, (t) => {
    const cutoff = 3200 * Math.exp(-2.2 * t) + 220
    lp += lowPassAlpha(cutoff, canvas.sampleRate) * (canvas.rand() - lp)
    return gain * lp * Math.exp(-2.6 * t)
  })
}

export function playRiser(
  canvas: StereoCanvas,
  startSec: number,
  durationSec: number,
  gain = 0.085,
): void {
  let lp = 0
  mixSound(canvas, startSec, durationSec, -0.18, (_t, progress) => {
    const cutoff = 260 + progress * progress * 4800
    lp += lowPassAlpha(cutoff, canvas.sampleRate) * (canvas.rand() - lp)
    return gain * lp * progress * progress
  })
}

export function playVocalChop(
  canvas: StereoCanvas,
  samples: Float32Array[],
  startSec: number,
  beatSec: number,
  sampleIndex: number,
  semitoneShift: number,
  lengthBeats: number,
  volume: number,
): void {
  if (!samples.length) return
  const sample = samples[sampleIndex % samples.length]
  if (!sample?.length) return
  const playbackRate = 2 ** (semitoneShift / 12)
  const echoTaps: readonly [number, number, number][] = [
    [0, 1, 0],
    [0.75, 0.31, -0.4],
    [1.5, 0.12, 0.5],
  ]

  for (const [delayBeats, tapGain, pan] of echoTaps) {
    mixSound(
      canvas,
      startSec + delayBeats * beatSec,
      Math.min(sample.length / canvas.sampleRate / playbackRate, beatSec * lengthBeats),
      pan,
      (_t, _progress, k) => sample[Math.floor(k * playbackRate)] * volume * tapGain,
    )
  }
}

/**
 * Applies kick-triggered sidechain ducking to a stereo melodic bus.
 */
export function applySidechainDucking(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  kickTimes: readonly number[],
  depth: number,
  releaseSec = 0.19,
): void {
  if (depth <= 0 || !kickTimes.length) return
  const duckFrames = Math.max(1, Math.round(releaseSec * sampleRate))
  const attackFrames = Math.max(1, Math.round(0.008 * sampleRate))

  for (const kickSec of kickTimes) {
    const start = Math.max(0, Math.round(kickSec * sampleRate))
    const end = Math.min(left.length, start + duckFrames)
    for (let i = start; i < end; i++) {
      const offset = i - start
      const shape =
        offset < attackFrames
          ? offset / attackFrames
          : Math.max(0, 1 - (offset - attackFrames) / Math.max(1, duckFrames - attackFrames))
      const gain = 1 - depth * shape
      left[i] *= gain
      right[i] *= gain
    }
  }
}

/**
 * Adds a deterministic stereo ping-pong delay + diffused tail onto a stereo bus
 * in place so pads, arps and vocal chops gain spatial depth.
 */
export function applyStereoSpace(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  wetMix: number,
  delaySec = 0.24,
): void {
  if (wetMix <= 0) return
  const delayL = Math.max(1, Math.round(delaySec * sampleRate))
  const delayR = Math.max(1, Math.round(delaySec * 1.37 * sampleRate))
  const feedback = 0.34
  const dampAlpha = lowPassAlpha(2600, sampleRate)

  const bufL = new Float32Array(delayL)
  const bufR = new Float32Array(delayR)
  let idxL = 0
  let idxR = 0
  let filtL = 0
  let filtR = 0

  for (let i = 0; i < left.length; i++) {
    const tapL = bufL[idxL]
    const tapR = bufR[idxR]

    filtL += dampAlpha * (tapL - filtL)
    filtR += dampAlpha * (tapR - filtR)

    const inL = left[i]
    const inR = right[i]

    bufL[idxL] = inL + filtR * feedback
    bufR[idxR] = inR + filtL * feedback

    left[i] = inL + filtL * wetMix
    right[i] = inR + filtR * wetMix

    if (++idxL >= delayL) idxL = 0
    if (++idxR >= delayR) idxR = 0
  }
}
