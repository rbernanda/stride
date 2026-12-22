import { createPacerWorkout } from '../../shared/arrangement.js'
import {
  formatDuration,
  KM_PER_MILE,
  parseMinutesSeconds,
  slugifyFilename,
  type DistanceUnit,
} from '../../shared/format.js'
import type { WorkoutSession } from '../../shared/workout.js'
import { getElement, getLocalIsoDate } from './dom.js'

function parseSecondsInput(value: string, fieldName: string): number {
  const trimmed = value.trim()
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 60
  const parsed = parseMinutesSeconds(trimmed)
  if (Number.isNaN(parsed)) {
    throw new Error(`Enter ${fieldName} as m:ss (for example 3:00).`)
  }
  return parsed
}

export function syncBuilderPaceUnit(nextUnit: DistanceUnit, previousUnit?: DistanceUnit): void {
  getElement('buildPaceLabel').textContent = `Work pace (/${nextUnit})`
  if (!previousUnit || previousUnit === nextUnit) return
  const paceInput = getElement('buildPace')
  const currentSec = parseMinutesSeconds(paceInput.value.trim())
  if (Number.isNaN(currentSec) || currentSec <= 0) return
  const converted =
    nextUnit === 'mi' ? Math.round(currentSec * KM_PER_MILE) : Math.round(currentSec / KM_PER_MILE)
  paceInput.value = formatDuration(converted)
}

export function buildWorkoutFromForm(unit: DistanceUnit = 'km'): WorkoutSession {
  const name = getElement('buildName').value.trim() || 'Cadence Pacer'
  const warmUpSec = parseSecondsInput(getElement('buildWarmUp').value, 'warm-up')
  const reps = Number(getElement('buildReps').value)
  const workSec = parseSecondsInput(getElement('buildWork').value, 'work interval')
  const workCadenceSpm = Number(getElement('buildCadence').value)
  const rawPaceSec = parseSecondsInput(getElement('buildPace').value, 'target pace')
  const workPaceSecPerKm = unit === 'mi' ? Math.round(rawPaceSec / KM_PER_MILE) : rawPaceSec
  const recoverySec = parseSecondsInput(getElement('buildRecovery').value, 'recovery')
  const coolDownSec = parseSecondsInput(getElement('buildCoolDown').value, 'cool-down')

  return createPacerWorkout({
    name,
    date: getLocalIsoDate(),
    warmUpSec,
    reps,
    workSec,
    workCadenceSpm,
    workPaceSecPerKm,
    recoverySec,
    coolDownSec,
  })
}

export function downloadWorkoutJson(session: WorkoutSession): void {
  const json = JSON.stringify([session], null, 2)
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = slugifyFilename(session.name, 'workout', 'json')
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
