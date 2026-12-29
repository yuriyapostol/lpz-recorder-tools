import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createI18n } from 'vue-i18n'
import App from '../src/App.vue'
import { messages } from '../src/locales/messages'
import { providePlotMarkers } from '../src/plot-markers'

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
    expect(html).toContain('id="recorder-address-label">Підключення через HTTP API<')
    expect(html).toContain('class="status-badge" data-tone="neutral">Очікує запуску<')
    expect(html).toMatch(/id="recorder-address"[^>]*aria-labelledby="recorder-address-label"/)
    expect(html).toMatch(/id="recorder-address"[^>]*aria-describedby="monitoring-status"/)
    const status = html.match(/<p(?=[^>]*id="monitoring-status")(?=[^>]*class="status-message")(?=[^>]*data-tone="neutral")[^>]*>(.*?)<\/p>/s)?.[1]
    expect(status).toContain(messages.uk.monitoring.recorderHint)
    expect(html).not.toContain('class="recorder-summary"')
    expect(html).toMatch(/class="recorder-settings-action" aria-label="Налаштувати"[^>]*><svg class="material-icon"/)
    expect(html).not.toContain('>Налаштувати</button>')
    expect(html).toContain('Налаштування приладу')
    expect(html).toMatch(/id="profile-name-label">Локальне ім’я<span class="input-hint">\s*\(необов’язково\)<\/span>/)
    expect(html).toContain('Інтервал оновлення')
    expect(html).toContain('id="profile-address-label">Адреса<')
    expect(html).toContain('aria-labelledby="profile-address-label"')
    expect(html).not.toContain('for="recorder-address"')
    expect(html).not.toContain('for="archive-recorder"')
    expect(html.match(/type="number"/g)).toHaveLength(2)
    expect(html.match(/aria-label="Одиниця часу/g)).toHaveLength(2)
    const dialogs = [...html.matchAll(/<dialog[^>]*aria-labelledby="([^"]+)"[^>]*>(.*?)<\/dialog>/gs)]
    expect(dialogs).toHaveLength(2)
    const settings = dialogs.find(([, , content]) => content.includes(messages.uk.recorderSettings))
    expect(settings?.[2]).toContain(messages.uk.plot.dynamicScale)
    expect(html.match(/class="plot-scale-toggle"/g)).toHaveLength(1)
    expect(new Set(dialogs.map(match => match[1])).size).toBe(2)
    for (const [, titleId, content] of dialogs) {
      expect(content).toContain(`<h2 id="${titleId}">`)
      expect(content).toContain('aria-label="Закрити"')
      expect(content).not.toContain('Скасувати')
      expect(content).toContain('type="submit"')
    }
    expect(html.match(/class="date-time-trigger"/g)).toHaveLength(2)
    expect(html.match(/class="date-time-picker" role="dialog"/g)).toHaveLength(2)
    expect(html.match(/class="calendar-time"/g)).toHaveLength(2)
    const periodHint = html.match(/class="input-hint archive-period-hint"[^>]*>(Введіть період.*?)<\/p>/s)?.[1]
    expect(periodHint?.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim())
      .toBe('Введіть період за місцевим часом браузера або приладу. Наприклад, за останню годину, за останні 24 години, за вчора.')
    expect([...periodHint!.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map(match => match[1]))
      .toEqual(['останню годину', 'останні 24 години', 'вчора'])
    expect(html).toContain('<div class="field-label status-heading"><h2 id="archive-heading">Джерело архівних даних</h2></div>')
    const archiveHint = html.match(/<div class="archive-actions">[\s\S]*?<\/div><\/div><div class="status-messages"><p class="status-message" data-tone="neutral" role="status">(.*?)<\/p>/s)?.[1]
    expect(archiveHint).toContain(messages.uk.archive.dropHint)
  })
})

