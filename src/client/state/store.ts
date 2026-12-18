import type { ActiveRun, Run } from '../../shared/workout.js'

export interface StudioState {
  runs: Run[]
  activeRun: ActiveRun | null
  chosenLaps: boolean[]
  connected: boolean
  stravaEnabled: boolean
  requestVersion: number
  aiAbortController: AbortController | null
  mixApproved: boolean
}

export function createInitialState(): StudioState {
  return {
    runs: [],
    activeRun: null,
    chosenLaps: [],
    connected: false,
    stravaEnabled: false,
    requestVersion: 0,
    aiAbortController: null,
    mixApproved: false,
  }
}
