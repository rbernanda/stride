import type { DistanceUnit } from '../../shared/format.js'
import type { ActiveRun, Run } from '../../shared/workout.js'

export type ChartMetric = 'hr' | 'pace' | 'cadence' | 'power'

export interface StudioState {
  runs: Run[]
  sourceLabel: string
  activeRun: ActiveRun | null
  chosenLaps: boolean[]
  chartMetric: ChartMetric
  unit: DistanceUnit
  variation: number
  connected: boolean
  stravaEnabled: boolean
  requestVersion: number
  aiAbortController: AbortController | null
}

export function createInitialState(): StudioState {
  return {
    runs: [],
    sourceLabel: 'Sample runs',
    activeRun: null,
    chosenLaps: [],
    chartMetric: 'hr',
    unit: 'km',
    variation: 0,
    connected: false,
    stravaEnabled: false,
    requestVersion: 0,
    aiAbortController: null,
  }
}
