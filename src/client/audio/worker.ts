import { render, type Plan } from './render.js'
import { synthesizeVocalChops } from './synth.js'

self.onmessage = ({ data }: MessageEvent<Plan>) => {
  const wavBuffer = render(data, data.voice ? [] : synthesizeVocalChops(), (status) => {
    self.postMessage(status)
  })
  self.postMessage(wavBuffer, { transfer: [wavBuffer] })
}
