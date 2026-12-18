const WAV_HEADER_BYTES = 44
const NUM_CHANNELS = 2
const BITS_PER_SAMPLE = 16
const BYTES_PER_FRAME = NUM_CHANNELS * (BITS_PER_SAMPLE / 8)
const PCM_FORMAT = 1
const MASTER_GAIN = 24_100
const MASTER_DRIVE = 1.32

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i))
  }
}

/**
 * Encodes stereo floating-point buffers into a 16-bit little-endian PCM WAV
 * ArrayBuffer with soft saturation and a one-second tail fade.
 */
export function encodeStereoWav(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
): ArrayBuffer {
  const frameCount = left.length
  const dataBytes = frameCount * BYTES_PER_FRAME
  const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataBytes)
  const view = new DataView(buffer)
  const pcm = new Int16Array(buffer, WAV_HEADER_BYTES)

  writeAscii(view, 0, 'RIFF')
  writeAscii(view, 8, 'WAVEfmt ')
  writeAscii(view, 36, 'data')

  const uint32Fields: readonly [number, number][] = [
    [4, 36 + dataBytes],
    [16, 16],
    [24, sampleRate],
    [28, sampleRate * BYTES_PER_FRAME],
    [40, dataBytes],
  ]
  for (const [offset, value] of uint32Fields) {
    view.setUint32(offset, value, true)
  }

  const uint16Fields: readonly [number, number][] = [
    [20, PCM_FORMAT],
    [22, NUM_CHANNELS],
    [32, BYTES_PER_FRAME],
    [34, BITS_PER_SAMPLE],
  ]
  for (const [offset, value] of uint16Fields) {
    view.setUint16(offset, value, true)
  }

  for (let k = 0; k < frameCount; k++) {
    const gain = MASTER_GAIN * Math.min(1, (frameCount - k) / sampleRate)
    pcm[2 * k] = gain * Math.tanh(MASTER_DRIVE * left[k])
    pcm[2 * k + 1] = gain * Math.tanh(MASTER_DRIVE * right[k])
  }

  return buffer
}
