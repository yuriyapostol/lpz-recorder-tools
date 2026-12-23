import { describe, expect, it } from 'vitest'
import {
  loadDemoProfile,
  storeDemoProfile,
  loadRecorderPreferences,
  removeRecorderProfile,
  storeInterfaceLanguage,
  storeRecorderProfile,
  storeRecorderSelection,
} from '../src/storage/recorder-preferences'

class MemoryStorage implements Storage {
  private readonly entries = new Map<string, string>()

  get length() { return this.entries.size }
  clear() { this.entries.clear() }
  getItem(key: string) { return this.entries.get(key) ?? null }
  key(index: number) { return [...this.entries.keys()][index] ?? null }
  removeItem(key: string) { this.entries.delete(key) }
  setItem(key: string, value: string) { this.entries.set(key, value) }
}

describe('recorder preferences', () => {
  it('restores a selected recorder and language without storing any readings', () => {
    const storage = new MemoryStorage()
    storeRecorderProfile(storage, { id: 'line-one', name: '  First line  ', origin: 'recorder.test:8080' })
    storeRecorderSelection(storage, 'line-one')
    storeInterfaceLanguage(storage, 'en')

    const profile = { id: 'line-one', name: 'First line', origin: 'http://recorder.test:8080', refreshIntervalSeconds: 1 }
    expect(loadRecorderPreferences(storage)).toEqual({
      profiles: [profile],
      selected: profile,
      language: 'en',
    })
    expect(storage.getItem('lpz-recorder-tools:profile:line-one')).toBe(
      JSON.stringify({ name: profile.name, origin: profile.origin, refreshIntervalSeconds: 1 }),
    )
  })

  it('keeps display periods independent and restores the demo only at its built-in URL', () => {
    const storage = new MemoryStorage()
    const demo = { id: 'demo', name: '', origin: 'https://example.test/tools/demo/' }
    storeDemoProfile(storage, {
      ...demo, origin: 'https://other.test', name: 'Demo', periodMinutes: 2, refreshIntervalSeconds: 5,
    })
    storeRecorderProfile(storage, { id: 'one', name: '', origin: 'http://one.test', periodMinutes: 60 })
    storeRecorderProfile(storage, { id: 'two', name: '', origin: 'http://two.test', periodMinutes: 300 })
    storeRecorderSelection(storage, demo.id)
    const saved = loadRecorderPreferences(storage, loadDemoProfile(storage, demo))
    expect(saved.selected).toEqual({ ...demo, name: 'Demo', periodMinutes: 2, refreshIntervalSeconds: 5 })
    expect(saved.profiles.map(p => p.periodMinutes)).toEqual([60, 300])
  })

  it('ignores unsupported periods without losing the recorder', () => {
    const storage = new MemoryStorage()
    storage.setItem('lpz-recorder-tools:profile:legacy', JSON.stringify({
      name: 'Legacy', origin: 'http://recorder.test', periodMinutes: 7,
    }))
    expect(loadRecorderPreferences(storage).profiles[0].periodMinutes).toBeUndefined()
  })

  it('persists independent refresh intervals when editing a recorder', () => {
    const storage = new MemoryStorage()
    const first = { id: 'first', name: '', origin: 'http://first.test', refreshIntervalSeconds: 5 }
    const second = { id: 'second', name: '', origin: 'http://second.test', refreshIntervalSeconds: 10 }
    storeRecorderProfile(storage, first)
    storeRecorderProfile(storage, second)
    storeRecorderProfile(storage, { ...first, refreshIntervalSeconds: 3 })
    expect(loadRecorderPreferences(storage).profiles).toEqual([
      { ...first, refreshIntervalSeconds: 3 }, second,
    ])
  })

  it.each([undefined, null, 0, -1, 1.5, '5', 86401])('defaults legacy or invalid stored intervals (%s) to one second', (interval) => {
    const storage = new MemoryStorage()
    storage.setItem('lpz-recorder-tools:profile:legacy', JSON.stringify({
      name: 'Legacy', origin: 'http://recorder.test', refreshIntervalSeconds: interval,
    }))
    expect(loadRecorderPreferences(storage).profiles[0].refreshIntervalSeconds).toBe(1)
  })

  it.each([0, -1, 1.5, NaN, Infinity, 86401])('rejects invalid intervals (%s) before writing', (interval) => {
    const storage = new MemoryStorage()
    expect(() => storeRecorderProfile(storage, {
      id: 'invalid', name: '', origin: 'http://recorder.test', refreshIntervalSeconds: interval,
    })).toThrow('invalidRefreshInterval')
    expect(storage.length).toBe(0)
  })

  it('edits and removes only the targeted profile', () => {
    const storage = new MemoryStorage()
    const first = { id: 'first', name: 'First', origin: 'http://first.test' }
    const second = { id: 'second', name: '', origin: 'https://second.test' }
    storeRecorderProfile(storage, first)
    storeRecorderProfile(storage, second)
    storeRecorderSelection(storage, first.id)
    storeRecorderProfile(storage, { ...first, name: 'Renamed' })

    expect(loadRecorderPreferences(storage).selected?.name).toBe('Renamed')
    removeRecorderProfile(storage, first.id)
    expect(loadRecorderPreferences(storage)).toEqual({
      profiles: [{ ...second, refreshIntervalSeconds: 1 }],
      selected: undefined,
      language: 'uk',
    })
  })

  it('ignores bad entries and rejects saving an address with credentials', () => {
    const storage = new MemoryStorage()
    storage.setItem('lpz-recorder-tools:profile:broken', '{')
    storage.setItem('lpz-recorder-tools:profile:unsafe', JSON.stringify({
      name: 'Unsafe',
      origin: 'http://user:secret@recorder.test',
    }))
    storage.setItem('unrelated-key', 'value')

    expect(loadRecorderPreferences(storage).profiles).toEqual([])
    expect(() => storeRecorderProfile(storage, {
      id: 'new',
      name: '',
      origin: 'http://user:secret@recorder.test',
    })).toThrow('invalidAddress')
    expect(storage.getItem('lpz-recorder-tools:profile:new')).toBeNull()
  })
})
