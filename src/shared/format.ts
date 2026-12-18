export function formatDuration(seconds: number): string {
  const rounded = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(rounded / 60)
  const remainder = String(rounded % 60).padStart(2, '0')
  return `${minutes}:${remainder}`
}

export function formatPace(km: number, seconds: number): string {
  if (!(km > 0.001 && seconds > 0)) return '—'
  const secPerKm = seconds / km
  if (secPerKm > 3600) return '—'
  return `${formatDuration(secPerKm)} /km`
}

export function slugifyFilename(base: string, suffix: string, extension: string): string {
  const clean = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
  const parts = [clean(base) || 'stride', clean(suffix)].filter(Boolean)
  return `${parts.join('-')}.${extension}`
}

export function parseMinutesSeconds(value: string): number {
  if (!/^\d+:[0-5]\d$/.test(value)) return Number.NaN
  const [minutes, seconds] = value.split(':')
  return Number(minutes) * 60 + Number(seconds)
}

export function formatErrorMessage(error: unknown, fallback = 'Could not read this file.'): string {
  return error instanceof Error ? error.message : fallback
}
