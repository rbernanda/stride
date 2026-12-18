export const SAMPLE_RATE = 32_000
export const TAU = 2 * Math.PI

const DEFAULT_PRNG_SEED = 37_447
const FADE_OUT_SAMPLES = 180
const CHOP_SAMPLE_LENGTH = 11_200
const CHOP_FORMANTS_HZ = [730, 300, 530, 400, 600, 350] as const

export type SampleGenerator = (timeSec: number, progress: number, sampleIndex: number) => number

export type RandomFn = () => number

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
  const { left, right, sampleRate } = canvas
  const startIndex = Math.round(startSec * sampleRate)
  const frameCount = Math.min(left.length - startIndex, Math.floor(durationSec * sampleRate))

  for (let k = 0; k < frameCount; k++) {
    const sample =
      generate(k / sampleRate, k / frameCount, k) * Math.min(1, (frameCount - k) / FADE_OUT_SAMPLES)
    left[startIndex + k] += sample * (1 - pan)
    right[startIndex + k] += sample * (1 + pan)
  }
}

export function playKick(canvas: StereoCanvas, startSec: number, velocity: number): void {
  mixSound(canvas, startSec, 0.4, 0, (t) => {
    const body =
      0.83 * Math.sin(TAU * (49 * t + 2.85 * (1 - Math.exp(-43 * t)))) * Math.exp(-12 * t)
    const click = 0.14 * canvas.rand() * Math.exp(-250 * t)
    return velocity * (body + click)
  })
}

export function playClap(canvas: StereoCanvas, startSec: number, velocity: number): void {
  for (const delay of [0, 0.014, 0.026]) {
    mixSound(canvas, startSec + delay, 0.21, delay * 14 - 0.15, (t) => {
      const layerGain = delay ? 0.12 : 0.32
      return (
        velocity * layerGain * (canvas.rand() + 0.5 * Math.sin(TAU * 185 * t)) * Math.exp(-21 * t)
      )
    })
  }
}

export function playHiHat(
  canvas: StereoCanvas,
  startSec: number,
  velocity: number,
  pan: number,
  decaySec = 0.021,
): void {
  let previous = 0
  mixSound(canvas, startSec, 0.18, pan, (t) => {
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
  isPad = false,
): void {
  const angularFreq = TAU * midiToHz(midiNote)
  mixSound(canvas, startSec, durationSec, pan, (t, progress) => {
    const phase = angularFreq * t
    const wave = isPad
      ? Math.sin(phase) + 0.6 * Math.sin(phase * 1.004) + 0.3 * Math.sin(phase * 2.002)
      : Math.sin(phase + 1.8 * Math.sin(phase * 2.003) * Math.exp(-9 * t)) +
        0.36 * Math.sin(phase * 1.006) +
        0.24 * Math.sin(phase * 3)
    const attack = Math.min(1, t * (isPad ? 7 : 330))
    const decay = Math.exp(-(isPad ? 1.8 : 4) * progress)
    return velocity * wave * attack * decay
  })
}

export function playBassNote(
  canvas: StereoCanvas,
  startSec: number,
  durationSec: number,
  frequencyHz: number,
  amplitude: number,
  enableSlide: boolean,
): void {
  let phase = 0
  mixSound(canvas, startSec, durationSec, 0, (t, progress) => {
    const slide = enableSlide ? Math.max(0, progress - 0.57) * 2.3 : 0
    phase += (TAU * frequencyHz * (1 + slide)) / canvas.sampleRate
    const modulated = phase + 1.25 * (1 - Math.exp(-38 * t))
    const saturated = Math.tanh(
      1.55 * Math.sin(modulated) + 0.36 * Math.sin(modulated * 2) + 0.18 * Math.sin(3 * modulated),
    )
    const envelope = (1 - 0.96 * Math.exp(-21 * t)) * Math.exp(-progress * 0.8)
    return amplitude * saturated * envelope
  })
}

export function playSectionSweep(canvas: StereoCanvas, startSec: number): void {
  mixSound(canvas, startSec, 1.25, 0.25, (t) => 0.067 * canvas.rand() * Math.exp(-3 * t))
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
  const sample = samples[sampleIndex]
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
