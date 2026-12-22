import type { ArrangementPlan } from '../../shared/arrangement.js'
import {
  KEY_SEMITONE_OFFSETS,
  MAX_RENDER_DURATION_SECONDS,
  OUTRO_TAIL_SECONDS,
} from '../../shared/music.js'
import { LAP_MODE } from '../../shared/workout.js'
import {
  SAMPLE_RATE,
  applySidechainDucking,
  applyStereoSpace,
  createPrng,
  midiToHz,
  normalizeVoiceSamples,
  playBassNote,
  playClap,
  playHiHat,
  playKick,
  playRiser,
  playSectionSweep,
  playSnare,
  playSynthNote,
  playVocalChop,
  type BassStyle,
  type StereoCanvas,
  type SynthTimbre,
} from './synth.js'
import { encodeStereoWav } from './wav.js'

export const WAVEFORM_PEAK_COUNT = 320

const BASE_ROOT_MIDI = 29 // F1
const ENERGY_GAIN = [1, 0.78, 0.54] as const
const BASS_GAIN = [0.46, 0.35, 0.25] as const
const RIFF_CHORD_DEGREES = [2, 0, 3, 1, 2, 1, 3, 0] as const

interface ChordDegree {
  rootOffset: number
  intervals: readonly [number, number, number, number]
}

/**
 * Mood-specific 4-bar chord progressions relative to the selected tonic root.
 * 0: Driving (i – VI – III – VII)
 * 1: Euphoric (VI – VII – i – III with uplifting 9th/maj7 color)
 * 2: Dark (i – bII – iv – V Phrygian tension)
 * 3: Warm (i7 – iv7 – VI7 – III7 lush extended voicings)
 */
const MOOD_PROGRESSIONS: readonly (readonly ChordDegree[])[] = [
  [
    { rootOffset: 0, intervals: [24, 27, 31, 34] },
    { rootOffset: -4, intervals: [24, 28, 31, 35] },
    { rootOffset: 3, intervals: [24, 28, 31, 36] },
    { rootOffset: -2, intervals: [24, 28, 31, 34] },
  ],
  [
    { rootOffset: -4, intervals: [24, 28, 31, 35] },
    { rootOffset: -2, intervals: [24, 28, 31, 36] },
    { rootOffset: 0, intervals: [24, 27, 31, 38] },
    { rootOffset: 3, intervals: [24, 28, 31, 35] },
  ],
  [
    { rootOffset: 0, intervals: [24, 27, 31, 34] },
    { rootOffset: 1, intervals: [24, 28, 31, 35] },
    { rootOffset: 5, intervals: [24, 27, 31, 34] },
    { rootOffset: 7, intervals: [24, 28, 31, 34] },
  ],
  [
    { rootOffset: 0, intervals: [24, 27, 31, 34] },
    { rootOffset: 5, intervals: [24, 27, 31, 34] },
    { rootOffset: -4, intervals: [24, 28, 31, 35] },
    { rootOffset: 3, intervals: [24, 28, 31, 35] },
  ],
]

const GENRE_BASS_STYLES: readonly BassStyle[] = ['sub808', 'reese', 'house', 'analog', 'warm']
const GENRE_LEAD_TIMBRES: readonly SynthTimbre[] = ['pluck', 'pluck', 'stab', 'sawArp', 'shimmer']
const GENRE_SIDECHAIN_DEPTH = [0.22, 0.24, 0.56, 0.42, 0] as const
const GENRE_SPACE_WET = [0.2, 0.24, 0.28, 0.34, 0.48] as const

const TRAP_BAR_HITS: readonly (readonly number[])[] = [
  [0, 1.5, 2.75],
  [0, 0.75, 1.75, 3.5],
  [0, 1.5, 2.5, 3.25],
  [0, 1.25, 2.75, 3.5],
]

export type Plan = ArrangementPlan

export interface RenderedTrack {
  wav: ArrayBuffer
  peaks: Float32Array
}

function getBassKickHits(
  genre: number,
  barInCycle: number,
  isBreakdown: boolean,
  isRecovery: boolean,
): readonly number[] {
  if (isBreakdown) return [0]
  if (isRecovery) {
    if (genre === 2) return [0, 2]
    return [0]
  }
  switch (genre) {
    case 0:
      return TRAP_BAR_HITS[barInCycle]
    case 1:
      return barInCycle % 2 ? [0, 0.75, 2.5] : [0, 2.5]
    case 2:
      return [0, 1, 2, 3]
    case 3:
      return [0, 1, 2, 2.75]
    default:
      return [0]
  }
}

