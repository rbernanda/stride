import type { ArrangementPlan } from '../../shared/arrangement.js'
import { formatDuration, formatPace } from '../../shared/format.js'
import { LAP_MODE, LAP_MODE_LABELS, type Lap } from '../../shared/workout.js'
import type { ChartMetric } from '../state/store.js'
import { createButton, createElement, getElement } from './dom.js'

const METRIC_LABELS: Record<ChartMetric, string> = {
  hr: 'Heart rate',
  pace: 'Pace',
  cadence: 'Cadence',
  power: 'Power',
}

const DEFAULT_INSPECTOR_HINT = 'Select bars to include or exclude laps.'

const LEGEND_ITEMS: readonly { mode: number; label: string; colorVar: string }[] = [
  { mode: LAP_MODE.warmUp, label: 'Warm-up', colorVar: 'var(--mode-warmup)' },
  { mode: LAP_MODE.work, label: 'Work', colorVar: 'var(--mode-work)' },
  { mode: LAP_MODE.recovery, label: 'Recovery', colorVar: 'var(--mode-recovery)' },
  { mode: LAP_MODE.coolDown, label: 'Cool-down', colorVar: 'var(--mode-cooldown)' },
  { mode: LAP_MODE.unclassified, label: 'Lap', colorVar: 'var(--mode-work)' },
]

export function pickDefaultChartMetric(laps: Lap[]): ChartMetric {
  if (laps.some((lap) => lap[2] !== null && lap[2] > 0)) return 'hr'
  if (laps.some((lap) => lap[0] > 0.01 && lap[1] > 0)) return 'pace'
  if (laps.some((lap) => lap[3] !== null && lap[3] > 0)) return 'cadence'
  if (laps.some((lap) => lap[4] !== null && lap[4] > 0)) return 'power'
  return 'hr'
}

function computeBarPercent(lap: Lap, metric: ChartMetric): number {
  const [km, seconds, hr, spm, power] = lap
  switch (metric) {
    case 'pace': {
      if (!(km > 0.01 && seconds > 0)) return 26
      const secPerKm = seconds / km
      return Math.min(84, Math.max(16, ((460 - secPerKm) / 280) * 68 + 16))
    }
    case 'cadence':
      return Math.min(84, Math.max(16, (((spm || 160) - 125) / 75) * 68 + 16))
    case 'power':
      return Math.min(84, Math.max(16, (((power || 150) - 70) / 230) * 68 + 16))
    default:
      return Math.min(84, Math.max(16, ((hr || 110) - 65) * 0.71))
  }
}

function displayPace(km: number, seconds: number): string {
  const formatted = formatPace(km, seconds)
  return formatted === '—' ? '--' : formatted
}

function formatLapReadout(lap: Lap, index: number): string {
  const [km, seconds, hr, spm, power, mode] = lap
  const kind = LAP_MODE_LABELS[mode] || 'Lap'
  const pace = displayPace(km, seconds)
  const hrText = hr ? `${hr} bpm` : '-- bpm'
  const spmText = spm ? `${spm} spm` : '-- spm'
  const powerText = power ? ` · ${power} W` : ''
  const num = String(index + 1).padStart(2, '0')
  return `Lap ${num} · ${kind} · ${km.toFixed(2)} km · ${formatDuration(seconds)} · ${pace} · ${hrText} · ${spmText}${powerText}`
}

function renderModeLegend(laps: Lap[]): void {
  const legend = getElement('modeLegend')
  legend.replaceChildren()
  const presentModes = new Set(laps.map((lap) => lap[5]))

  for (const item of LEGEND_ITEMS) {
    if (!presentModes.has(item.mode)) continue
    const entry = createElement('span')
    const swatch = createElement('span')
    entry.className = 'legend-item'
    swatch.className = 'legend-swatch'
    swatch.style.background = item.colorVar
    swatch.setAttribute('aria-hidden', 'true')
    entry.append(swatch, item.label)
    legend.append(entry)
  }
}

export function setLapInspectorText(text?: string): void {
  getElement('lapInspector').textContent = text || DEFAULT_INSPECTOR_HINT
}

export function renderMetricTabs(
  activeMetric: ChartMetric,
  onSelect: (metric: ChartMetric) => void,
): void {
  const container = getElement('metricTabs')
  container.replaceChildren()

  const metrics: ChartMetric[] = ['hr', 'pace', 'cadence', 'power']
  for (const metric of metrics) {
    const button = createButton(METRIC_LABELS[metric], () => onSelect(metric))
    button.className = 'metric-tab'
    button.setAttribute('aria-pressed', String(metric === activeMetric))
    container.append(button)
  }
}

