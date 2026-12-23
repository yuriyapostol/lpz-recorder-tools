import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createI18n } from 'vue-i18n'
import App from '../src/App.vue'
import { messages } from '../src/locales/messages'

afterEach(() => vi.unstubAllGlobals())

describe('recorder form', () => {
  it.each([false, true])('renders save or edit with the stored refresh interval (saved: %s)', async (saved) => {
    const entries = new Map(saved ? [
      ['lpz-recorder-tools:profile:one', JSON.stringify({
        name: 'Recorder', origin: 'http://recorder.test', refreshIntervalSeconds: 5,
      })],
      ['lpz-recorder-tools:selection', 'one'],
    ] : [])
    vi.stubGlobal('document', {
      baseURI: 'https://example.test/lpz-recorder-tools/', hidden: false, documentElement: {},
    })
    vi.stubGlobal('window', { localStorage: {
      length: entries.size,
      key: (index: number) => [...entries.keys()][index] ?? null,
      getItem: (key: string) => entries.get(key) ?? null,
    } })
    const app = createSSRApp(App)
    app.use(createI18n({ legacy: false, locale: 'uk', messages }))
    const html = await renderToString(app)
    expect(html).toContain(saved ? '>Редагувати</button>' : '>Зберегти</button>')
    expect(html).toContain(saved ? 'Редагувати реєстратор' : 'Зберегти реєстратор')
    expect(html).toContain('Інтервал оновлення, с')
  })
})
