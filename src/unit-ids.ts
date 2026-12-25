// Hades and earlier Rumble Row saves use the original unit IDs.
const renames = new Map([
  ['ShadowWolf', 'Wolf'],
  ['SlimeGiant', 'Slime'],
])
const sources = new Map([...renames].map(([source, id]) => [id, source]))

export const currentUnitId = (source: string) => renames.get(source) ?? source
export const hadesUnitId = (id: string) => sources.get(id) ?? id

// Resolve shop offers, recruits and the saved opponent before validation.
export function reviveUnitId(key: string, value: unknown) {
  return key === 'id' && typeof value === 'string' ? currentUnitId(value) : value
}
