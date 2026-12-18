import type { ArrangementPlan } from '../../shared/arrangement.js'
import { MAX_RENDER_DURATION_SECONDS, OUTRO_TAIL_SECONDS } from '../../shared/music.js'
import {
  SAMPLE_RATE,
  createPrng,
  midiToHz,
  normalizeVoiceSamples,
  playBassNote,
  playClap,
  playHiHat,
  playKick,
  playSectionSweep,
  playSynthNote,
  playVocalChop,
  type StereoCanvas,
} from './synth.js'
import { encodeStereoWav } from './wav.js'

const ENERGY_GAIN = [1, 0.78, 0.53] as const
const BASS_GAIN = [0.46, 0.35, 0.25] as const
const CHORD_ROOTS = [29, 25, 32, 27] as const
const CHORD_THIRD_OFFSETS = [27, 28, 28, 28] as const
const RIFF_CHORD_DEGREES = [2, 0, 3, 1, 2, 1, 3, 0] as const
const OUTRO_CHORD_NOTES = [29, 53, 60, 68] as const

const TRAP_BAR_HITS: readonly (readonly number[])[] = [
  [0, 1.5, 2.75],
  [0, 0.75, 1.75, 3.5],
  [0, 1.5, 2.5, 3.25],
  [0, 1.25, 2.75, 3.5],
]

export type Plan = ArrangementPlan

function getBassKickHits(
  genre: number,
  barInCycle: number,
  isBreakdown: boolean,
): readonly number[] {
  if (isBreakdown) return [0]
  switch (genre) {
    case 0:
      return TRAP_BAR_HITS[barInCycle]
    case 1:
      return barInCycle % 2 ? [0, 0.75, 2.5] : [0, 2.5]
    case 2:
      return [0, 1, 2, 3]
    case 3:
      return [0, 2, 2.75]
    default:
      return [0]
  }
}

function getLeadRiffOffsets(genre: number, barInCycle: number): readonly number[] {
  if (genre === 3) return [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]
  return barInCycle % 2 ? [0.5, 1.5, 2.75] : [0, 0.75, 1.5, 2.75, 3.5]
}

/**
 * Renders an arrangement plan into a deterministic 32 kHz, 16-bit stereo WAV
 * buffer. All synthesis runs offline (typically inside a dedicated Web Worker).
 */