export function renderLapVisuals(
  laps: Lap[],
  metric: ChartMetric,
  onToggleLap: (index: number, nextValue?: boolean) => void,
): void {
  const chart = getElement('chart')
  const details = getElement('details')
  chart.setAttribute('aria-label', `Laps by ${METRIC_LABELS[metric].toLowerCase()}`)
  chart.replaceChildren()
  details.replaceChildren()

  renderModeLegend(laps)
  setLapInspectorText()

  laps.forEach((lap, index) => {
    const [km, seconds, hr, spm, power, mode] = lap
    const kind = LAP_MODE_LABELS[mode] || 'Lap'
    const pace = displayPace(km, seconds)
    const readout = formatLapReadout(lap, index)

    const bar = createButton('', () => onToggleLap(index))
    const fill = createElement('span')
    const numberTag = createElement('em')
    bar.className = 'bar'
    bar.dataset.mode = String(mode)
    fill.style.height = `${computeBarPercent(lap, metric)}%`
    numberTag.textContent = String(index + 1).padStart(2, '0')
    bar.append(fill, numberTag)
    bar.title = readout
    bar.setAttribute('aria-label', readout)
    bar.addEventListener('mouseenter', () => setLapInspectorText(readout))
    bar.addEventListener('focus', () => setLapInspectorText(readout))
    bar.addEventListener('mouseleave', () => setLapInspectorText())
    bar.addEventListener('blur', () => setLapInspectorText())
    chart.append(bar)

    const label = createElement('label')
    const checkbox = createElement('input')
    const titleWrap = createElement('span')
    const indexTag = createElement('span')
    const modeTag = createElement('span')
    const summary = createElement('small')

    label.className = 'lap'
    checkbox.type = 'checkbox'
    checkbox.onchange = () => onToggleLap(index, checkbox.checked)

    titleWrap.className = 'lap-title'
    indexTag.className = 'lap-index'
    indexTag.textContent = String(index + 1).padStart(2, '0')
    modeTag.className = 'lap-mode-tag'
    modeTag.textContent = kind
    titleWrap.append(indexTag, modeTag)

    const hrText = hr ? `${hr} bpm` : '-- bpm'
    const spmText = spm ? `${spm} spm` : '-- spm'
    summary.textContent = `${km.toFixed(2)} km · ${formatDuration(seconds)} · ${pace} · ${hrText} · ${spmText}${power ? ` · ${power} W` : ''}`
    label.append(checkbox, titleWrap, summary)
    details.append(label)
  })
}

export function setPlayingLapIndex(lapIndex: number | null): void {
  const chartChildren = getElement('chart').children
  for (let i = 0; i < chartChildren.length; i++) {
    if (lapIndex === i) {
      chartChildren[i].setAttribute('data-playing', 'true')
    } else {
      chartChildren[i].removeAttribute('data-playing')
    }
  }
}

export function syncLapSelectionSummary(chosenLaps: boolean[], plan: ArrangementPlan): void {
  const chartChildren = getElement('chart').children
  const detailChildren = getElement('details').children

  chosenLaps.forEach((selected, index) => {
    chartChildren[index]?.setAttribute('aria-pressed', String(selected))
    const checkbox =
      detailChildren[index]?.querySelector<HTMLInputElement>('input[type="checkbox"]')
    if (checkbox) checkbox.checked = selected
  })

  const tempos = plan.parts.map((part) => part.tempo)
  const totalKm = plan.parts.reduce((acc, part) => acc + part.km, 0)

  getElement('count').textContent = `${tempos.length} of ${chosenLaps.length} laps selected`
  getElement('total').textContent =
    `${totalKm.toFixed(2)} km · ${formatDuration(plan.sum)} selected`
  getElement('estimate').textContent = tempos.length
    ? `${formatDuration(plan.duration)} song · ${[...new Set([Math.min(...tempos), Math.max(...tempos)])].join('-')} BPM`
    : 'Choose at least one lap'

  const hasMissingMetrics = plan.parts.some((part) => !part.hr || !part.spm || !part.power)
  getElement('info').textContent = plan.tooLong
    ? 'Over five minutes. Select fewer laps or a faster tempo.'
    : hasMissingMetrics
      ? 'Missing metrics use style defaults.'
      : 'Each selected lap becomes a section.'

  getElement('generate').disabled = !tempos.length || plan.tooLong
  getElement('compose').disabled = !tempos.length || plan.tooLong
  getElement('autoMix').disabled = !tempos.length
}
