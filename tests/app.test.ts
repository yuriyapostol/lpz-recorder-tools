import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createI18n } from 'vue-i18n'
import App from '../src/App.vue'
import { messages } from '../src/locales/messages'

afterEach(() => vi.unstubAllGlobals())

describe('recorder form', () => {
  it.each([false, true])('renders the same settings action for new and saved recorders (saved: %s)', async (saved) => {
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
    expect(html).toContain('>Налаштувати</button>')
    expect(html).toContain('Налаштування реєстратора')
    expect(html).toContain('Інтервал оновлення')
    expect(html).toContain('id="profile-address-label">Адреса<')
    expect(html).toContain('aria-labelledby="profile-address-label"')
    expect(html).not.toContain('for="recorder-address"')
    expect(html).not.toContain('for="archive-recorder"')
    expect(html.match(/type="number"/g)).toHaveLength(2)
    expect(html.match(/aria-label="Одиниця часу/g)).toHaveLength(2)
    const dialogs = [...html.matchAll(/<dialog[^>]*aria-labelledby="([^"]+)"[^>]*>(.*?)<\/dialog>/gs)]
    expect(dialogs).toHaveLength(2)
    expect(new Set(dialogs.map(match => match[1])).size).toBe(2)
    for (const [, titleId, content] of dialogs) {
      expect(content).toContain(`<h2 id="${titleId}">`)
      expect(content).toContain('aria-label="Закрити"')
      expect(content).not.toContain('Скасувати')
      expect(content).toContain('type="submit"')
    }
    expect(html.match(/type="datetime-local"/g)).toHaveLength(2)
  })
})

describe('live channel panels', () => {
  it('shows every channel title, renders only expanded plots and keeps missing values empty', async () => {
    const { default: LiveChart } = await import('../src/LiveChart.vue')
    const { createLiveHistory } = await import('../src/core/channels/live-history')
    const history = createLiveHistory()
    history.append(1000, [
      { number: '1', name: 'Flow', value: '3', unit: 'L' },
      { number: '2', name: 'Pressure', value: '5', unit: 'bar' },
      { number: '3', name: 'Temperature', value: '?', unit: '°C' },
    ], true)
    const app = createSSRApp(LiveChart, {
      history: history.view(), seconds: 60,
      recorder: { id: 'one', name: '', origin: 'https://example.test', collapsedChannels: ['2'] },
    })
    app.use(createI18n({ legacy: false, locale: 'en', messages }))
    const html = await renderToString(app)
    expect(html.match(/class="channel-toggle"/g)).toHaveLength(3)
    expect(html.match(/<canvas/g)).toHaveLength(2)
    expect(html).toContain('Pressure<small>Channel 2</small>')
    expect(html).not.toContain('5 bar')
    expect(html).toContain('3 L')
    expect(html).toContain(messages.en.plot.empty)
    expect(html).toContain(`<span class="plot-reading-label">${messages.en.plot.current}</span>`)
    expect(html).not.toContain(messages.en.plot.minimum)
    expect(html).not.toContain(messages.en.plot.maximum)
    expect(html.match(/class="export-action"/g)).toHaveLength(3)
  })
})
