export function formatDuration(seconds: number): string {
  const rounded = Math.round(seconds)
  const minutes = Math.floor(rounded / 60)
  const remainder = String(rounded % 60).padStart(2, '0')
  return `${minutes}:${remainder}`
}

export function parseMinutesSeconds(value: string): number {
  if (!/^\d+:[0-5]\d$/.test(value)) return Number.NaN
  const [minutes, seconds] = value.split(':')
  return Number(minutes) * 60 + Number(seconds)
}

export function formatErrorMessage(error: unknown, fallback = 'Could not read this file.'): string {
  return error instanceof Error ? error.message : fallback
}
