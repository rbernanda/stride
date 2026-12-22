import type { DistanceUnit } from '../../shared/format.js'
import { getElement } from './dom.js'

const UNIT_STORAGE_KEY = 'stride.unit'

let activeUnit: DistanceUnit = 'km'

function readInitialUnit(): DistanceUnit {
  try {
    const saved = localStorage.getItem(UNIT_STORAGE_KEY)
    if (saved === 'km' || saved === 'mi') return saved
  } catch {
    // Ignore storage unavailability in restricted contexts
  }
  return 'km'
}

function applyUnit(unit: DistanceUnit): void {
  activeUnit = unit
  const toggle = getElement('unitToggle')
  const isMiles = unit === 'mi'
  toggle.textContent = isMiles ? 'mi' : 'km'
  toggle.setAttribute('aria-pressed', String(isMiles))
  toggle.setAttribute(
    'aria-label',
    isMiles ? 'Switch distance units to kilometers' : 'Switch distance units to miles',
  )
}

export function getActiveUnit(): DistanceUnit {
  return activeUnit
}

export function initUnitToggle(
  onChange?: (unit: DistanceUnit, previous: DistanceUnit) => void,
): void {
  applyUnit(readInitialUnit())

  getElement('unitToggle').onclick = () => {
    const previous = activeUnit
    const next: DistanceUnit = activeUnit === 'km' ? 'mi' : 'km'
    applyUnit(next)
    try {
      localStorage.setItem(UNIT_STORAGE_KEY, next)
    } catch {
      // Ignore storage unavailability
    }
    onChange?.(next, previous)
  }
}
