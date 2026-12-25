import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, nextTick, ssrContextKey } from 'vue'
import { createI18n } from 'vue-i18n'
import App from '../src/App.vue'
import { messages } from '../src/locales/messages'
import { readMonitoringArchive, probeRecorderClock } from '../src/api/adapters/lpz-monitoring-archive'
import { readLiveChannels } from '../src/api/adapters/lpz-live'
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

async function start(periodSeconds = 120, collapsedChannels = ['2']) {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-25T10:00:00Z'))
  const entries = new Map([
    ['lpz-recorder-tools:profile:one', JSON.stringify({
      name: 'Recorder', origin: 'http://recorder.test', refreshIntervalSeconds: 1,
      periodSeconds, collapsedChannels,
    })],
    ['lpz-recorder-tools:selection', 'one'],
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
  vi.mocked(readLiveChannels).mockResolvedValue(channels)
  vi.mocked(probeRecorderClock).mockResolvedValue(0)
  const root = element('root')
  let state: any
  app = renderer.createApp({
    setup() {
      state = (App as any).setup({}, { expose() {} })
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
  it('ignores collapsed channels, reuses cached readings and fetches a channel when expanded', async () => {
    vi.mocked(readMonitoringArchive).mockImplementation(async (_origin, range) => ({ clock: 0, archive: archive(range) }))
    const state = await start()
    expect(readMonitoringArchive).toHaveBeenCalledTimes(1)
    expect(state.monitoringStatus.value).toContain(messages.uk.backfill.done)
    state.saveCollapsedChannels('one', [])
    await nextTick()
    await vi.advanceTimersByTimeAsync(1)
    expect(readMonitoringArchive).toHaveBeenCalledTimes(2)
    expect(state.monitoringStatus.value).toContain(messages.uk.backfill.done)
    state.saveCollapsedChannels('one', ['2'])
    await nextTick()
    await vi.advanceTimersByTimeAsync(25_000)
    expect(readMonitoringArchive).toHaveBeenCalledTimes(2)
    expect(state.monitoringStatus.value).not.toContain(messages.uk.backfill.partial)
    expect(state.monitoringStatus.value).not.toContain(messages.uk.backfill.pending)
  })

  it('retries incomplete data, then expires the warning after five seconds', async () => {
    vi.mocked(readMonitoringArchive).mockImplementation(async (_origin, range) => ({
      clock: 0, archive: archive({ start: range.start, end: Date.parse('2026-12-25T09:59:30Z') }),
    }))
    const state = await start()
    await vi.advanceTimersByTimeAsync(80_001)
    expect(readMonitoringArchive).toHaveBeenCalledTimes(3)
    expect(state.monitoringStatus.value).toBe(messages.uk.backfill.partial)
    await vi.advanceTimersByTimeAsync(5001)
    expect(state.monitoringStatus.value).not.toContain(messages.uk.backfill.partial)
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
    expect(state.monitoringStatus.value).toBe(messages.uk.backfill.done)
    await vi.advanceTimersByTimeAsync(5001)
    expect(state.monitoringStatus.value).toBe('')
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
    expect(state.monitoringStatus.value).not.toContain(messages.uk.backfill.pending)
    expect(state.monitoringStatus.value).not.toContain(messages.uk.backfill.partial)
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
    expect(state.monitoringStatus.value).not.toContain(messages.uk.backfill.loading)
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
    expect(state.monitoringStatus.value).not.toContain(messages.uk.backfill.partial)
    expect(state.monitoringStatus.value).not.toContain(messages.uk.backfill.loading)
  })
})
