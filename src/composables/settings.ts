import { reactive, watch } from 'vue'
import { applyTheme, normalizeTheme, type ThemeId } from '../themes'

const STORAGE_KEY = 'mihomo-panel:settings'

export interface PanelSettings {
  /** URL used for latency tests. */
  testUrl: string
  /** Latency test timeout in milliseconds. */
  testTimeout: number
  /** Hide proxy groups marked `hidden: true` in the config. */
  hideHiddenGroups: boolean
  autoCheckAppUpdate: boolean
  /** Visual color theme (`system` follows prefers-color-scheme). */
  theme: ThemeId
}

const defaults: PanelSettings = {
  testUrl: 'https://www.gstatic.com/generate_204',
  testTimeout: 5000,
  hideHiddenGroups: true,
  autoCheckAppUpdate: true,
  theme: 'system',
}

export function normalizeTestTimeout(value: number): number {
  return Number.isSafeInteger(value) && value >= 500 ? value : defaults.testTimeout
}

function load(): PanelSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const saved = { ...defaults, ...(JSON.parse(raw) as Partial<PanelSettings>) }
      saved.testTimeout = normalizeTestTimeout(saved.testTimeout)
      saved.theme = normalizeTheme(saved.theme)
      return saved
    }
  } catch {
    // Fall back to defaults.
  }
  return { ...defaults }
}

export const settings = reactive<PanelSettings>(load())

applyTheme(settings.theme)

watch(() => settings.theme, applyTheme, { flush: 'sync' })

watch(settings, (value) => localStorage.setItem(STORAGE_KEY, JSON.stringify(value)), { deep: true })

export function resetSettings(): void {
  Object.assign(settings, defaults)
}
