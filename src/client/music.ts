import { render, type Plan } from './render.js'

// Short vowel-like tones synthesized from harmonics, without recorded speech.
export function chops() {
  return [730, 300, 530, 400, 600, 350].map((formant, i) =>
    Int16Array.from({ length: 11200 }, (_, n) => {
      const t = n / 32000,
        phase = 2 * Math.PI * ((140 + i * 12) * t - 30 * t * t)
      let v = 0
      for (let k = 1; k <= 18; k++) {
        const hz = k * (140 + i * 12)
        v +=
          Math.sin(phase * k) *
          (Math.exp(-(((hz - formant) / 170) ** 2)) +
            0.45 * Math.exp(-(((hz - 1300 - 160 * i) / 240) ** 2)))
      }
      return 6500 * v * Math.min(t * 80, 1) * Math.exp(-8 * t)
    }),
  )
}
self.onmessage = ({ data }: MessageEvent<Plan>) => {
  const out = render(data, data.voice ? [] : chops(), (text) => self.postMessage(text))
  self.postMessage(out, { transfer: [out] })
}
