import { describe, expect, it } from 'vitest'
import {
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

    const profile = { id: 'line-one', name: 'First line', origin: 'http://recorder.test:8080' }
    expect(loadRecorderPreferences(storage)).toEqual({
      profiles: [profile],
      selected: profile,
      language: 'en',
    })
    expect(storage.getItem('lpz-recorder-tools:profile:line-one')).toBe(
      JSON.stringify({ name: profile.name, origin: profile.origin }),
    )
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
      profiles: [second],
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
