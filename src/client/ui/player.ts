import type { ArrangementPlan } from '../../shared/arrangement.js'
import { MUSIC_OPTIONS } from '../../shared/music.js'
import { createButton, getElement, setNotice } from './dom.js'

export function resetPlayerUi(): void {
  getElement('progress').textContent = ''
  const audio = getElement('audio')
  audio.pause()
  audio.removeAttribute('src')
  audio.load()
  getElement('download').removeAttribute('href')
  getElement('player').hidden = true
}

export function showRenderedTrack(runName: string, plan: ArrangementPlan, wavUrl: string): void {
  const audio = getElement('audio')
  const download = getElement('download')
  const jumpContainer = getElement('jump')

  audio.src = wavUrl
  download.href = wavUrl
  download.download = 'Stride.wav'
  getElement('track').textContent = `${runName} · ${MUSIC_OPTIONS.genre.choices[plan.genre]}`

  jumpContainer.replaceChildren()
  plan.parts.forEach((part) => {
    jumpContainer.append(
      createButton(`Lap ${part.i + 1} · ${part.tempo}`, () => {
        audio.currentTime = part.start
        void audio.play().catch((error: unknown) => {
          if (!(error instanceof DOMException && error.name === 'AbortError')) {
            setNotice('Playback failed. Use the audio controls to retry.')
          }
        })
      }),
    )
  })

  const player = getElement('player')
  player.hidden = false
  getElement('generate').disabled = false
  getElement('progress').textContent = 'Ready. Jump to a lap below or download the full song.'
  player.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}
