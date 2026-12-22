import { arrange, selectMainEfforts, type ArrangementPlan } from '../shared/arrangement.js'
import {
  formatDuration,
  formatErrorMessage,
  parseMinutesSeconds,
  type DistanceUnit,
} from '../shared/format.js'
import { MUSIC_OPTIONS, suggestAutoMix } from '../shared/music.js'
import { LAP_MODE, type Run } from '../shared/workout.js'
import { SAMPLE_RUNS } from './data/samples.js'
import { importRuns } from './importers/index.js'
import { suggestMix } from './services/ai.js'
import { createLocalApi } from './services/api.js'
import { AudioRenderController } from './services/audio-worker.js'
import {
  exportCompressedAudio,
  exportRunReel,
  type MediaExportResult,
  type ReelAnchor,
  type ReelFormat,
  type ReelTheme,
} from './services/reel-export.js'
import { createInitialState, type ChartMetric } from './state/store.js'
import {
  applyAiMixSettings,
  applyTimingSetting,
  mountSoundControls,
  readSoundSettings,
} from './ui/controls.js'
import { getElement, getLocalIsoDate, setNotice } from './ui/dom.js'
import {
  pickDefaultChartMetric,
  renderLapVisuals,
  renderMetricTabs,
  syncLapSelectionSummary,
  updateLapModeVisual,
} from './ui/lap-selector.js'
import {
  getActiveTrackContext,
  jumpRelativeLap,
  redrawWaveformForTheme,
  refreshPlayerTelemetry,
  resetPlayerUi,
  showRenderedTrack,
} from './ui/player.js'
import { renderRunList, setSelectedRunIndex } from './ui/run-list.js'
import { initThemeToggle } from './ui/theme.js'
import { getActiveUnit, initUnitToggle } from './ui/units.js'
import {
  buildWorkoutFromForm,
  downloadWorkoutJson,
  syncBuilderPaceUnit,
} from './ui/workout-builder.js'

const AI_ENDPOINT_STORAGE_KEY = 'stride.ai.endpoint'
const AI_MODEL_STORAGE_KEY = 'stride.ai.model'

const state = createInitialState()
const renderer = new AudioRenderController()
let mediaExportAbort: AbortController | null = null
let activeRunIndex = 0

const localApi = createLocalApi(() => {
  state.connected = false
  getElement('account').textContent = 'Connect COROS'
  getElement('range').hidden = true
  getElement('stravaPanel').hidden = !state.stravaEnabled
})

function cancelPendingAi(): void {
  state.aiAbortController?.abort()
  state.aiAbortController = null
  getElement('compose').disabled = false
}

function cancelPendingExport(): void {
  mediaExportAbort?.abort()
  mediaExportAbort = null
  getElement('reelBtn').disabled = false
  getElement('compressedBtn').disabled = false
  getElement('reelCancel').hidden = true
}

function invalidateRender(): void {
  cancelPendingExport()
  renderer.cancel()
  resetPlayerUi()
}

function currentPlan(): ArrangementPlan {
  if (!state.activeRun) throw new Error('No active run selected.')
  return arrange(state.activeRun.laps, state.chosenLaps, readSoundSettings(), state.variation)
}

function syncRemixButton(): void {
  const button = getElement('remixBtn')
  button.textContent = state.variation > 0 ? `Remix #${state.variation + 1}` : 'Remix'
  button.disabled = !state.activeRun || !state.chosenLaps.some(Boolean)
}

function syncMainButton(): void {
  const mainButton = getElement('main')
  const hasWork = Boolean(state.activeRun?.laps.some((lap) => lap[5] === LAP_MODE.work))
  mainButton.disabled = !hasWork
  mainButton.title = hasWork ? '' : 'No work laps tagged'
}

function refreshSelection(shouldClearMixStatus = false): void {
  if (!state.activeRun) return
  if (shouldClearMixStatus) {
    cancelPendingAi()
    getElement('mixStatus').textContent = ''
  }
  invalidateRender()
  syncLapSelectionSummary(state.chosenLaps, currentPlan(), state.unit)
  syncRemixButton()
}