export function render(
  plan: ArrangementPlan,
  voices: Int16Array[],
  onProgress: (status: string) => void = () => {},
): ArrayBuffer {
  if (!(plan.duration > OUTRO_TAIL_SECONDS && plan.duration <= MAX_RENDER_DURATION_SECONDS)) {
    throw new Error('Select fewer laps to fit the five-minute render limit.')
  }

  const totalFrames = Math.ceil(SAMPLE_RATE * plan.duration)
  const canvas: StereoCanvas = {
    left: new Float32Array(totalFrames),
    right: new Float32Array(totalFrames),
    sampleRate: SAMPLE_RATE,
    rand: createPrng(),
  }

  const voiceSamples = normalizeVoiceSamples(voices)
  const genre = plan.genre
  const energyGain = ENERGY_GAIN[plan.energy]
  const bassGain = BASS_GAIN[plan.bass]
  let barIndex = 0

  for (const [partIndex, part] of plan.parts.entries()) {
    onProgress(`Rendering lap ${part.i + 1} · ${partIndex + 1} of ${plan.parts.length}`)

    const beatSec = 60 / part.tempo
    const force = Math.min(1.4, Math.max(0.5, (part.power || 170) / 175))
    const speed = part.km ? Math.min(1.35, Math.max(0.6, (340 * part.km) / part.sec)) : 1
    const pitchOffset = Math.round(Math.max(-6, Math.min(6, ((part.hr || 155) - 155) / 3)))
    const sectionEnd = part.start + part.duration

    for (
      let barStart = part.start;
      barStart < sectionEnd - 0.0001;
      barStart += 4 * beatSec, barIndex++
    ) {
      const barInCycle = barIndex % 4
      const rootNote = CHORD_ROOTS[barInCycle]
      const chord = [
        rootNote + 24,
        rootNote + CHORD_THIRD_OFFSETS[barInCycle],
        rootNote + 31,
        rootNote + 34,
      ]
      const isLastBar = barStart + 4 * beatSec >= sectionEnd - 0.001
      const isFirstBar = barStart === part.start
      const isBreakdown = genre === 4 || (barIndex % 16 === 12 && !isFirstBar)
      const beatTime = (beatOffset: number) => barStart + beatOffset * beatSec

      if (isFirstBar) playSectionSweep(canvas, barStart)

      const hits = getBassKickHits(genre, barInCycle, isBreakdown)
      for (const [hitIndex, hitBeat] of hits.entries()) {
        if (beatTime(hitBeat) >= sectionEnd - 0.001) break
        if (!isBreakdown) playKick(canvas, beatTime(hitBeat), energyGain * (hitIndex ? 0.85 : 1))

        const bassOffset = genre === 2 ? 0.45 : 0
        const nextHitBeat = hits[hitIndex + 1] ?? 4
        const bassDuration = Math.min(
          sectionEnd - beatTime(hitBeat + bassOffset),
          beatSec * (nextHitBeat - hitBeat - bassOffset),
        )
        const bassMidi = rootNote + (genre === 0 && hitIndex === 1 && barInCycle % 2 ? 12 : 0)
        const enableSlide = genre === 0 && hitIndex === 2 && speed > 1

        playBassNote(
          canvas,
          beatTime(hitBeat + bassOffset),
          bassDuration,
          midiToHz(bassMidi),
          bassGain * force * (isBreakdown ? 0.56 : 1),
          enableSlide,
        )
      }

      if (!isBreakdown) {
        const clapBeats = genre === 0 ? [2] : [1, 3]
        for (const clapBeat of clapBeats) {
          if (beatTime(clapBeat) < sectionEnd - 0.001) {
            playClap(canvas, beatTime(clapBeat), energyGain)
          }
        }

        for (let step = 0; step < 8; step++) {
          const stepBeat = step / 2
          if (beatTime(stepBeat) >= sectionEnd - 0.001) break
          playHiHat(
            canvas,
            beatTime(stepBeat),
            energyGain * (step % 2 ? 0.065 : 0.108),
            step % 2 ? 0.35 : -0.32,
            genre === 2 && step % 2 ? 0.062 : 0.021,
          )
          if (
            (genre === 0 || genre === 1) &&
            plan.energy !== 2 &&
            (step === 7 || (step === 3 && speed > 1.13))
          ) {
            for (let roll = 1; roll < 3; roll++) {
              if (beatTime(stepBeat + roll / 6) < sectionEnd) {
                playHiHat(canvas, beatTime(stepBeat + roll / 6), 0.074 * energyGain, roll * 0.25)
              }
            }
          }
        }

        if (isLastBar && plan.energy === 0 && barStart + 4 * beatSec <= sectionEnd + 0.001) {
          for (let fill = 0; fill < 6; fill++) {
            playClap(canvas, beatTime(3 + fill / 6), 0.18 + fill * 0.053)
          }
        }
      }

      for (let voiceIndex = 0; voiceIndex < 3; voiceIndex++) {
        playSynthNote(
          canvas,
          barStart,
          chord[voiceIndex],
          Math.min(sectionEnd - barStart + 0.5, beatSec * 5),
          genre >= 3 ? 0.083 : 0.052,
          voiceIndex * 0.43 - 0.42,
          true,
        )
      }

      const riffOffsets = getLeadRiffOffsets(genre, barInCycle)
      for (const [noteIndex, noteBeat] of riffOffsets.entries()) {
        if (beatTime(noteBeat) >= sectionEnd - 0.001 || (isBreakdown && noteIndex > 1)) continue
        const octaveLift = speed > 1.19 && noteIndex === 2 ? 12 : 0
        const midiNote = chord[RIFF_CHORD_DEGREES[noteIndex]] + 12 + octaveLift
        playSynthNote(
          canvas,
          beatTime(noteBeat),
          midiNote,
          genre === 4 ? 3 : 1.1,
          0.105 + energyGain * 0.026,
          0.36 * Math.sin(noteIndex + barIndex),
        )
        playSynthNote(canvas, beatTime(noteBeat + 0.75), midiNote, 0.88, 0.04, -0.36)
      }

      if (isFirstBar || barInCycle === 0) {
        playVocalChop(canvas, voiceSamples, barStart, beatSec, 1, pitchOffset - 4, 1, 0.3)
        if (beatTime(0.75) < sectionEnd) {
          playVocalChop(
            canvas,
            voiceSamples,
            beatTime(0.75),
            beatSec,
            1,
            pitchOffset + 2,
            0.6,
            0.23,
          )
        }
      } else if (barInCycle === 2) {
        playVocalChop(
          canvas,
          voiceSamples,
          barStart,
          beatSec,
          3 + (partIndex % 3),
          pitchOffset - 2,
          1,
          0.28,
        )
      }

      if (isLastBar && beatTime(3.5) < sectionEnd) {
        for (let chop = 0; chop < 3; chop++) {
          playVocalChop(
            canvas,
            voiceSamples,
            beatTime(2.5 + chop * 0.25),
            beatSec,
            0,
            pitchOffset + chop * 2,
            0.21,
            0.2,
          )
        }
        playVocalChop(canvas, voiceSamples, beatTime(3.25), beatSec, 0, pitchOffset - 3, 0.74, 0.33)
      } else if (barInCycle === 1 && beatTime(3) < sectionEnd) {
        playVocalChop(canvas, voiceSamples, beatTime(2.75), beatSec, 2, pitchOffset + 3, 0.9, 0.22)
      }
    }
  }

  const outroStart = plan.duration - OUTRO_TAIL_SECONDS
  if (genre !== 4) playKick(canvas, outroStart, 0.83 * energyGain)
  for (const note of OUTRO_CHORD_NOTES) {
    playSynthNote(canvas, outroStart, note, OUTRO_TAIL_SECONDS, 0.14, 0, true)
  }

  onProgress('Mixing stereo WAV…')
  return encodeStereoWav(canvas.left, canvas.right, SAMPLE_RATE)
}
