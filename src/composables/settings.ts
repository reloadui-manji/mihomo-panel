import { reactive, watch } from 'vue'

const STORAGE_KEY = 'mihomo-panel:settings'

export interface PanelSettings {
  /** URL used for latency tests. */
  testUrl: string
  /** Latency test timeout in milliseconds. */
  testTimeout: number
  /** Hide proxy groups marked `hidden: true` in the config. */
  hideHiddenGroups: boolean
  autoCheckAppUpdate: boolean
}

const defaults: PanelSettings = {
  testUrl: 'https://www.gstatic.com/generate_204',
  testTimeout: 5000,
  hideHiddenGroups: true,
  autoCheckAppUpdate: true,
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
      return saved
    }
  } catch {
    // Fall back to defaults.
  }
  return { ...defaults }
}

export const settings = reactive<PanelSettings>(load())

watch(settings, (value) => localStorage.setItem(STORAGE_KEY, JSON.stringify(value)), { deep: true })

export function resetSettings(): void {
  Object.assign(settings, defaults)
}
