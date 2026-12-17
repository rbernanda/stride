import type { arrange } from './arrangement.js'
import { maxDuration } from './model.js'
export type Plan = ReturnType<typeof arrange>
// Render each selected lap in order. All synthesis happens in a dedicated browser worker.
export function render(p: Plan, voices: Int16Array[], progress: (text: string) => void = () => {}) {
  if (!(p.duration > 2 && p.duration <= maxDuration))
    throw Error('Select fewer laps to fit the five-minute render limit.')
  const S = 32000,
    N = Math.ceil(S * p.duration),
    L = new Float32Array(N),
    R = new Float32Array(N)
  const { sin, exp, PI, tanh, min, max } = Math,
    tau = 2 * PI,
    hz = (m: number) => 440 * 2 ** ((m - 69) / 12)
  let seed = 37447
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1
  const samples = voices.map((x) => {
    let i = 0,
      j = x.length - 1,
      peak = 0
    for (const n of x) peak = max(peak, Math.abs(n))
    while (i < j && Math.abs(x[i]) < peak * 0.025) i++
    while (j > i && Math.abs(x[j]) < peak * 0.025) j--
    return Float32Array.from(x.slice(max(0, i - 250), j + 130), (v) => tanh((2.7 * v) / peak))
  })
  function sound(
    start: number,
    d: number,
    pan: number,
    fn: (t: number, r: number, k: number) => number,
  ) {
    const a = Math.round(start * S),
      n = min(N - a, Math.floor(d * S))
    for (let k = 0; k < n; k++) {
      const y = fn(k / S, k / n, k) * min(1, (n - k) / 180)
      L[a + k] += y * (1 - pan)
      R[a + k] += y * (1 + pan)
    }
  }
  const g = p.genre,
    E = [1, 0.78, 0.53][p.energy],
    amp = [0.46, 0.35, 0.25][p.bass]
  let bar = 0
  function kick(s: number, v: number) {
    sound(
      s,
      0.4,
      0,
      (t) =>
        v *
        (0.83 * sin(tau * (49 * t + 2.85 * (1 - exp(-43 * t)))) * exp(-12 * t) +
          0.14 * rand() * exp(-250 * t)),
    )
  }
  function clap(s: number, v: number) {
    for (const delay of [0, 0.014, 0.026])
      sound(
        s + delay,
        0.21,
        delay * 14 - 0.15,
        (t) => v * (delay ? 0.12 : 0.32) * (rand() + 0.5 * sin(tau * 185 * t)) * exp(-21 * t),
      )
  }
  function hat(s: number, v: number, pan: number, d = 0.021) {
    let last = 0
    sound(s, 0.18, pan, (t) => {
      const a = rand(),
        y = a - last
      last = a
      return v * y * exp(-t / d)
    })
  }
  function note(s: number, m: number, d: number, v: number, pan: number, pad = false) {
    const w = tau * hz(m)
    sound(s, d, pan, (t, r) => {
      const q = w * t
      const y = pad
        ? sin(q) + 0.6 * sin(q * 1.004) + 0.3 * sin(q * 2.002)
        : sin(q + 1.8 * sin(q * 2.003) * exp(-9 * t)) + 0.36 * sin(q * 1.006) + 0.24 * sin(q * 3)
      return v * y * min(1, t * (pad ? 7 : 330)) * exp(-(pad ? 1.8 : 4) * r)
    })
  }
  for (const [index, x] of p.parts.entries()) {
    progress('Rendering lap ' + (x.i + 1) + ' · ' + (index + 1) + ' of ' + p.parts.length)
    const b = 60 / x.tempo,
      force = min(1.4, max(0.5, (x.power || 170) / 175)),
      speed = x.km ? min(1.35, max(0.6, (340 * x.km) / x.sec)) : 1
    const pitch = Math.round(max(-6, min(6, ((x.hr || 155) - 155) / 3)))
    const stop = x.start + x.duration
    function vox(s: number, i: number, shift: number, len: number, volume: number) {
      if (!samples.length) return
      const a = samples[i],
        rate = 2 ** ((pitch + shift) / 12)
      for (const [delay, v, pan] of [
        [0, 1, 0],
        [0.75, 0.31, -0.4],
        [1.5, 0.12, 0.5],
      ])
        sound(
          s + delay * b,
          min(a.length / S / rate, b * len),
          pan,
          (_t, _r, k) => a[Math.floor(k * rate)] * volume * v,
        )
    }
    for (let s = x.start; s < stop - 0.0001; s += 4 * b, bar++) {
      const z = bar % 4,
        root = [29, 25, 32, 27][z],
        ch = [root + 24, root + [27, 28, 28, 28][z], root + 31, root + 34]
      const last = s + 4 * b >= stop - 0.001,
        first = s === x.start,
        thin = g === 4 || (bar % 16 === 12 && !first)
      const at = (h: number) => s + h * b
      if (first) sound(s, 1.25, 0.25, (t) => 0.067 * rand() * exp(-3 * t))
      const hits = thin
        ? [0]
        : [
            [
              [0, 1.5, 2.75],
              [0, 0.75, 1.75, 3.5],
              [0, 1.5, 2.5, 3.25],
              [0, 1.25, 2.75, 3.5],
            ][z],
            z % 2 ? [0, 0.75, 2.5] : [0, 2.5],
            [0, 1, 2, 3],
            [0, 2, 2.75],
            [0],
          ][g]
      for (const [j, h] of hits.entries()) {
        if (at(h) >= stop - 0.001) break
        if (!thin) kick(at(h), E * (j ? 0.85 : 1))
        const offset = g === 2 ? 0.45 : 0
        const len = min(stop - at(h + offset), b * ((hits[j + 1] ?? 4) - h - offset))
        const f = hz(root + (g === 0 && j === 1 && z % 2 ? 12 : 0))
        let q = 0
        sound(at(h + offset), len, 0, (t, r) => {
          const slide = g === 0 && j === 2 && speed > 1 ? max(0, r - 0.57) * 2.3 : 0
          q += (tau * f * (1 + slide)) / S
          const u = q + 1.25 * (1 - exp(-38 * t))
          return (
            amp *
            force *
            (thin ? 0.56 : 1) *
            tanh(1.55 * sin(u) + 0.36 * sin(u * 2) + 0.18 * sin(3 * u)) *
            (1 - 0.96 * exp(-21 * t)) *
            exp(-r * 0.8)
          )
        })
      }
      if (!thin) {
        for (const h of g === 0 ? [2] : [1, 3]) if (at(h) < stop - 0.001) clap(at(h), E)
        for (let j = 0; j < 8; j++) {
          const h = j / 2
          if (at(h) >= stop - 0.001) break
          hat(
            at(h),
            E * (j % 2 ? 0.065 : 0.108),
            j % 2 ? 0.35 : -0.32,
            g === 2 && j % 2 ? 0.062 : 0.021,
          )
          if ((g === 0 || g === 1) && p.energy !== 2 && (j === 7 || (j === 3 && speed > 1.13))) {
            for (let k = 1; k < 3; k++)
              if (at(h + k / 6) < stop) hat(at(h + k / 6), 0.074 * E, k * 0.25)
          }
        }
        if (last && p.energy === 0 && s + 4 * b <= stop + 0.001)
          for (let j = 0; j < 6; j++) clap(at(3 + j / 6), 0.18 + j * 0.053)
      }
      for (let j = 0; j < 3; j++)
        note(s, ch[j], min(stop - s + 0.5, b * 5), g >= 3 ? 0.083 : 0.052, j * 0.43 - 0.42, true)
      const riff =
        g === 3
          ? [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]
          : z % 2
            ? [0.5, 1.5, 2.75]
            : [0, 0.75, 1.5, 2.75, 3.5]
      for (const [j, h] of riff.entries()) {
        if (at(h) >= stop - 0.001 || (thin && j > 1)) continue
        const m = ch[[2, 0, 3, 1, 2, 1, 3, 0][j]] + 12 + (speed > 1.19 && j === 2 ? 12 : 0)
        note(at(h), m, g === 4 ? 3 : 1.1, 0.105 + E * 0.026, 0.36 * sin(j + bar))
        note(at(h + 0.75), m, 0.88, 0.04, -0.36)
      }
      if (first || z === 0) {
        vox(s, 1, -4, 1, 0.3)
        if (at(0.75) < stop) vox(at(0.75), 1, 2, 0.6, 0.23)
      } else if (z === 2) vox(s, 3 + (index % 3), -2, 1, 0.28)
      if (last && at(3.5) < stop) {
        for (let j = 0; j < 3; j++) vox(at(2.5 + j * 0.25), 0, j * 2, 0.21, 0.2)
        vox(at(3.25), 0, -3, 0.74, 0.33)
      } else if (z === 1 && at(3) < stop) vox(at(2.75), 2, 3, 0.9, 0.22)
    }
  }
  const end = p.duration - 2
  if (g !== 4) kick(end, 0.83 * E)
  for (const m of [29, 53, 60, 68]) note(end, m, 2, 0.14, 0, true)
  progress('Mixing stereo WAV…')
  const out = new ArrayBuffer(44 + N * 4),
    v = new DataView(out),
    pcm = new Int16Array(out, 44)
  function str(i: number, x: string) {
    for (let j = 0; j < x.length; j++) v.setUint8(i + j, x.charCodeAt(j))
  }
  str(0, 'RIFF')
  str(8, 'WAVEfmt ')
  str(36, 'data')
  for (const [i, x] of [
    [4, 36 + N * 4],
    [16, 16],
    [24, S],
    [28, S * 4],
    [40, 4 * N],
  ])
    v.setUint32(i, x, true)
  for (const [i, x] of [
    [20, 1],
    [22, 2],
    [32, 4],
    [34, 16],
  ])
    v.setUint16(i, x, true)
  for (let k = 0; k < N; k++) {
    const vol = 24100 * min(1, (N - k) / S)
    pcm[2 * k] = vol * tanh(1.32 * L[k])
    pcm[2 * k + 1] = vol * tanh(1.32 * R[k])
  }
  return out
}
