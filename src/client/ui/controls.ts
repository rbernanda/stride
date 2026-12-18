import {
  AI_MIX_KEYS,
  MUSIC_OPTIONS,
  type AiMixSettings,
  type SettingKey,
  type Settings,
} from '../../shared/music.js'
import { createElement, getElement } from './dom.js'

const SETTING_KEYS = Object.keys(MUSIC_OPTIONS) as SettingKey[]

export function mountSoundControls(): void {
  const container = getElement('prefs')
  for (const key of SETTING_KEYS) {
    const { label: labelText, choices } = MUSIC_OPTIONS[key]
    const label = createElement('label')
    const select = createElement('select')
    label.textContent = labelText
    select.id = key
    choices.forEach((choice, index) => select.add(new Option(choice, String(index))))
    label.append(select)
    container.append(label)
  }
}

export function readSoundSettings(): Settings {
  return Object.fromEntries(
    SETTING_KEYS.map((key) => [key, Number(getElement(key).value)]),
  ) as Settings
}

export function applyAiMixSettings(mix: AiMixSettings): void {
  for (const key of AI_MIX_KEYS) {
    const value = mix[key]
    if (value !== undefined) {
      getElement(key).value = String(value)
    }
  }
}

export function applyTimingSetting(timingIndex: number): void {
  getElement('timing').value = String(timingIndex)
}
