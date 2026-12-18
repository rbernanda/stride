import { renderTrack, type Plan } from './render.js'
import { synthesizeVocalChops } from './synth.js'

export interface WorkerDoneMessage {
  type: 'done'
  wav: ArrayBuffer
  peaks: Float32Array
}

export interface WorkerProgressMessage {
  type: 'progress'
  status: string
}

export type WorkerResponse = WorkerDoneMessage | WorkerProgressMessage

self.onmessage = ({ data }: MessageEvent<Plan>) => {
  const { wav, peaks } = renderTrack(data, data.voice ? [] : synthesizeVocalChops(), (status) => {
    self.postMessage({ type: 'progress', status } satisfies WorkerProgressMessage)
  })
  self.postMessage({ type: 'done', wav, peaks } satisfies WorkerDoneMessage, {
    transfer: [wav, peaks.buffer],
  })
}
