import type { SettingKey } from '../../shared/music.js'

type ElementMap = {
  audio: HTMLAudioElement
  waveform: HTMLCanvasElement
  download: HTMLAnchorElement
  trim: HTMLDetailsElement
  aiPanel: HTMLDetailsElement
  builderPanel: HTMLDetailsElement
  reelFormat: HTMLSelectElement
  reelLength: HTMLSelectElement
  reelAnchor: HTMLSelectElement
  reelTheme: HTMLSelectElement
} & Record<
  | 'file'
  | 'end'
  | 'from'
  | 'to'
  | 'endpoint'
  | 'aiKey'
  | 'model'
  | 'aiVibe'
  | 'buildName'
  | 'buildWarmUp'
  | 'buildReps'
  | 'buildWork'
  | 'buildCadence'
  | 'buildPace'
  | 'buildRecovery'
  | 'buildCoolDown',
  HTMLInputElement
> &
  Record<
    | 'strava'
    | 'account'
    | 'generate'
    | 'apply'
    | 'main'
    | 'sync'
    | 'compose'
    | 'autoMix'
    | 'remixBtn'
    | 'buildWorkout'
    | 'exportWorkoutJson'
    | 'reelBtn'
    | 'reelCancel'
    | 'compressedBtn'
    | 'themeToggle'
    | 'unitToggle'
    | 'loadSamples'
    | 'emptyUpload'
    | 'playToggle'
    | 'prevLap'
    | 'nextLap',
    HTMLButtonElement
  > &
  Record<SettingKey, HTMLSelectElement>

export function getElement<K extends string>(
  id: K,
): K extends keyof ElementMap ? ElementMap[K] : HTMLElement
export function getElement(id: string): HTMLElement {
  const element = document.getElementById(id)
  if (!element) throw new Error(`Missing element ${id}`)
  return element
}

export function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
): HTMLElementTagNameMap[K] {
  return document.createElement(tag)
}

export function createButton(text: string, onClick: () => void): HTMLButtonElement {
  const button = createElement('button')
  button.type = 'button'
  button.textContent = text
  button.onclick = onClick
  return button
}

export function setNotice(message: string): void {
  getElement('notice').textContent = message
}

export function getLocalIsoDate(now = new Date()): string {
  return new Date(+now - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}
