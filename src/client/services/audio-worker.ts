import type { ArrangementPlan } from '../../shared/arrangement.js'

export interface RenderCallbacks {
  onProgress: (message: string) => void
  onComplete: (wavBlobUrl: string) => void
  onError: (message: string) => void
}

/**
 * Coordinates the dedicated audio synthesis Web Worker and object URL lifecycle,
 * guaranteeing that stale or cancelled renders cannot overwrite active playback.
 */
export class AudioRenderController {
  private activeWorker: Worker | null = null
  private activeBlobUrl: string | null = null

  get isRendering(): boolean {
    return this.activeWorker !== null
  }

  cancel(): void {
    this.activeWorker?.terminate()
    this.activeWorker = null
    this.revokeBlobUrl()
  }

  start(plan: ArrangementPlan, callbacks: RenderCallbacks): void {
    this.cancel()

    const worker = new Worker('./music.js', { type: 'module' })
    this.activeWorker = worker

    worker.onerror = (event: unknown) => {
      if (this.activeWorker !== worker) return
      this.cancel()
      callbacks.onError(
        event instanceof Error ? event.message : 'Could not render. Try a shorter song.',
      )
    }

    worker.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
      if (this.activeWorker !== worker) return
      if (typeof data === 'string') {
        callbacks.onProgress(data)
        return
      }

      const url = URL.createObjectURL(new Blob([data], { type: 'audio/wav' }))
      this.activeBlobUrl = url
      worker.terminate()
      this.activeWorker = null
      callbacks.onComplete(url)
    }

    callbacks.onProgress('Preparing instruments…')
    worker.postMessage(plan)
  }

  private revokeBlobUrl(): void {
    if (this.activeBlobUrl) {
      URL.revokeObjectURL(this.activeBlobUrl)
      this.activeBlobUrl = null
    }
  }
}