function renderActiveLapsDom(): void {
  if (!state.activeRun) return
  renderMetricTabs(state.chartMetric, (metric: ChartMetric) => {
    state.chartMetric = metric
    drawActiveRunLaps(false)
  })
  renderLapVisuals(
    state.activeRun.laps,
    state.chartMetric,
    state.unit,
    (index, explicitValue) => {
      state.chosenLaps[index] = explicitValue ?? !state.chosenLaps[index]
      refreshSelection(true)
    },
    (index, nextMode) => {
      if (!state.activeRun?.laps[index]) return
      state.activeRun.laps[index][5] = nextMode
      syncMainButton()
      updateLapModeVisual(state.activeRun.laps, index, state.unit)
      refreshSelection(true)
    },
  )
}

function drawActiveRunLaps(shouldClearMixStatus = true): void {
  if (!state.activeRun) return
  renderActiveLapsDom()
  refreshSelection(shouldClearMixStatus)
}

function selectMainLaps(): void {
  if (!state.activeRun) return
  state.chosenLaps = selectMainEfforts(state.activeRun.laps)
  drawActiveRunLaps()
}

function handleAutoMix(): void {
  if (!state.activeRun) return
  cancelPendingAi()
  const mix = suggestAutoMix(state.activeRun.laps, state.chosenLaps)
  applyAiMixSettings(mix)
  getElement('mixStatus').textContent = mix.note
  refreshSelection(false)
}

function handleRemix(): void {
  if (!state.activeRun || !state.chosenLaps.some(Boolean)) return
  state.variation++
  getElement('mixStatus').textContent =
    `Variation #${state.variation + 1} queued — click Generate song to render.`
  refreshSelection(false)
}

function handleUnitChange(nextUnit: DistanceUnit, previousUnit: DistanceUnit): void {
  state.unit = nextUnit
  syncBuilderPaceUnit(nextUnit, previousUnit)
  renderRunList(
    state.runs,
    state.sourceLabel,
    (index) => {
      void selectRun(index)
    },
    state.unit,
  )
  if (state.runs.length) setSelectedRunIndex(activeRunIndex)
  if (state.activeRun) {
    renderActiveLapsDom()
    syncLapSelectionSummary(state.chosenLaps, currentPlan(), state.unit)
    syncRemixButton()
    refreshPlayerTelemetry()
  }
}

function setStageView(view: 'studio' | 'loading' | 'empty'): void {
  getElement('studio').hidden = view !== 'studio'
  getElement('loadingState').hidden = view !== 'loading'
  getElement('emptyState').hidden = view !== 'empty'
}

function showRuns(runs: Run[], label: string): void {
  state.requestVersion++
  invalidateRender()
  state.runs = runs
  state.sourceLabel = label
  state.activeRun = null
  state.variation = 0
  cancelPendingAi()
  getElement('mixStatus').textContent = ''
  setNotice('')

  renderRunList(
    runs,
    label,
    (index) => {
      void selectRun(index)
    },
    state.unit,
  )

  if (runs.length) {
    setStageView('studio')
    void selectRun(0)
  } else {
    setStageView('empty')
  }
}

