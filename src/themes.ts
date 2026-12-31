export type ThemeId =
  | 'system'
  | 'light'
  | 'dark'
  | 'celadon'
  | 'paper'
  | 'sakura'
  | 'nord'
  | 'amber'
  | 'forest'

export interface ThemeInfo {
  id: ThemeId
  name: string
  tone: 'auto' | 'light' | 'dark'
  /** Colors rendered inside the theme selector's mini preview swatch. */
  preview: {
    bg: string
    surface: string
    border: string
    accent: string
    down: string
    up: string
  }
}

export const THEMES: readonly ThemeInfo[] = [
  {
    id: 'system',
    name: '跟随系统',
    tone: 'auto',
    preview: { bg: '#f5f6f8', surface: '#1a1d23', border: '#c7cdd8', accent: '#405ad6', down: '#0ea5e9', up: '#8b5cf6' },
  },
  {
    id: 'light',
    name: '默认浅色',
    tone: 'light',
    preview: { bg: '#f5f6f8', surface: '#ffffff', border: '#e2e5ea', accent: '#405ad6', down: '#0ea5e9', up: '#8b5cf6' },
  },
  {
    id: 'dark',
    name: '默认深色',
    tone: 'dark',
    preview: { bg: '#111317', surface: '#1a1d23', border: '#2e333d', accent: '#7088ff', down: '#0ea5e9', up: '#8b5cf6' },
  },
  {
    id: 'celadon',
    name: '霜青',
    tone: 'light',
    preview: { bg: '#edf2ef', surface: '#f8fbf9', border: '#cddbd3', accent: '#1b7a63', down: '#0f7b8a', up: '#6e56cf' },
  },
  {
    id: 'paper',
    name: '素笺',
    tone: 'light',
    preview: { bg: '#f2efe8', surface: '#fbf9f4', border: '#d8d1c4', accent: '#244c8a', down: '#1b6ca8', up: '#b4532a' },
  },
  {
    id: 'sakura',
    name: '樱雾',
    tone: 'light',
    preview: { bg: '#f6f1f3', surface: '#fdfbfc', border: '#dfd1d8', accent: '#9e3562', down: '#2d6fb8', up: '#b54572' },
  },
  {
    id: 'nord',
    name: '极光',
    tone: 'dark',
    preview: { bg: '#1b212c', surface: '#232a38', border: '#374256', accent: '#6ec3d8', down: '#6ec3d8', up: '#b48ead' },
  },
  {
    id: 'amber',
    name: '琥珀',
    tone: 'dark',
    preview: { bg: '#151311', surface: '#1e1b18', border: '#38322b', accent: '#e5a443', down: '#58b8a8', up: '#e5a443' },
  },
  {
    id: 'forest',
    name: '深林',
    tone: 'dark',
    preview: { bg: '#0f1714', surface: '#16211d', border: '#2a3e36', accent: '#43c59e', down: '#43c59e', up: '#7aa2f7' },
  },
]

const VALID_THEMES = new Set<string>(THEMES.map((t) => t.id))

export function normalizeTheme(value: unknown): ThemeId {
  return typeof value === 'string' && VALID_THEMES.has(value) ? (value as ThemeId) : 'system'
}

export function themeById(id: ThemeId): ThemeInfo {
  return THEMES.find((t) => t.id === id) ?? THEMES[0]
}

export function applyTheme(theme: ThemeId): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (theme === 'system') delete root.dataset.theme
  else root.dataset.theme = theme
}
