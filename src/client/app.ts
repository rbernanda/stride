import { arrange, selectMainEfforts, type ArrangementPlan } from '../shared/arrangement.js'
import { formatDuration, formatErrorMessage, parseMinutesSeconds } from '../shared/format.js'
import { LAP_MODE, type Run } from '../shared/workout.js'
import { SAMPLE_RUNS } from './data/samples.js'
import { importRuns } from './importers/index.js'
import { suggestMix } from './services/ai.js'
import { createLocalApi } from './services/api.js'
import { AudioRenderController } from './services/audio-worker.js'
import { createInitialState } from './state/store.js'
import { applyAiMixSettings, mountSoundControls, readSoundSettings } from './ui/controls.js'
import { getElement, getLocalIsoDate, setNotice } from './ui/dom.js'
import { renderLapVisuals, syncLapSelectionSummary } from './ui/lap-selector.js'
import { resetPlayerUi, showRenderedTrack } from './ui/player.js'
import { renderRunList, setSelectedRunIndex } from './ui/run-list.js'

const state = createInitialState()
const renderer = new AudioRenderController()

const localApi = createLocalApi(() => {
  state.connected = false
  getElement('account').textContent = 'Connect COROS'
  getElement('range').hidden = true
  getElement('stravaPanel').hidden = !state.stravaEnabled
})

function resetMixApproval(): void {
  state.aiAbortController?.abort()
  state.aiAbortController = null
  state.mixApproved = false
  getElement('compose').disabled = false
  getElement('mixStatus').textContent = ''
  getElement('generate').disabled = true
}

function invalidateRender(): void {
  renderer.cancel()
  resetPlayerUi()
}

function currentPlan(): ArrangementPlan {
  if (!state.activeRun) throw new Error('No active run selected.')
  return arrange(state.activeRun.laps, state.chosenLaps, readSoundSettings())
}

function refreshSelection(shouldResetMix = true): void {
  if (!state.activeRun) return
  if (shouldResetMix) resetMixApproval()
  invalidateRender()
  syncLapSelectionSummary(state.chosenLaps, currentPlan(), state.mixApproved)
}

function drawActiveRunLaps(): void {
  if (!state.activeRun) return
  renderLapVisuals(state.activeRun.laps, (index, explicitValue) => {
    state.chosenLaps[index] = explicitValue ?? !state.chosenLaps[index]
    refreshSelection()
  })
  refreshSelection()
}

function selectMainLaps(): void {
  if (!state.activeRun) return
  state.chosenLaps = selectMainEfforts(state.activeRun.laps)
  drawActiveRunLaps()
}

function showRuns(runs: Run[], label: string): void {
  state.requestVersion++
  invalidateRender()
  state.runs = runs
  state.activeRun = null
  resetMixApproval()
  getElement('studio').hidden = true

  renderRunList(runs, label, (index) => {
    void selectRun(index)
  })

  if (runs.length) {
    void selectRun(0)
  } else {
    setNotice('No runs in this period. Try a different end date.')
  }
}

async function selectRun(index: number): Promise<void> {
  const target = state.runs[index]
  if (!target) return

  const requestId = ++state.requestVersion
  resetMixApproval()
  invalidateRender()
  getElement('studio').hidden = true
  setNotice('')
  setSelectedRunIndex(index)

  try {
    if (!target.laps) {
      setNotice('Loading recorded laps…')
      const loaded = await localApi.fetchLaps(target)
      target.laps = loaded.laps
      if (loaded.device !== undefined) target.device = loaded.device
    }

    if (state.requestVersion !== requestId) return

    setNotice('')
    state.activeRun = { ...target, laps: target.laps }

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
    getElement('studio').hidden = false

    const mainButton = getElement('main')
    mainButton.disabled = !target.laps.some((lap) => lap[5] === LAP_MODE.work)
    mainButton.title = mainButton.disabled ? 'No work laps tagged' : ''

    selectMainLaps()
  } catch (error) {
    if (state.requestVersion === requestId) setNotice(formatErrorMessage(error))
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
    getElement('main').disabled = true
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
  resetMixApproval()
  invalidateRender()

  const plan = currentPlan()
  if (!plan.parts.length || plan.tooLong) return

  const endpointInput = getElement('endpoint')
  const modelInput = getElement('model')
  const keyInput = getElement('key')
  const statusEl = getElement('mixStatus')

  if (!endpointInput.value || !endpointInput.checkValidity() || !modelInput.value.trim()) {
    statusEl.textContent = 'Enter your API base URL and model name.'
    return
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
    )
    keyInput.value = ''
    const mix = await pendingMix
    if (state.aiAbortController !== controller) return

    applyAiMixSettings(mix)
    state.mixApproved = true
    refreshSelection(false)
    statusEl.textContent = 'Mix ready. Adjust your sound or generate the song.'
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
  if (!state.activeRun || !state.mixApproved || renderer.isRendering) return
  invalidateRender()

  const activeRunName = state.activeRun.name
  const plan = currentPlan()
  getElement('generate').disabled = true

  renderer.start(plan, {
    onProgress: (text) => {
      getElement('progress').textContent = text
    },
    onComplete: (wavUrl) => {
      showRenderedTrack(activeRunName, plan, wavUrl)
    },
    onError: (message) => {
      resetPlayerUi()
      getElement('progress').textContent = message
      getElement('generate').disabled = false
    },
  })
}

async function handleFileImport(): Promise<void> {
  const fileInput = getElement('file')
  const requestId = ++state.requestVersion
  try {
    const file = fileInput.files?.[0]
    if (!file) return
    setNotice('Reading workout…')
    const sessions = await importRuns(file)
    if (requestId === state.requestVersion) showRuns(sessions, 'Imported · local only')
  } catch (error) {
    if (requestId === state.requestVersion) setNotice(formatErrorMessage(error))
  } finally {
    fileInput.value = ''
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
    if (state.activeRun) refreshSelection(Boolean(state.aiAbortController))
  }
  getElement('main').onclick = selectMainLaps
  getElement('all').onclick = () => {
    state.chosenLaps.fill(true)
    refreshSelection()
  }
  getElement('none').onclick = () => {
    state.chosenLaps.fill(false)
    refreshSelection()
  }
  getElement('compose').onclick = () => void handleComposeAiMix()
  getElement('generate').onclick = handleGenerateSong
  getElement('upload').onclick = () => getElement('file').click()
  getElement('file').onchange = () => void handleFileImport()
  getElement('sync').onclick = () => void handleSyncRuns()
  getElement('account').onclick = () => void handleAccountAction('/connect')
  getElement('strava').onclick = () => void handleAccountAction('/strava/connect')
}

function bootstrap(): void {
  mountSoundControls()
  bindEvents()
  getElement('end').value = getLocalIsoDate()
  showRuns(SAMPLE_RUNS, 'Sample runs')
  initializeLocalMode()
}

bootstrap()