async function selectRun(index: number): Promise<void> {
  const target = state.runs[index]
  if (!target) return

  activeRunIndex = index
  const requestId = ++state.requestVersion
  state.variation = 0
  cancelPendingAi()
  getElement('mixStatus').textContent = ''
  invalidateRender()
  setNotice('')
  setSelectedRunIndex(index)

  try {
    if (!target.laps) {
      setStageView('loading')
      const loaded = await localApi.fetchLaps(target)
      target.laps = loaded.laps
      if (loaded.device !== undefined) target.device = loaded.device
    }

    if (state.requestVersion !== requestId) return

    setNotice('')
    state.activeRun = {
      ...target,
      laps: target.laps.map((lap) => [...lap] as typeof lap),
    }
    state.chartMetric = pickDefaultChartMetric(state.activeRun.laps)

    const runSeconds = target.seconds ?? 0
    const trimPanel = getElement('trim')
    trimPanel.hidden = !(runSeconds > 0)
    trimPanel.open = false
    getElement('span').textContent =
      `Elapsed minutes and seconds, including pauses. Full run ${formatDuration(runSeconds)}.`
    getElement('from').value = '0:00'
    getElement('to').value = formatDuration(runSeconds)
    getElement('date').textContent = target.date

    const originHint = getElement('origin')
    originHint.hidden = target.source !== 'strava'
    originHint.textContent =
      target.source === 'strava'
        ? `Strava${target.device ? ` · ${target.device}` : ''} · AI receives no run data`
        : ''

    getElement('name').textContent = target.name
    setStageView('studio')

    syncMainButton()
    selectMainLaps()
  } catch (error) {
    if (state.requestVersion === requestId) {
      setStageView('empty')
      setNotice(formatErrorMessage(error))
    }
  }
}

async function handleApplyTimeWindow(): Promise<void> {
  const activeRun = state.activeRun
  if (!activeRun?.index) return

  const fromSeconds = parseMinutesSeconds(getElement('from').value)
  const toSeconds = parseMinutesSeconds(getElement('to').value)
  if (!(fromSeconds >= 0 && toSeconds > fromSeconds && toSeconds <= (activeRun.seconds ?? 0))) {
    setNotice('Enter a valid range in minutes and seconds, such as 2:00 to 5:30.')
    return
  }

  const requestId = state.requestVersion
  const applyButton = getElement('apply')
  applyButton.disabled = true
  setNotice('Reading COROS interval…')

  try {
    const laps = await localApi.fetchWindowLaps(activeRun.index, fromSeconds, toSeconds)
    if (requestId !== state.requestVersion) return
    activeRun.laps = laps
    state.chosenLaps = laps.map(() => true)
    state.chartMetric = pickDefaultChartMetric(laps)
    syncMainButton()
    getElement('date').textContent =
      `${activeRun.date} · ${formatDuration(fromSeconds)} – ${formatDuration(toSeconds)}`
    setNotice('')
    drawActiveRunLaps()
  } catch (error) {
    if (requestId === state.requestVersion) setNotice(formatErrorMessage(error))
  } finally {
    applyButton.disabled = false
  }
}

async function handleComposeAiMix(): Promise<void> {
  if (!state.activeRun) return
  cancelPendingAi()
  invalidateRender()

  const plan = currentPlan()
  if (!plan.parts.length || plan.tooLong) return

  const endpointInput = getElement('endpoint')
  const modelInput = getElement('model')
  const keyInput = getElement('aiKey')
  const vibeInput = getElement('aiVibe')
  const statusEl = getElement('mixStatus')

  if (!endpointInput.value || !endpointInput.checkValidity() || !modelInput.value.trim()) {
    statusEl.textContent = 'Enter your API base URL and model name.'
    return
  }

  try {
    sessionStorage.setItem(AI_ENDPOINT_STORAGE_KEY, endpointInput.value)
    sessionStorage.setItem(AI_MODEL_STORAGE_KEY, modelInput.value.trim())
  } catch {
    // Ignore storage unavailability in private contexts
  }

  const controller = new AbortController()
  state.aiAbortController = controller
  getElement('compose').disabled = true
  statusEl.textContent = 'Asking your model…'

  try {
    const pendingMix = suggestMix(
      endpointInput.value,
      keyInput.value,
      modelInput.value,
      state.activeRun.source === 'strava' ? null : plan,
      controller.signal,
      vibeInput.value,
    )
    keyInput.value = ''
    const mix = await pendingMix
    if (state.aiAbortController !== controller) return

    applyAiMixSettings(mix)
    refreshSelection(false)
    statusEl.textContent = mix.note
      ? `Mix ready. ${mix.note}`
      : 'Mix ready. Adjust your sound or generate the song.'
  } catch (error) {
    if (state.aiAbortController === controller) {
      statusEl.textContent =
        error instanceof TypeError
          ? 'Cannot reach this endpoint. Check the URL and browser access (CORS).'
          : formatErrorMessage(error)
    }
  } finally {
    if (state.aiAbortController === controller) {
      state.aiAbortController = null
      getElement('compose').disabled = currentPlan().tooLong
    }
  }
}

