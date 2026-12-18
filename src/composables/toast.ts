import { reactive } from 'vue'

export interface Toast {
  id: number
  text: string
  kind: 'info' | 'error'
}

let nextId = 1
export const toasts = reactive<Toast[]>([])

export function toast(text: string, kind: Toast['kind'] = 'info'): void {
  const id = nextId++
  toasts.push({ id, text, kind })
  setTimeout(() => {
    const index = toasts.findIndex((t) => t.id === id)
    if (index >= 0) toasts.splice(index, 1)
  }, kind === 'error' ? 5000 : 2500)
}

/** Run an action and report failures as an error toast. Returns false on failure. */
export async function attempt(action: () => Promise<unknown>, success?: string): Promise<boolean> {
  try {
    await action()
    if (success) toast(success)
    return true
  } catch (error) {
    toast(error instanceof Error ? error.message : String(error), 'error')
    return false
  }
}
