import { lapSchema, maxDuration, type Lap, type Settings } from './model.js'
export function validate(laps: unknown): Lap[] {
  const checked = lapSchema.array().min(1).max(600).safeParse(laps)
  if (!checked.success) throw Error('Invalid laps. Use 1–600 valid laps per run.')
  return checked.data
}
export function mainEfforts(laps: Lap[]) {
  const end = laps.findIndex((a) => a[5] === 5)
  const chosen = laps.map((l, i) => l[5] === 2 && (end < 0 || i < end))
  if (!chosen.some(Boolean)) chosen.fill(true)
  return chosen
}
export function arrange(laps: Lap[], chosen: boolean[], p: Settings) {
  const parts = laps
    .map(([km, sec, hr, spm, power], i) => {
      const base = [145, 172, 124, 104, 76][p.genre]
      const tempo = Math.round(
        Math.min(
          230,
          Math.max(
            40,
            [
              ((base * (spm || 180)) / 180) * [1, 0.93, 0.82][p.energy],
              spm || base,
              hr || base,
              base,
            ][p.timing],
          ),
        ),
      )
      return { i, sec, km, hr, spm, power, tempo, start: 0, duration: 0 }
    })
    .filter((x) => chosen[x.i])
  const sum = parts.reduce((n, x) => n + x.sec, 0),
    target = [150, 60, 180, 300][p.length]
  let remaining = target,
    weight = sum,
    t = 0
  for (const x of parts) {
    const beat = 60 / x.tempo
    x.start = t
    x.duration = Math.max(
      beat,
      Math.round((remaining * x.sec) / Math.max(weight, 0.001) / beat) * beat,
    )
    remaining -= x.duration
    weight -= x.sec
    t += x.duration
  }
  return { ...p, parts, sum, duration: t + 2, tooLong: t + 2 > maxDuration }
}