function handleGenerateSong(): void {
  if (!state.activeRun || renderer.isRendering) return
  const plan = currentPlan()
  if (!plan.parts.length || plan.tooLong) return

  invalidateRender()
  const activeRunName = state.activeRun.name
  const activeRunDate = state.activeRun.date
  getElement('generate').disabled = true

  renderer.start(plan, {
    onProgress: (text) => {
      getElement('progress').textContent = text
    },
    onComplete: ({ wavBlobUrl, wavBlob, peaks }) => {
      showRenderedTrack({
        runName: activeRunName,
        runDate: activeRunDate,
        plan,
        wavBlobUrl,
        wavBlob,
        peaks,
      })
    },
    onError: (message) => {
      resetPlayerUi()
      getElement('progress').textContent = message
      getElement('generate').disabled = false
    },
  })
}

function triggerDownload(result: MediaExportResult): void {
  const url = URL.createObjectURL(result.blob)
  const link = document.createElement('a')
  link.href = url
  link.download = result.filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 5_000)
}

async function handleExportReel(): Promise<void> {
  const ctx = getActiveTrackContext()
  if (!ctx) return
  cancelPendingExport()

  const format = (
    getElement('reelFormat').value === 'vertical' ? 'vertical' : 'square'
  ) as ReelFormat
  const lengthRaw = getElement('reelLength').value
  const maxSeconds = lengthRaw === 'full' ? null : Number(lengthRaw)
  const anchorRaw = getElement('reelAnchor').value
  const anchor: ReelAnchor = anchorRaw === 'playhead' || anchorRaw === 'start' ? anchorRaw : 'peak'
  const theme: ReelTheme = getElement('reelTheme').value === 'light' ? 'light' : 'dark'
  const playheadSec = getElement('audio').currentTime || 0

  const controller = new AbortController()
  mediaExportAbort = controller
  getElement('reelBtn').disabled = true
  getElement('compressedBtn').disabled = true
  getElement('reelCancel').hidden = false

  try {
    const result = await exportRunReel({
      runName: ctx.runName,
      runDate: ctx.runDate,
      plan: ctx.plan,
      wavBlob: ctx.wavBlob,
      peaks: ctx.peaks,
      format,
      maxSeconds: Number.isFinite(maxSeconds) ? maxSeconds : null,
      anchor,
      playheadSec,
      theme,
      metric: state.chartMetric,
      unit: state.unit,
      signal: controller.signal,
      onProgress: (message) => {
        getElement('reelStatus').textContent = message
      },
    })
    triggerDownload(result)
    getElement('reelStatus').textContent = `Downloaded ${result.filename}.`
  } catch (error) {
    getElement('reelStatus').textContent = formatErrorMessage(error, 'Could not export Run Reel.')
  } finally {
    if (mediaExportAbort === controller) {
      mediaExportAbort = null
      getElement('reelBtn').disabled = false
      getElement('compressedBtn').disabled = false
      getElement('reelCancel').hidden = true
    }
  }
}

async function handleExportCompressedAudio(): Promise<void> {
  const ctx = getActiveTrackContext()
  if (!ctx) return
  cancelPendingExport()

  const controller = new AbortController()
  mediaExportAbort = controller
  getElement('reelBtn').disabled = true
  getElement('compressedBtn').disabled = true
  getElement('reelCancel').hidden = false

  try {
    const genreLabel = MUSIC_OPTIONS.genre.choices[ctx.plan.genre]
    const result = await exportCompressedAudio(
      ctx.wavBlob,
      ctx.runName,
      genreLabel,
      ctx.plan.duration,
      controller.signal,
      (message) => {
        getElement('reelStatus').textContent = message
      },
    )
    triggerDownload(result)
    getElement('reelStatus').textContent = `Downloaded ${result.filename}.`
  } catch (error) {
    getElement('reelStatus').textContent = formatErrorMessage(
      error,
      'Could not export compressed audio.',
    )
  } finally {
    if (mediaExportAbort === controller) {
      mediaExportAbort = null
      getElement('reelBtn').disabled = false
      getElement('compressedBtn').disabled = false
      getElement('reelCancel').hidden = true
    }
  }
}

