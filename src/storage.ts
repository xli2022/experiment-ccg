type StorageKey = 'run.v1' | 'settings' | 'player.v1'

// On first launch after the rename, keep the saved run, preferences and
// matchmaking identity. Subsequent writes use only the Rumble Row keys.
export function readStored(key: StorageKey): string | null {
  try {
    const current = localStorage.getItem('rumble-row.' + key)
    if (current !== null) return current
    const previous = localStorage.getItem('crownfall.' + key)
    if (previous !== null) writeStored(key, previous)
    return previous
  } catch { return null }
}

export function writeStored(key: StorageKey, value: string) {
  try { localStorage.setItem('rumble-row.' + key, value) } catch { /* Storage is optional. */ }
}
