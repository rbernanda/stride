import type { ArrangementPlan } from '../../shared/arrangement.js'
import { formatDuration } from '../../shared/format.js'
import { LAP_MODE_LABELS, type Lap } from '../../shared/workout.js'
import { createButton, createElement, getElement } from './dom.js'

export function renderLapVisuals(
  laps: Lap[],
  onToggleLap: (index: number, nextValue?: boolean) => void,
): void {
  const chart = getElement('chart')
  const details = getElement('details')
  chart.replaceChildren()
  details.replaceChildren()

  laps.forEach(([km, seconds, hr, spm, , mode], index) => {
    const kind = LAP_MODE_LABELS[mode] || 'Lap'

    const bar = createButton('', () => onToggleLap(index))
    const fill = createElement('span')
    const numberTag = createElement('em')
    bar.className = 'bar'
    fill.style.height = `${Math.min(81, Math.max(14, ((hr || 110) - 65) * 0.71))}%`
    numberTag.textContent = String(index + 1)
    bar.append(fill, numberTag)
    bar.title = `${index + 1} · ${kind} · ${km.toFixed(2)} km · ${formatDuration(seconds)} · ${hr || '—'} bpm`
    bar.setAttribute('aria-label', bar.title)
    chart.append(bar)

    const label = createElement('label')
    const checkbox = createElement('input')
    const summary = createElement('small')
    label.className = 'lap'
    checkbox.type = 'checkbox'
    checkbox.onchange = () => onToggleLap(index, checkbox.checked)
    summary.textContent = `${km.toFixed(2)} km · ${formatDuration(seconds)} · ${hr || '—'} bpm · ${spm || '—'} spm`
    label.append(checkbox, `${index + 1}  ${kind}`, summary)
    details.append(label)
  })
}

export function syncLapSelectionSummary(
  chosenLaps: boolean[],
  plan: ArrangementPlan,
  mixApproved: boolean,
): void {
  const chartChildren = getElement('chart').children
  const detailChildren = getElement('details').children

  chosenLaps.forEach((selected, index) => {
    chartChildren[index]?.setAttribute('aria-pressed', String(selected))
    const checkbox = detailChildren[index]?.firstChild as HTMLInputElement | null
    if (checkbox) checkbox.checked = selected
  })

  const tempos = plan.parts.map((part) => part.tempo)
  const totalKm = plan.parts.reduce((acc, part) => acc + part.km, 0)

  getElement('count').textContent = `${tempos.length} of ${chosenLaps.length} laps selected`
  getElement('total').textContent =
    `${totalKm.toFixed(2)} km  ·  ${formatDuration(plan.sum)} selected`
  getElement('estimate').textContent = tempos.length
    ? `${formatDuration(plan.duration)} song · ${[...new Set([Math.min(...tempos), Math.max(...tempos)])].join('–')} BPM`
    : 'Choose at least one lap'

  const hasMissingMetrics = plan.parts.some((part) => !part.hr || !part.spm || !part.power)
  getElement('info').textContent = plan.tooLong
    ? 'Over five minutes. Select fewer laps or a faster tempo.'
    : hasMissingMetrics
      ? 'Missing metrics use style defaults.'
      : 'Each selected lap becomes a section.'

  getElement('generate').disabled = !mixApproved || !tempos.length || plan.tooLong
  getElement('compose').disabled = !tempos.length || plan.tooLong
}
