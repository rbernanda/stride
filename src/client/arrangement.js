export function validate(laps) {
  if (
    !Array.isArray(laps) ||
    !laps.length ||
    laps.length > 600 ||
    laps.some(
      (a) =>
        !Array.isArray(a) ||
        a.length !== 6 ||
        !Number.isFinite(a[0]) ||
        !(a[1] > 0) ||
        a[1] > 86400 ||
        a.some((v) => v != null && (!Number.isFinite(v) || v < 0 || v > 999999)),
    )
  )
    throw Error('Invalid laps. Use Stride JSON with 1–600 laps per run.')
  return laps
}
export function mainEfforts(laps) {
  const end = laps.findIndex((a) => a[5] === 5)
  const chosen = laps.map((l, i) => l[5] === 2 && (end < 0 || i < end))
  if (!chosen.some(Boolean)) chosen.fill(true)
  return chosen
}
export function arrange(laps, chosen, p) {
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
      return { i, sec, km, hr, spm, power, tempo }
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
  return { ...p, parts, sum, duration: t + 2 }
}
