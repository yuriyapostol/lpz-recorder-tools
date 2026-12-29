import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, nextTick, ssrContextKey } from 'vue'
import { createI18n } from 'vue-i18n'
import App from '../src/App.vue'
import { messages } from '../src/locales/messages'
import { readMonitoringArchive, probeRecorderClock } from '../src/api/adapters/lpz-monitoring-archive'
import { readLiveChannels } from '../src/api/adapters/lpz-live'
import { RecorderError } from '../src/api/recorder-error'
import type { LprArchive, LprBlock } from '../src/parsers/lpr'
import type { TimeRange } from '../src/core/channels/plot'

vi.mock('../src/api/adapters/lpz-monitoring-archive', () => ({
  readMonitoringArchive: vi.fn(), probeRecorderClock: vi.fn(),
}))
vi.mock('../src/api/adapters/lpz-live', () => ({ readLiveChannels: vi.fn() }))
vi.mock('../src/LiveChart.vue', () => ({ default: { name: 'ChartStub', render: () => null } }))
vi.mock('../src/ArchiveView.vue', () => ({ default: { render: () => null } }))
vi.mock('../src/RecorderSettingsDialog.vue', () => ({ default: { name: 'SettingsStub', render: () => null } }))
vi.mock('../src/RecorderInput.vue', () => ({ default: { render: () => null } }))

interface Element {
  tag: string
  text: string
  props: Record<string, any>
  children: Element[]
  parent?: Element
}
const element = (tag: string, text = ''): Element => ({ tag, text, props: {}, children: [] })
const renderer = createRenderer<Element, Element>({
  createElement: tag => element(tag), createText: text => element('#text', text),
  createComment: text => element('#comment', text),
  setText: (node, text) => { node.text = text },
  setElementText: (node, text) => { node.text = text; node.children = [] },
  parentNode: node => node.parent ?? null,
  nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
  patchProp: (node, key, _previous, value) => { node.props[key] = value },
  insert(node, parent, anchor) {
    node.parent = parent
    const index = anchor ? parent.children.indexOf(anchor) : -1
    parent.children.splice(index < 0 ? parent.children.length : index, 0, node)
  },
  remove(node) { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1) },
})
const channels = [
  { number: '1', name: 'Flow', unit: 'L', value: '4' },
  { number: '2', name: 'Other', unit: 'L', value: '5' },
]
function archive(range: TimeRange, numbers = ['1', '2']): LprArchive {
  const blocks: LprBlock[] = channels.filter(channel => numbers.includes(channel.number)).map(channel => ({
    offset: 0, previousOffset: 0, nextOffset: 0, channelId: Number(channel.number),
    channelName: channel.name, unit: channel.unit,
    stepMicroseconds: 1_000_000, wordAt152: 27, rawWordCount: 985, readRawWord: () => 4000,
    startTimeMicroseconds: BigInt(range.start) * 1000n, endTimeMicroseconds: BigInt(range.end) * 1000n,
  }))
  return { dataOffset: 0, blocks, chains: blocks.map(block => [block]) }
}

