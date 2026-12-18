import { getElement } from './dom.js'

export type ThemeMode = 'light' | 'dark'

const THEME_STORAGE_KEY = 'stride.theme'

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // Ignore storage unavailability in restricted contexts
  }
  if (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark'
  }
  return 'light'
}

function applyTheme(theme: ThemeMode, instant = false): void {
  const root = document.documentElement
  if (instant) root.classList.add('theme-switching')
  root.dataset.theme = theme

  const toggle = getElement('themeToggle')
  const label = getElement('themeToggleLabel')
  const isDark = theme === 'dark'
  toggle.setAttribute('aria-pressed', String(isDark))
  toggle.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode')
  label.textContent = isDark ? 'Light' : 'Dark'

  if (instant) {
    void root.offsetHeight
    requestAnimationFrame(() => root.classList.remove('theme-switching'))
  }
}

export function getActiveTheme(): ThemeMode {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

export function initThemeToggle(onChange?: (theme: ThemeMode) => void): void {
  let current = readInitialTheme()
  applyTheme(current, false)

  getElement('themeToggle').onclick = () => {
    current = current === 'dark' ? 'light' : 'dark'
    applyTheme(current, true)
    try {
      localStorage.setItem(THEME_STORAGE_KEY, current)
    } catch {
      // Ignore storage unavailability
    }
    onChange?.(current)
  }
}