describe('live channel panels', () => {
  it('shows every channel title, renders only expanded plots and keeps missing values empty', async () => {
    const { default: LiveChart } = await import('../src/LiveChart.vue')
    const { createLiveHistory } = await import('../src/core/channels/live-history')
    const history = createLiveHistory()
    const channels = [
      { number: '1', name: 'Flow', value: '3', unit: 'L' },
      { number: '2', name: 'Pressure', value: '5', unit: 'bar' },
      { number: '3', name: 'Temperature', value: '?', unit: '°C' },
    ]
    history.append(1000, channels, true)
    const app = createSSRApp(LiveChart, {
      history: history.view(), seconds: 60,
      recorder: { id: 'one', name: '', origin: 'https://example.test', collapsedChannels: ['2'] },
      snapshot: { channels },
    })
    app.use(createI18n({ legacy: false, locale: 'en', messages }))
    const html = await renderToString(app)
    expect(html.match(/class="channel-toggle"/g)).toHaveLength(3)
    expect(html.match(/<canvas/g)).toHaveLength(2)
    expect(html).toContain('<h2 id="live-plot-heading" class="field-label">Channels (3)</h2>')
    expect(html).not.toContain('monitoring-status')
    expect(html).not.toContain('<table')
    expect(html).not.toContain('class="plot-scale-toggle"')
    expect(html).toMatch(/Pressure\s*<small class="plot-reading-label channel-number">Channel 2<\/small>/)
    expect(html).not.toContain('>bar</span>')
    expect(html).toContain('<strong>3</strong>')
    expect(html).toContain('<span class="plot-reading-unit">L</span>')
    expect(html.match(/class="plot-reading-value"/g)).toHaveLength(1)
    expect(html).toContain(messages.en.plot.empty)
    expect(html).not.toContain('plot-reading-time')
    expect(html).not.toContain('At marker')
    expect(html).not.toContain('Latest')
    expect(html).not.toContain(messages.en.plot.minimum)
    expect(html).not.toContain(messages.en.plot.maximum)
    expect(html.match(/class="export-action"/g)).toHaveLength(2)
    expect(html).toContain('>Channel 1 — Flow</p>')
  })
})

it.each(['uk', 'en'])('uses the same %s plot format for local and recorder clock fields', async (locale) => {
  const { default: SeriesPlot } = await import('../src/SeriesPlot.vue')
  const local = new Date(2026, 11, 24, 23, 59, 59, 500).getTime()
  const wallClock = Date.UTC(2026, 11, 24, 23, 59, 59, 500)
  async function renderTime(time: number, recorderClock: boolean) {
    const app = createSSRApp({
      setup() {
        providePlotMarkers().selection = { start: time, end: time + 1000 }
        return () => h(SeriesPlot, {
          points: [{ time, value: 1 }, { time: time + 1000, value: 2 }], label: 'Test', recorderClock,
        })
      },
    })
    app.use(createI18n({ legacy: false, locale, messages }))
    return (await renderToString(app)).match(/aria-description="([^"]+)"/)?.[1]
  }
  const archive = await renderTime(wallClock, true)
  expect(archive).toContain('00:00:00')
  expect(archive?.split(' — ')[1]).toBe('00:00:01')
  expect(await renderTime(local, false)).toBe(archive)
  const acrossMidnight = await renderTime(wallClock - 1000, true)
  expect(acrossMidnight?.split(' — ')[0]).toContain('23:59:59')
  expect(acrossMidnight?.split(' — ')[1]).toBe(archive?.split(' — ')[0])
})

it('shows the latest reading alongside the extrema of an earlier selection', async () => {
  const { default: SeriesPlot } = await import('../src/SeriesPlot.vue')
  const app = createSSRApp({
    setup() {
      providePlotMarkers().selection = { start: 0, end: 1000 }
      return () => h(SeriesPlot, {
        points: [{ time: 0, value: 1 }, { time: 1000, value: 2 }, { time: 2000, value: 9 }],
        label: 'Test',
      })
    },
  })
  app.use(createI18n({ legacy: false, locale: 'en', messages }))
  const html = await renderToString(app)
  expect([...html.matchAll(/<strong>([^<]+)<\/strong>/g)].map(match => match[1])).toEqual(['9', '1', '2'])
})
