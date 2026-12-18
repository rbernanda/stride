import type { Run } from '../../shared/workout.js'
import { createButton, createElement, getElement } from './dom.js'

function formatRunSummary(run: Run): string {
  if (run.summary) return run.summary
  const totalKm = run.laps?.reduce((acc, lap) => acc + lap[0], 0)
  return totalKm !== undefined ? `${totalKm.toFixed(2)} km` : 'Distance unavailable'
}

export function renderRunList(
  runs: Run[],
  sourceLabel: string,
  onSelect: (index: number) => void,
): void {
  getElement('source').textContent = sourceLabel
  const container = getElement('runs')
  container.replaceChildren()

  runs.forEach((run, index) => {
    const button = createButton(run.name, () => onSelect(index))
    const subtitle = createElement('small')
    subtitle.textContent = `${run.date} · ${formatRunSummary(run)}`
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
