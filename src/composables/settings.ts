import { reactive, watch } from 'vue'

const STORAGE_KEY = 'mihomo-panel:settings'

export interface PanelSettings {
  /** URL used for latency tests. */
  testUrl: string
  /** Latency test timeout in milliseconds. */
  testTimeout: number
  /** Hide proxy groups marked `hidden: true` in the config. */
  hideHiddenGroups: boolean
}

const defaults: PanelSettings = {
  testUrl: 'https://www.gstatic.com/generate_204',
  testTimeout: 5000,
  hideHiddenGroups: true,
}

function load(): PanelSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return { ...defaults, ...(JSON.parse(raw) as Partial<PanelSettings>) }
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
