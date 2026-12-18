import type { SettingKey } from '../../shared/music.js'

type ElementMap = {
  audio: HTMLAudioElement
  download: HTMLAnchorElement
  trim: HTMLDetailsElement
} & Record<'file' | 'end' | 'from' | 'to' | 'endpoint' | 'key' | 'model', HTMLInputElement> &
  Record<
    'strava' | 'account' | 'generate' | 'apply' | 'main' | 'sync' | 'compose',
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