function getLeadRiffOffsets(genre: number, barInCycle: number): readonly number[] {
  if (genre === 3) return [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]
  if (genre === 2) return barInCycle % 2 ? [0.5, 1.5, 2.25, 3.5] : [0, 0.75, 1.5, 2.5, 3.25]
  if (genre === 4) return [0, 2]
  return barInCycle % 2 ? [0.5, 1.5, 2.75] : [0, 0.75, 1.5, 2.75, 3.5]
}

export function extractWaveformPeaks(
  left: Float32Array,
  right: Float32Array,
  bucketCount = WAVEFORM_PEAK_COUNT,
): Float32Array {
  const peaks = new Float32Array(bucketCount)
  const total = left.length
  if (!total || bucketCount <= 0) return peaks

  let globalMax = 0.0001
  for (let b = 0; b < bucketCount; b++) {
    const start = Math.floor((b * total) / bucketCount)
    const end = Math.max(start + 1, Math.floor(((b + 1) * total) / bucketCount))
    let peak = 0
    for (let i = start; i < end && i < total; i++) {
      const amp = Math.max(Math.abs(left[i]), Math.abs(right[i]))
      if (amp > peak) peak = amp
    }
    peaks[b] = peak
    if (peak > globalMax) globalMax = peak
  }

  for (let b = 0; b < bucketCount; b++) {
    peaks[b] = Math.min(1, peaks[b] / globalMax)
  }
  return peaks
}

/**
 * Renders an arrangement plan into a deterministic 32 kHz, 16-bit stereo WAV
 * buffer and a compact normalized waveform peak envelope.
 */