async function importWorkoutFile(file: File): Promise<void> {
  const requestId = ++state.requestVersion
  try {
    setNotice('Reading workout…')
    const sessions = await importRuns(file)
    if (requestId === state.requestVersion) showRuns(sessions, 'Imported · local only')
  } catch (error) {
    if (requestId === state.requestVersion) setNotice(formatErrorMessage(error))
  }
}

async function handleFileImport(): Promise<void> {
  const fileInput = getElement('file')
  try {
    const file = fileInput.files?.[0]
    if (!file) return
    await importWorkoutFile(file)
  } finally {
    fileInput.value = ''
  }
}

function handleBuildPacerWorkout(): void {
  try {
    setNotice('')
    const session = buildWorkoutFromForm(state.unit)
    showRuns([session], 'Workout pacer · local only')
    if (state.activeRun) {
      state.chosenLaps = state.activeRun.laps.map(() => true)
      applyTimingSetting(1) // Match cadence
      drawActiveRunLaps(false)
      getElement('mixStatus').textContent =
        'Pacer workout loaded with all laps selected and tempo locked to target cadence.'
    }
  } catch (error) {
    setNotice(formatErrorMessage(error, 'Check your workout pacer inputs.'))
  }
}

function handleExportPacerJson(): void {
  try {
    setNotice('')
    const session = buildWorkoutFromForm(state.unit)
    downloadWorkoutJson(session)
  } catch (error) {
    setNotice(formatErrorMessage(error, 'Check your workout pacer inputs.'))
  }
}

async function handleSyncRuns(): Promise<void> {
  const requestId = ++state.requestVersion
  const syncButton = getElement('sync')
  setNotice('Loading runs…')
  syncButton.disabled = true

  try {
    const runs = await localApi.fetchRuns(getElement('end').value)
    if (requestId === state.requestVersion) {
      const prefix = runs[0]?.source === 'strava' ? 'Strava' : 'Connected runs'
      showRuns(runs, `${prefix} · 30-day window`)
    }
  } catch (error) {
    if (state.requestVersion === requestId) setNotice(formatErrorMessage(error))
  } finally {
    syncButton.disabled = false
  }
}

async function handleAccountAction(authPath: '/connect' | '/strava/connect'): Promise<void> {
  const stravaButton = getElement('strava')
  const accountButton = getElement('account')
  stravaButton.disabled = true
  accountButton.disabled = true

  try {
    if (state.connected) {
      await localApi.logout()
      location.replace('/')
    } else {
      const redirectUrl = await localApi.startAuth(authPath)
      location.assign(redirectUrl)
    }
  } catch (error) {
    setNotice(formatErrorMessage(error))
    stravaButton.disabled = false
    accountButton.disabled = false
  }
}

function restoreSavedAiFields(): void {
  try {
    const savedEndpoint = sessionStorage.getItem(AI_ENDPOINT_STORAGE_KEY)
    const savedModel = sessionStorage.getItem(AI_MODEL_STORAGE_KEY)
    if (savedEndpoint) getElement('endpoint').value = savedEndpoint
    if (savedModel) getElement('model').value = savedModel
  } catch {
    // Ignore storage unavailability
  }
}

function bindDragAndDrop(): void {
  let dragDepth = 0
  document.addEventListener('dragenter', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    dragDepth++
    document.body.classList.add('drag-over')
  })
  document.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
  })
  document.addEventListener('dragleave', () => {
    if (dragDepth > 0 && --dragDepth === 0) {
      document.body.classList.remove('drag-over')
    }
  })
  document.addEventListener('drop', (event) => {
    dragDepth = 0
    document.body.classList.remove('drag-over')
    const file = event.dataTransfer?.files?.[0]
    if (!file) return
    event.preventDefault()
    void importWorkoutFile(file)
  })
}

