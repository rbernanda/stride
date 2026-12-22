import { formatDistance, type DistanceUnit } from '../../shared/format.js'
import type { Run } from '../../shared/workout.js'
import { createButton, createElement, getElement } from './dom.js'

function formatRunSummary(run: Run, unit: DistanceUnit): string {
  if (run.summary) return run.summary
  const totalKm = run.laps?.reduce((acc, lap) => acc + lap[0], 0)
  return totalKm !== undefined ? formatDistance(totalKm, unit) : 'Distance unavailable'
}

export function renderRunList(
  runs: Run[],
  sourceLabel: string,
  onSelect: (index: number) => void,
  unit: DistanceUnit = 'km',
): void {
  getElement('source').textContent = sourceLabel
  const container = getElement('runs')
  container.replaceChildren()

  runs.forEach((run, index) => {
    const button = createButton(run.name, () => onSelect(index))
    const subtitle = createElement('small')
    subtitle.textContent = `${run.date} · ${formatRunSummary(run, unit)}`
    button.className = 'run'
    button.append(subtitle)
    container.append(button)
  })
}

export function setSelectedRunIndex(selectedIndex: number): void {
  Array.from(getElement('runs').children).forEach((button, index) => {
    button.setAttribute('aria-pressed', String(index === selectedIndex))
  })
}