export function renderTrack(
  plan: ArrangementPlan,
  voices: Int16Array[],
  onProgress: (status: string) => void = () => {},
): RenderedTrack {
  if (!(plan.duration > OUTRO_TAIL_SECONDS && plan.duration <= MAX_RENDER_DURATION_SECONDS)) {
    throw new Error('Select fewer laps to fit the five-minute render limit.')
  }

  const totalFrames = Math.ceil(SAMPLE_RATE * plan.duration)
  const variation = Math.max(0, Math.floor(plan.variation ?? 0))
  const rand =
    variation > 0 ? createPrng((37_447 + Math.imul(variation, 2_654_435_761)) >>> 0) : createPrng()
  const rhythmBus: StereoCanvas = {
    left: new Float32Array(totalFrames),
    right: new Float32Array(totalFrames),
    sampleRate: SAMPLE_RATE,
    rand,
  }
  const melodicBus: StereoCanvas = {
    left: new Float32Array(totalFrames),
    right: new Float32Array(totalFrames),
    sampleRate: SAMPLE_RATE,
    rand,
  }

  const voiceSamples = normalizeVoiceSamples(voices)
  const genre = plan.genre
  const moodIndex = plan.mood ?? 0
  const keyOffset = KEY_SEMITONE_OFFSETS[plan.key ?? 0] ?? 0
  const progression = MOOD_PROGRESSIONS[moodIndex] ?? MOOD_PROGRESSIONS[0]
  const bassStyle = GENRE_BASS_STYLES[genre] ?? 'sub808'
  const leadTimbre = GENRE_LEAD_TIMBRES[genre] ?? 'pluck'
  const energyGain = ENERGY_GAIN[plan.energy]
  const bassGain = BASS_GAIN[plan.bass]
  const kickTimes: number[] = []

  let barIndex = 0

  for (const [partIndex, part] of plan.parts.entries()) {
    onProgress(`Rendering lap ${part.i + 1} · ${partIndex + 1} of ${plan.parts.length}`)

    const beatSec = 60 / part.tempo
    const force = Math.min(1.4, Math.max(0.5, (part.power || 170) / 175))
    const speed = part.km ? Math.min(1.35, Math.max(0.6, (340 * part.km) / part.sec)) : 1
    const hrFactor = Math.min(1, Math.max(0, ((part.hr || 152) - 115) / 70))
    const pitchOffset = Math.round(Math.max(-6, Math.min(6, ((part.hr || 155) - 155) / 3)))
    const sectionEnd = part.start + part.duration
    const nextPart = plan.parts[partIndex + 1]

    const isWarmUp = part.mode === LAP_MODE.warmUp
    const isRecovery = part.mode === LAP_MODE.recovery
    const isCoolDown = part.mode === LAP_MODE.coolDown
    const isWork = part.mode === LAP_MODE.work

    const modeGain = isCoolDown ? 0.56 : isRecovery ? 0.72 : isWarmUp ? 0.82 : isWork ? 1.06 : 1

    for (
      let barStart = part.start;
      barStart < sectionEnd - 0.0001;
      barStart += 4 * beatSec, barIndex++
    ) {
      const barInCycle = barIndex % 4
      const patternCycle = (barIndex + variation) % 4
      const sectionProgress = Math.min(
        1,
        Math.max(0, (barStart - part.start) / Math.max(0.01, part.duration)),
      )
      const degree = progression[barInCycle]
      const rootNote = BASE_ROOT_MIDI + keyOffset + degree.rootOffset
      const chord = degree.intervals.map((interval) => rootNote + interval)

      const isLastBar = barStart + 4 * beatSec >= sectionEnd - 0.001
      const isFirstBar = barStart === part.start
      const isBreakdown =
        genre === 4 || isCoolDown || (barIndex % 16 === 12 && !isFirstBar && !isWork)
      const beatTime = (beatOffset: number) => barStart + beatOffset * beatSec

      // Lap-mode-driven brightness envelope
      const baseBrightness = isWarmUp
        ? 0.28 + 0.58 * sectionProgress
        : isCoolDown
          ? 0.62 - 0.44 * sectionProgress
          : isRecovery
            ? 0.42 + 0.16 * hrFactor
            : Math.min(1, 0.62 + 0.28 * hrFactor + (speed - 0.9) * 0.25)

      if (isFirstBar) {
        playSectionSweep(melodicBus, barStart, isWork ? 0.082 : 0.056)
      }

      // Build riser when transitioning from warm-up or recovery into a work lap
      if (isLastBar && nextPart?.mode === LAP_MODE.work && !isWork && genre !== 4) {
        playRiser(melodicBus, barStart, Math.min(sectionEnd - barStart, 4 * beatSec), 0.088)
      }

      const hits = getBassKickHits(genre, patternCycle, isBreakdown, isRecovery)
      for (const [hitIndex, hitBeat] of hits.entries()) {
        if (beatTime(hitBeat) >= sectionEnd - 0.001) break

        const kickTime = beatTime(hitBeat)
        const playBeatKick = !isBreakdown && !(isWarmUp && sectionProgress < 0.35 && hitIndex > 0)
        if (playBeatKick) {
          const kickPitch = genre === 1 ? 55 : genre === 0 ? 46 : genre === 3 ? 52 : 50
          const kickDecay = genre === 1 ? 15 : genre === 0 ? 10.5 : 12.5
          playKick(
            rhythmBus,
            kickTime,
            energyGain * modeGain * (hitIndex ? 0.84 : 1),
            kickPitch,
            kickDecay,
          )
          kickTimes.push(kickTime)
        }

        const bassOffset = genre === 2 && !isRecovery ? 0.45 : 0
        const nextHitBeat = hits[hitIndex + 1] ?? 4
        const bassDuration = Math.min(
          sectionEnd - beatTime(hitBeat + bassOffset),
          beatSec * (nextHitBeat - hitBeat - bassOffset),
        )
        const bassMidi = rootNote + (genre === 0 && hitIndex === 1 && barInCycle % 2 ? 12 : 0)
        const enableSlide = genre === 0 && hitIndex === 2 && speed > 1

        playBassNote(
          rhythmBus,
          beatTime(hitBeat + bassOffset),
          bassDuration,
          midiToHz(bassMidi),
          bassGain * force * modeGain * (isBreakdown ? 0.56 : 1),
          bassStyle,
          enableSlide,
          baseBrightness,
        )
      }

      // Synthwave rolling 8th-note analog bass pulse during active laps
      if (genre === 3 && !isBreakdown && !isRecovery && !isWarmUp) {
        for (let eighth = 0; eighth < 8; eighth++) {
          const t = beatTime(eighth * 0.5)
          if (t >= sectionEnd - 0.001) break
          playBassNote(
            rhythmBus,
            t,
            Math.min(sectionEnd - t, beatSec * 0.46),
            midiToHz(rootNote + (eighth % 2 === 1 ? 12 : 0)),
            bassGain * force * 0.42 * modeGain,
            'analog',
            false,
            baseBrightness,
          )
        }
      }

      if (!isBreakdown && !(isWarmUp && sectionProgress < 0.25)) {
        const backbeatGain = energyGain * modeGain * (isRecovery ? 0.52 : 1)
        const backbeats = genre === 0 ? [2] : [1, 3]
        for (const beat of backbeats) {
          if (beatTime(beat) < sectionEnd - 0.001) {
            if (genre === 1) {
              playSnare(rhythmBus, beatTime(beat), backbeatGain, false)
            } else if (genre === 3) {
              playSnare(rhythmBus, beatTime(beat), backbeatGain * 0.92, true)
            } else {
              playClap(rhythmBus, beatTime(beat), backbeatGain)
            }
          }
        }

        // DnB ghost snare syncopation on high-energy work laps
        if (genre === 1 && !isRecovery && !isWarmUp && beatTime(2.75) < sectionEnd - 0.001) {
          playSnare(rhythmBus, beatTime(2.75), backbeatGain * 0.45, false)
        }

        const hatStepCount = isRecovery ? 4 : 8
        const hatStepBeats = 4 / hatStepCount
        for (let step = 0; step < hatStepCount; step++) {
          const stepBeat = step * hatStepBeats
          if (beatTime(stepBeat) >= sectionEnd - 0.001) break
          const isOffBeat = step % 2 === 1
          playHiHat(
            rhythmBus,
            beatTime(stepBeat),
            energyGain * modeGain * (isOffBeat ? 0.068 : 0.105),
            isOffBeat ? 0.35 : -0.32,
            genre === 2 && isOffBeat && !isRecovery ? 0.068 : 0.021,
          )

          if (
            (genre === 0 || genre === 1) &&
            !isRecovery &&
            plan.energy !== 2 &&
            (step === 7 || (step === 3 && speed > 1.12))
          ) {
            for (let roll = 1; roll < 3; roll++) {
              if (beatTime(stepBeat + roll / 6) < sectionEnd) {
                playHiHat(
                  rhythmBus,
                  beatTime(stepBeat + roll / 6),
                  0.072 * energyGain * modeGain,
                  roll * 0.25,
                )
              }
            }
          }
        }

        if (
          isLastBar &&
          !isRecovery &&
          plan.energy === 0 &&
          barStart + 4 * beatSec <= sectionEnd + 0.001
        ) {
          for (let fill = 0; fill < 6; fill++) {
            const fillTime = beatTime(3 + fill / 6)
            const fillVel = (0.18 + fill * 0.053) * modeGain
            if (genre === 1 || genre === 3) {
              playSnare(rhythmBus, fillTime, fillVel, false)
            } else {
              playClap(rhythmBus, fillTime, fillVel)
            }
          }
        }
      }

      // Harmonic pad bed
      const padTimbre: SynthTimbre = genre === 4 || isCoolDown ? 'shimmer' : 'pad'
      const padGain = (genre >= 3 || isCoolDown || isRecovery ? 0.082 : 0.054) * (isWork ? 1.05 : 1)
      for (let voiceIndex = 0; voiceIndex < 3; voiceIndex++) {
        playSynthNote(
          melodicBus,
          barStart,
          chord[voiceIndex],
          Math.min(sectionEnd - barStart + 0.6, beatSec * 5),
          padGain,
          voiceIndex * 0.43 - 0.42,
          padTimbre,
          baseBrightness,
        )
      }

      // Rhythmic House chord stabs on off-beats during active laps
      if (genre === 2 && !isBreakdown && !isCoolDown) {
        for (const stabBeat of [0.5, 1.5, 2.5, 3.5]) {
          if (beatTime(stabBeat) >= sectionEnd - 0.001) break
          for (let v = 0; v < 3; v++) {
            playSynthNote(
              melodicBus,
              beatTime(stabBeat),
              chord[v] + 12,
              Math.min(sectionEnd - beatTime(stabBeat), beatSec * 0.55),
              0.044 * energyGain * modeGain,
              (v - 1) * 0.35,
              'stab',
              baseBrightness,
            )
          }
        }
      }

      // Melodic lead / arp riff
      const riffOffsets = getLeadRiffOffsets(genre, patternCycle)
      const riffStepOffset = (variation * 3) % RIFF_CHORD_DEGREES.length
      for (const [noteIndex, noteBeat] of riffOffsets.entries()) {
        if (beatTime(noteBeat) >= sectionEnd - 0.001) continue
        if ((isBreakdown || isRecovery) && noteIndex > 1) continue
        const octaveLift = (speed > 1.18 || isWork) && noteIndex === 2 ? 12 : 0
        const midiNote =
          chord[RIFF_CHORD_DEGREES[(noteIndex + riffStepOffset) % RIFF_CHORD_DEGREES.length]] +
          12 +
          octaveLift
        const noteDur = genre === 4 ? 3 : genre === 3 ? beatSec * 0.48 : 1.05
        const noteGain = (0.095 + energyGain * 0.028) * (isCoolDown ? 0.62 : 1)
        playSynthNote(
          melodicBus,
          beatTime(noteBeat),
          midiNote,
          noteDur,
          noteGain,
          0.38 * Math.sin(noteIndex + barIndex + variation),
          leadTimbre,
          baseBrightness,
        )
        if (genre !== 3 && genre !== 4) {
          playSynthNote(
            melodicBus,
            beatTime(noteBeat + 0.75),
            midiNote,
            0.82,
            0.036,
            -0.36,
            leadTimbre,
            baseBrightness * 0.8,
          )
        }
      }

      // Synthesized formant vocal chops (suppressed on cool-down for a clean wind-down)
      if (!isCoolDown && voiceSamples.length) {
        const chopGainScale = isRecovery ? 0.65 : isWarmUp ? 0.75 : 1
        const pickVoice = (baseVoice: number) =>
          variation > 0 ? (baseVoice + variation) % voiceSamples.length : baseVoice
        if (isFirstBar || barInCycle === 0) {
          playVocalChop(
            melodicBus,
            voiceSamples,
            barStart,
            beatSec,
            pickVoice(1),
            pitchOffset - 4 + keyOffset,
            1,
            0.29 * chopGainScale,
          )
          if (beatTime(0.75) < sectionEnd) {
            playVocalChop(
              melodicBus,
              voiceSamples,
              beatTime(0.75),
              beatSec,
              pickVoice(1),
              pitchOffset + 2 + keyOffset,
              0.6,
              0.22 * chopGainScale,
            )
          }
        } else if (barInCycle === 2) {
          playVocalChop(
            melodicBus,
            voiceSamples,
            barStart,
            beatSec,
            pickVoice(3 + (partIndex % 3)),
            pitchOffset - 2 + keyOffset,
            1,
            0.27 * chopGainScale,
          )
        }

        if (isLastBar && !isRecovery && beatTime(3.5) < sectionEnd) {
          for (let chop = 0; chop < 3; chop++) {
            playVocalChop(
              melodicBus,
              voiceSamples,
              beatTime(2.5 + chop * 0.25),
              beatSec,
              pickVoice(0),
              pitchOffset + chop * 2 + keyOffset,
              0.21,
              0.19 * chopGainScale,
            )
          }
          playVocalChop(
            melodicBus,
            voiceSamples,
            beatTime(3.25),
            beatSec,
            pickVoice(0),
            pitchOffset - 3 + keyOffset,
            0.74,
            0.31 * chopGainScale,
          )
        } else if (barInCycle === 1 && beatTime(3) < sectionEnd) {
          playVocalChop(
            melodicBus,
            voiceSamples,
            beatTime(2.75),
            beatSec,
            pickVoice(2),
            pitchOffset + 3 + keyOffset,
            0.9,
            0.21 * chopGainScale,
          )
        }
      }
    }
  }

  // Final outro chord resolved cleanly to the selected key
  const outroStart = plan.duration - OUTRO_TAIL_SECONDS
  const tonicRoot = BASE_ROOT_MIDI + keyOffset
  const outroNotes = [tonicRoot, tonicRoot + 24, tonicRoot + 31, tonicRoot + 39]
  if (genre !== 4) playKick(rhythmBus, outroStart, 0.78 * energyGain)
  for (const note of outroNotes) {
    playSynthNote(melodicBus, outroStart, note, OUTRO_TAIL_SECONDS, 0.13, 0, 'shimmer', 0.65)
  }

  // Master bus processing: sidechain pump + stereo space on melodic bus, then sum
  onProgress('Mastering stereo mix…')
  applySidechainDucking(
    melodicBus.left,
    melodicBus.right,
    SAMPLE_RATE,
    kickTimes,
    GENRE_SIDECHAIN_DEPTH[genre] ?? 0.2,
  )
  applyStereoSpace(
    melodicBus.left,
    melodicBus.right,
    SAMPLE_RATE,
    GENRE_SPACE_WET[genre] ?? 0.25,
    genre === 4 ? 0.34 : 0.22,
  )

  for (let i = 0; i < totalFrames; i++) {
    rhythmBus.left[i] += melodicBus.left[i]
    rhythmBus.right[i] += melodicBus.right[i]
  }

  const peaks = extractWaveformPeaks(rhythmBus.left, rhythmBus.right)
  const wav = encodeStereoWav(rhythmBus.left, rhythmBus.right, SAMPLE_RATE)
  return { wav, peaks }
}

/**
 * Convenience entry point returning only the encoded WAV ArrayBuffer.
 */
export function render(
  plan: ArrangementPlan,
  voices: Int16Array[],
  onProgress: (status: string) => void = () => {},
): ArrayBuffer {
  return renderTrack(plan, voices, onProgress).wav
}