function bindKeyboardShortcuts(): void {
  document.addEventListener('keydown', (event) => {
    if (getElement('player').hidden) return
    const target = event.target as HTMLElement | null
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'SELECT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'BUTTON' ||
        target.tagName === 'A')
    ) {
      return
    }

    if (event.code === 'Space') {
      event.preventDefault()
      const audio = getElement('audio')
      if (audio.paused) {
        void audio.play().catch(() => {})
      } else {
        audio.pause()
      }
    } else if (event.code === 'ArrowLeft') {
      event.preventDefault()
      jumpRelativeLap(-1)
    } else if (event.code === 'ArrowRight') {
      event.preventDefault()
      jumpRelativeLap(1)
    }
  })
}

function initializeLocalMode(): void {
  if (!document.documentElement.hasAttribute('data-local')) return

  getElement('account').hidden = false
  void localApi
    .fetchStatus()
    .then((status) => {
      state.stravaEnabled = Boolean(status.stravaEnabled)
      getElement('stravaPanel').hidden = !state.stravaEnabled || status.connected
      if (status.connected) {
        state.connected = true
        getElement('account').textContent = status.stravaConnected
          ? 'Disconnect Strava'
          : 'Disconnect COROS'
        getElement('range').hidden = false
        void handleSyncRuns()
      }
    })
    .catch((error) => setNotice(formatErrorMessage(error)))

  if (location.search) {
    setNotice('Sign-in was cancelled or incomplete. Please try again.')
    history.replaceState({}, '', '/')
  }
}

function bindEvents(): void {
  getElement('restore').onclick = () => {
    const index = state.runs.findIndex((item) => item.index === state.activeRun?.index)
    if (index >= 0) void selectRun(index)
  }
  getElement('apply').onclick = () => void handleApplyTimeWindow()
  getElement('prefs').onchange = () => {
    if (state.activeRun) refreshSelection(false)
  }
  getElement('main').onclick = selectMainLaps
  getElement('all').onclick = () => {
    state.chosenLaps.fill(true)
    refreshSelection(true)
  }
  getElement('none').onclick = () => {
    state.chosenLaps.fill(false)
    refreshSelection(true)
  }
  getElement('autoMix').onclick = handleAutoMix
  getElement('remixBtn').onclick = handleRemix
  getElement('compose').onclick = () => void handleComposeAiMix()
  getElement('generate').onclick = handleGenerateSong
  getElement('reelBtn').onclick = () => void handleExportReel()
  getElement('reelCancel').onclick = cancelPendingExport
  getElement('compressedBtn').onclick = () => void handleExportCompressedAudio()
  getElement('buildWorkout').onclick = handleBuildPacerWorkout
  getElement('exportWorkoutJson').onclick = handleExportPacerJson
  getElement('upload').onclick = () => getElement('file').click()
  getElement('emptyUpload').onclick = () => getElement('file').click()
  getElement('loadSamples').onclick = () => showRuns(SAMPLE_RUNS, 'Sample runs')
  getElement('file').onchange = () => void handleFileImport()
  getElement('sync').onclick = () => void handleSyncRuns()
  getElement('account').onclick = () => void handleAccountAction('/connect')
  getElement('strava').onclick = () => void handleAccountAction('/strava/connect')
}

function bootstrap(): void {
  initThemeToggle(() => redrawWaveformForTheme())
  initUnitToggle((nextUnit, prevUnit) => handleUnitChange(nextUnit, prevUnit))
  state.unit = getActiveUnit()
  syncBuilderPaceUnit(state.unit, state.unit === 'mi' ? 'km' : undefined)
  mountSoundControls()
  restoreSavedAiFields()
  bindEvents()
  bindDragAndDrop()
  bindKeyboardShortcuts()
  getElement('end').value = getLocalIsoDate()
  showRuns(SAMPLE_RUNS, 'Sample runs')
  initializeLocalMode()
}

bootstrap()
