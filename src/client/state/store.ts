import type { ActiveRun, Run } from '../../shared/workout.js'

export type ChartMetric = 'hr' | 'pace' | 'cadence' | 'power'

export interface StudioState {
  runs: Run[]
  activeRun: ActiveRun | null
  chosenLaps: boolean[]
  chartMetric: ChartMetric
  connected: boolean
  stravaEnabled: boolean
  requestVersion: number
  aiAbortController: AbortController | null
}

export function createInitialState(): StudioState {
  return {
    runs: [],
    activeRun: null,
    chosenLaps: [],
    chartMetric: 'hr',
    connected: false,
    stravaEnabled: false,
    requestVersion: 0,
    aiAbortController: null,
  }
}