let app: ReturnType<typeof renderer.createApp> | undefined
afterEach(() => {
  app?.unmount()
  app = undefined
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

async function start(periodSeconds = 120, collapsedChannels = ['2'], name = 'Recorder', selection = 'one', demoHttp = false) {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-25T10:00:00Z'))
  const entries = new Map([
    [selection === 'demo' ? 'lpz-recorder-tools:demo' : 'lpz-recorder-tools:profile:one', JSON.stringify({
      name, origin: 'http://recorder.test', refreshIntervalSeconds: 1,
      periodSeconds, collapsedChannels,
    })],
    ['lpz-recorder-tools:selection', selection],
  ])
  vi.stubGlobal('document', {
    baseURI: 'https://example.test/', hidden: false, documentElement: {},
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })
  vi.stubGlobal('window', { localStorage: {
    get length() { return entries.size }, key: (index: number) => [...entries.keys()][index] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  } })
  if (selection === 'demo') {
    const liveAdapter = await vi.importActual<typeof import('../src/api/adapters/lpz-live')>('../src/api/adapters/lpz-live')
    vi.mocked(readLiveChannels).mockImplementation(liveAdapter.readLiveChannels)
  } else {
    vi.mocked(readLiveChannels).mockResolvedValue(channels)
  }
  vi.mocked(probeRecorderClock).mockResolvedValue({ clock: 0, recorder: undefined })
  const root = element('root')
  let state: any
  app = renderer.createApp({
    setup() {
      state = (App as any).setup({ demoHttp }, { expose() {} })
      return () => null
    },
  })
  app.provide(ssrContextKey, {})
  app.use(createI18n({ legacy: false, locale: 'uk', messages }))
  app.mount(root)
  state.toggleMonitoring()
  await vi.advanceTimersByTimeAsync(1)
  await nextTick()
  return state
}

describe('monitoring backfill lifecycle', () => {
  it('keeps the recorder heading hidden while waiting for the first response and after a failed read', async () => {
    let fail: (error: RecorderError) => void = () => {}
    vi.mocked(readLiveChannels).mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject }))
    const state = await start()
    expect(state.recorderTitle.value).toBeUndefined()
    expect(state.monitoringStatus.value).toEqual({ text: messages.uk.loading, tone: 'info' })
    expect(state.connectionState.value).toBe('connecting')

    fail(new RecorderError('network'))
    await vi.advanceTimersByTimeAsync(1)
    expect(state.recorderTitle.value).toBeUndefined()
    expect(state.readFailure.value).toBe(messages.uk.errors.network)
    expect(state.monitoringStatus.value).toBeUndefined()
    expect(state.connectionState.value).toBe('error')
  })

  it.each(['Recorder', ''])('uses archive metadata for the current recorder (saved name: %j)', async (name) => {
    const recorder = {
      deviceName: 'Test device', deviceType: 'Test model', serialNumber: 'TEST-1',
      manufacturedOn: '01/02/2020', firmwareVersion: 'v1.2',
    }
    vi.mocked(readMonitoringArchive).mockImplementation(async (_origin, range) => ({
      clock: 0, archive: { ...archive(range), recorder },
    }))
    const state = await start(120, ['2'], name)
    expect(state.connectionState.value).toBe('active')
    expect(state.monitoringStatus.value).toEqual({ text: messages.uk.backfill.done, tone: 'success' })
    expect(state.recorderTitle.value).toBe(name || recorder.deviceName)
    const passport = [
      { label: 'monitoring.deviceType', value: 'Test model' },
      { label: 'monitoring.serialNumber', value: 'TEST-1' },
      { label: 'monitoring.manufacturedOn', value: '01.02.2020' },
      { label: 'monitoring.firmware', value: 'v1.2' },
    ]
    expect(state.recorderDetails.value).toEqual(name
      ? [{ label: 'monitoring.deviceName', value: 'Test device' }, ...passport]
      : passport)
    state.locale.value = 'en'
    expect(state.recorderDetails.value).toContainEqual({ label: 'monitoring.manufacturedOn', value: '02/01/2020' })
    state.locale.value = 'uk'
    state.toggleMonitoring()
    expect(state.connectionState.value).toBe('paused')
    expect(state.monitoringStatus.value).toEqual({ text: messages.uk.paused, tone: 'neutral' })
    expect(state.recorderDetails.value).toContainEqual({ label: 'monitoring.firmware', value: 'v1.2' })
    expect(state.recorderTitle.value).toBe(name || recorder.deviceName)
    state.updateAddress('')
    expect(state.connectionState.value).toBe('idle')
    expect(state.recorderTitle.value).toBeUndefined()
    expect(state.recorderDetails.value).toEqual([])
    expect(state.monitoringStatus.value).toEqual({ text: messages.uk.monitoring.recorderHint, tone: 'neutral' })
  })

  it('shows metadata from an archive probe even when clock verification fails', async () => {
    vi.mocked(probeRecorderClock).mockResolvedValueOnce({
      clock: undefined, recorder: { deviceName: 'Test device', serialNumber: 'TEST-1' },
    })
    const state = await start(120, ['2'], '')
    expect(readMonitoringArchive).not.toHaveBeenCalled()
    expect(state.recorderTitle.value).toBe('Test device')
    expect(state.recorderDetails.value).toEqual([{ label: 'monitoring.serialNumber', value: 'TEST-1' }])
  })

  it.each(['', 'Demo profile'])('uses the demo LPR for passport details (saved name: %j)', async (name) => {
    const state = await start(120, ['2'], name, 'demo')
    await vi.advanceTimersByTimeAsync(10)
    expect(state.recorderTitle.value).toBe(name || 'R10 Demo')
    const passport = [
      { label: 'monitoring.deviceType', value: 'R10(L/M)' },
      { label: 'monitoring.serialNumber', value: 'D10001' },
      { label: 'monitoring.manufacturedOn', value: '01.01.2026' },
      { label: 'monitoring.firmware', value: 'v2.4.7' },
    ]
    expect(state.recorderDetails.value).toEqual(name
      ? [{ label: 'monitoring.deviceName', value: 'R10 Demo' }, ...passport]
      : passport)
    expect(probeRecorderClock).not.toHaveBeenCalled()
  })

  it('uses the demo address until an archive has been read', async () => {
    const state = await start(120, ['1', '2', '3', '4'], '', 'demo')
    expect(state.recorderTitle.value).toBe('https://example.test/demo/')
    expect(state.recorderDetails.value).toEqual([])
    expect(probeRecorderClock).not.toHaveBeenCalled()
  })

  it('uses HTTP and probes the recorder clock for the local server demo', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify({
      channels: [{ Number: '1', channelName: 'Flow', channelValue: '4', channelUnits: 'L' }],
    })))
    vi.stubGlobal('fetch', fetcher)
    vi.mocked(readMonitoringArchive).mockImplementation(async (_origin, range) => ({ clock: 0, archive: archive(range) }))

    const state = await start(120, ['2'], '', 'demo', true)
    const base = new URL('https://example.test/demo/')
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(new URL('json', base), expect.objectContaining({ method: 'GET' }))
    expect(probeRecorderClock).toHaveBeenCalledWith(base, expect.any(AbortSignal))
    expect(readMonitoringArchive).toHaveBeenCalledWith(base, expect.any(Object), 0, expect.any(AbortSignal))
    expect(state.monitoringStatus.value).toEqual({ text: messages.uk.backfill.done, tone: 'success' })
  })

  it('ignores collapsed channels, reuses cached readings and fetches a channel when expanded', async () => {
    vi.mocked(readMonitoringArchive).mockImplementation(async (_origin, range) => ({ clock: 0, archive: archive(range) }))
    const state = await start()
    expect(readMonitoringArchive).toHaveBeenCalledTimes(1)
    expect(state.monitoringStatus.value).toEqual({ text: messages.uk.backfill.done, tone: 'success' })
    state.saveCollapsedChannels('one', [])
    await nextTick()
    await vi.advanceTimersByTimeAsync(1)
    expect(readMonitoringArchive).toHaveBeenCalledTimes(2)
    expect(state.monitoringStatus.value).toEqual({ text: messages.uk.backfill.done, tone: 'success' })
    state.saveCollapsedChannels('one', ['2'])
    await nextTick()
    await vi.advanceTimersByTimeAsync(25_000)
    expect(readMonitoringArchive).toHaveBeenCalledTimes(2)
    expect(state.monitoringStatus.value?.text).not.toBe(messages.uk.backfill.partial)
    expect(state.monitoringStatus.value?.text).not.toBe(messages.uk.backfill.pending)
  })

  it('retries incomplete data, then expires the warning after five seconds', async () => {
    vi.mocked(readMonitoringArchive).mockImplementation(async (_origin, range) => ({
      clock: 0, archive: archive({ start: range.start, end: Date.parse('2026-12-25T09:59:30Z') }),
    }))
    const state = await start()
    await vi.advanceTimersByTimeAsync(80_001)
    expect(readMonitoringArchive).toHaveBeenCalledTimes(3)
    expect(state.monitoringStatus.value).toEqual({ text: messages.uk.backfill.partial, tone: 'warning' })
    await vi.advanceTimersByTimeAsync(5001)
    expect(state.monitoringStatus.value?.text).not.toBe(messages.uk.backfill.partial)
  })

  it('recovers from an empty response and retries only within the current graph window', async () => {
    const requests: TimeRange[] = []
    const windowStarts: number[] = []
    let state: any
    vi.mocked(readMonitoringArchive).mockImplementation(async (_origin, range) => {
      requests.push({ ...range })
      windowStarts.push(state?.snapshot.value.receivedAt.getTime() - 120_000)
      return { clock: 0, archive: archive(range, requests.length === 1 ? [] : ['1']) }
    })
    state = await start()
    await vi.advanceTimersByTimeAsync(20_001)
    expect(readMonitoringArchive).toHaveBeenCalledTimes(2)
    expect(requests[1].start).toBeGreaterThan(requests[0].start)
    expect(requests[1].start).toBeGreaterThanOrEqual(windowStarts[1])
    expect(state.monitoringStatus.value).toEqual({ text: messages.uk.backfill.done, tone: 'success' })
    await vi.advanceTimersByTimeAsync(5001)
    expect(state.monitoringStatus.value).toBeUndefined()
  })

  it('does not request archives or clock probes when every channel is collapsed', async () => {
    await start(120, ['1', '2'])
    await vi.advanceTimersByTimeAsync(25_000)
    expect(readMonitoringArchive).not.toHaveBeenCalled()
    expect(probeRecorderClock).not.toHaveBeenCalled()
  })

  it('drops a partial result whose only missing interval has left the graph before retry', async () => {
    vi.mocked(readMonitoringArchive).mockImplementation(async (_origin, range) => ({
      clock: 0, archive: archive({ start: range.start + 1000, end: range.end }),
    }))
    const state = await start()
    await vi.advanceTimersByTimeAsync(25_000)
    expect(readMonitoringArchive).toHaveBeenCalledTimes(1)
    expect(state.monitoringStatus.value?.text).not.toBe(messages.uk.backfill.pending)
    expect(state.monitoringStatus.value?.text).not.toBe(messages.uk.backfill.partial)
  })

  it('aborts a request when its last channel is collapsed and discards a late response', async () => {
    let signal: AbortSignal | undefined
    let range: TimeRange | undefined
    let resolve: ((value: { clock: number; archive: LprArchive }) => void) | undefined
    vi.mocked(readMonitoringArchive).mockImplementation((_origin, requested, _offset, requestSignal) => {
      signal = requestSignal
      range = { ...requested }
      return new Promise(done => { resolve = done })
    })
    const state = await start()
    state.saveCollapsedChannels('one', ['1', '2'])
    await nextTick()
    expect(signal?.aborted).toBe(true)
    resolve!({ clock: 0, archive: archive(range!) })
    await vi.advanceTimersByTimeAsync(25_000)
    expect(state.history.value.points(state.history.value.options[0]).some((point: any) => point.source === 'archive')).toBe(false)
    expect(readMonitoringArchive).toHaveBeenCalledTimes(1)
    expect(state.monitoringStatus.value?.text).not.toBe(messages.uk.backfill.loading)
  })

  it('cancels an obsolete active response and does not schedule retries outside the graph', async () => {
    let signal: AbortSignal | undefined
    let resolve: ((value: { clock: number; archive: LprArchive }) => void) | undefined
    vi.mocked(readMonitoringArchive).mockImplementation((_origin, _range, _offset, requestSignal) => {
      signal = requestSignal
      return new Promise(done => { resolve = done })
    })
    const state = await start(3)
    await vi.advanceTimersByTimeAsync(4000)
    expect(signal?.aborted).toBe(true)
    resolve!({ clock: 0, archive: archive({ start: 0, end: 1000 }) })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(readMonitoringArchive).toHaveBeenCalledTimes(1)
    expect(state.monitoringStatus.value?.text).not.toBe(messages.uk.backfill.partial)
    expect(state.monitoringStatus.value?.text).not.toBe(messages.uk.backfill.loading)
  })
})
