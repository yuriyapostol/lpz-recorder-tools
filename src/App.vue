<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { dateFields } from './locales/date-format'
import { recorderDetailFields } from './locales/recorder-details'
import ArchiveView from './ArchiveView.vue'
import LiveChart from './LiveChart.vue'
import RecorderSettingsDialog from './RecorderSettingsDialog.vue'
import RecorderInput from './RecorderInput.vue'
import RecorderSummary from './RecorderSummary.vue'
import MaterialIcon from './MaterialIcon.vue'
import StatusMessage from './StatusMessage.vue'
import { demoArchive } from './api/adapters/demo-archive'
import { probeRecorderClock, readMonitoringArchive } from './api/adapters/lpz-monitoring-archive'
import { readLiveChannels } from './api/adapters/lpz-live'
import { RecorderError } from './api/recorder-error'
import { parseRecorderAddress, recorderAddress } from './api/recorder-address'
import { createFetchJson } from './api/transports/fetch-json'
import { archivedReadings, archiveClockTime, createBackfillQueue, liveChannelKey } from './core/channels/archive-backfill'
import type { BackfillCoverage } from './core/channels/archive-backfill'
import { defaultPeriodSeconds, secondsPerDay } from './core/channels/duration'
import { createLiveHistory } from './core/channels/live-history'
import { demoChannelResponse } from './core/channels/demo'
import type { LiveChannel } from './core/channels/live-channel'
import { createLivePolling, liveIntervalSeconds } from './core/channels/live-polling'
import { mergePlotScales, type KnownPlotScale } from './core/channels/plot'
import { parseLprArchive, type LprRecorderMetadata } from './parsers/lpr'
import {
  loadDemoProfile,
  storeDemoProfile,
  loadRecorderPreferences,
  removeRecorderProfile,
  storeInterfaceLanguage,
  storeRecorderProfile,
  storeRecorderSelection,
  loadChannelScales,
  storeChannelScales,
  loadDynamicPlotScale,
  storeDynamicPlotScale,
} from './storage/recorder-preferences'
import type { RecorderProfile } from './storage/recorder-preferences'

interface Snapshot {
  receivedAt: Date
  channels: LiveChannel[]
}

const props = defineProps<{ demoHttp?: boolean }>()
const { t, locale } = useI18n()
const languages = { uk: 'UA', en: 'EN' }
const sections = { live: 'liveView', archive: 'archive.heading' } as const
const sectionLinks = { live: '#monitoring', archive: '#archives' }
const backfillNoticeMs = 5000
const demo = shallowRef<RecorderProfile>({ id: 'demo', name: '', origin: new URL('demo/', document.baseURI).href })

const readJson = createFetchJson()
const profiles = shallowRef<RecorderProfile[]>([])
const selectedId = ref('')
const address = ref('')
const isDemo = computed(() => address.value.trim() === demo.value.origin)
const simulatedDemoOrigin = computed(() => props.demoHttp ? undefined : demo.value.origin)
const isSimulatedDemo = computed(() => isDemo.value && !props.demoHttp)
const recorderInput = ref<InstanceType<typeof RecorderInput>>()
const monitoring = ref(false)
const view = ref<'live' | 'archive'>('live')
const visible = ref(!document.hidden)
const snapshot = shallowRef<Snapshot>()
const receivedTime = computed(() => snapshot.value && new Date(Math.round(snapshot.value.receivedAt.getTime() / 1000) * 1000)
  .toLocaleString(locale.value, {
    ...dateFields, hour: '2-digit', minute: '2-digit', second: '2-digit',
  }))
let liveHistory = createLiveHistory()
const history = shallowRef(liveHistory.view())
let historyBreak = true
let backfill = createBackfillQueue()
let backfillTimer: ReturnType<typeof setTimeout> | undefined
let backfillDue = Infinity
let backfillRequest: AbortController | undefined
let activeBackfillRange: { start: number; end: number } | undefined
let nextBackfillAt = 0
let backfillFailures = 0
let backfillReady = false
const recorderClock = ref<number>()
const clockUnavailable = ref(false)
const backfillStatus = shallowRef(backfill.summary(-Infinity))
const backfillFinishedRecently = ref(false)
let backfillNoticeTimer: ReturnType<typeof setTimeout> | undefined
const suggestedChannels = shallowRef<string[]>()
const error = shallowRef<RecorderError>()
const storageIssue = ref(false)
const profileDialog = ref<InstanceType<typeof RecorderSettingsDialog>>()
const activeOrigin = shallowRef<URL>()
const recorderMetadata = shallowRef<LprRecorderMetadata>()
const channelScales = shallowRef<Record<string, KnownPlotScale>>({})
const dynamicPlotScale = ref(false)

try {
  demo.value = loadDemoProfile(window.localStorage, demo.value)
  const saved = loadRecorderPreferences(window.localStorage, demo.value)
  profiles.value = saved.profiles
  selectedId.value = saved.selected?.id ?? ''
  address.value = saved.selected?.origin ?? ''
  locale.value = saved.language
  dynamicPlotScale.value = loadDynamicPlotScale(window.localStorage)
} catch {
  storageIssue.value = true
}

const orderedProfiles = computed(() =>
  [...profiles.value].sort((left, right) =>
    (left.name || left.origin).localeCompare(right.name || right.origin, locale.value),
  ),
)
const options = computed(() => [{ ...demo.value, name: demo.value.name || t('demo') }, ...orderedProfiles.value])
const archiveDefaultRecorder = computed(() => {
  if (isDemo.value) return demo.value.origin
  if (activeOrigin.value) return recorderAddress(activeOrigin.value)
  try { return recorderAddress(parseRecorderAddress(address.value)) } catch { return '' }
})
const archiveRecorders = computed(() => {
  const preferred = archiveDefaultRecorder.value
  const byOrigin = new Map(options.value.map(profile => [profile.origin, profile]))
  if (preferred && !byOrigin.has(preferred)) return [{ origin: preferred, name: '' }, ...byOrigin.values()]
  return [...byOrigin.values()]
})
const selectedProfile = computed(() => isDemo.value ? demo.value : profiles.value.find(profile => profile.id === selectedId.value))
const recorderTitle = computed(() => {
  if (!snapshot.value) return
  return selectedProfile.value?.name || recorderMetadata.value?.deviceName ||
    selectedProfile.value?.origin || (activeOrigin.value && recorderAddress(activeOrigin.value))
})
const recorderDetails = computed(() =>
  snapshot.value ? recorderDetailFields(recorderMetadata.value, recorderTitle.value, locale.value) : [],
)
const showRecorderHint = computed(() => !monitoring.value && !snapshot.value && !error.value)
const connectionState = computed(() => {
  if ((monitoring.value && !visible.value) || (!monitoring.value && snapshot.value)) return 'paused'
  if (error.value) return error.value.code === 'invalidAddress' ? 'invalid' : 'error'
  if (!monitoring.value) return 'idle'
  return snapshot.value ? 'active' : 'connecting'
})
const connectionTones = {
  idle: 'neutral',
  connecting: 'info',
  active: 'success',
  paused: 'neutral',
  invalid: 'error',
  error: 'error',
} as const
watch([() => selectedProfile.value?.id, () => selectedProfile.value?.origin], () => {
  channelScales.value = {}
  const profile = selectedProfile.value
  if (profile) withStorage(storage => { channelScales.value = loadChannelScales(storage, profile) })
}, { immediate: true })
watch(dynamicPlotScale, value => withStorage(storage => storeDynamicPlotScale(storage, value)))
const periodSeconds = computed(() => selectedProfile.value?.periodSeconds ?? defaultPeriodSeconds)
const backfillMessage = computed(() => {
  const { loading, pending, received, unavailable } = backfillStatus.value
  if (loading) return 'backfill.loading'
  if (clockUnavailable.value) return backfillFinishedRecently.value ? (received ? 'backfill.partial' : 'backfill.incomplete') : undefined
  if (pending) return 'backfill.pending'
  if (unavailable && backfillFinishedRecently.value) return received ? 'backfill.partial' : 'backfill.incomplete'
  if (received && backfillFinishedRecently.value) return 'backfill.done'
})
const readFailure = computed(() => {
  const failure = error.value
  if (failure && failure.code !== 'invalidAddress' &&
    (monitoring.value ? visible.value : !snapshot.value)) {
    return t(`errors.${failure.code}`, { status: failure.status })
  }
})
const monitoringStatus = computed(() => {
  if (monitoring.value && !visible.value) return { text: t('pausedHidden'), tone: 'neutral' } as const
  if (readFailure.value) return
  if (!monitoring.value) {
    if (snapshot.value) return { text: t('paused'), tone: 'neutral' } as const
    if (showRecorderHint.value) return { text: t('monitoring.recorderHint'), tone: 'neutral' } as const
    return
  }
  if (!snapshot.value) return { text: t('loading'), tone: 'info' } as const
  const message = backfillMessage.value
  if (!message) return
  if (message === 'backfill.partial' || message === 'backfill.incomplete') {
    return { text: t(message), tone: 'warning' } as const
  }
  return { text: t(message), tone: message === 'backfill.done' ? 'success' : 'info' } as const
})
const chartProfile = computed(() => {
  const profile = selectedProfile.value
  if (!profile || profile.collapsedChannels !== undefined || !suggestedChannels.value) return profile
  const shown = new Set(suggestedChannels.value)
  const collapsedChannels = [...new Set(history.value.options.map(entry => entry.channel.number))]
    .filter(number => !shown.has(number))
  return { ...profile, collapsedChannels }
})
const backfillChannels = computed(() => {
  const collapsed = new Set(chartProfile.value?.collapsedChannels)
  const archiveChannels = suggestedChannels.value && new Set(suggestedChannels.value)
  return snapshot.value?.channels.filter(channel => !collapsed.has(channel.number || channel.name) &&
    (!archiveChannels || archiveChannels.has(channel.number))) ?? []
})
watch(() => JSON.stringify(backfillChannels.value.map(liveChannelKey)), () => {
  // Keep downloaded readings, but obsolete jobs/results must not survive a channel change.
  clearBackfillNotice()
  backfillRequest?.abort()
  backfill = createBackfillQueue()
  backfillFailures = 0
  nextBackfillAt = 0
  clockUnavailable.value = false
  planBackfill()
  scheduleBackfill()
})
const refreshIntervalSeconds = computed(() => selectedProfile.value?.refreshIntervalSeconds ?? liveIntervalSeconds)
const polling = createLivePolling(readCurrent, () => visible.value, () => refreshIntervalSeconds.value)
watch(refreshIntervalSeconds, () => polling.intervalChanged())
watch(periodSeconds, () => {
  planBackfill()
  scheduleBackfill()
})
const addressInvalid = computed(() => error.value?.code === 'invalidAddress')
document.documentElement.lang = locale.value
watch(locale, (language) => {
  document.documentElement.lang = language
  withStorage((storage) => storeInterfaceLanguage(storage, language === 'en' ? 'en' : 'uk'))
})

function updateVisibility() {
  visible.value = !document.hidden
  if (!visible.value) {
    historyBreak = true
    pauseBackfill()
  }
  polling.visibilityChanged()
}

onMounted(() => document.addEventListener('visibilitychange', updateVisibility))
onUnmounted(() => {
  document.removeEventListener('visibilitychange', updateVisibility)
  polling.stop()
  pauseBackfill()
})

function withStorage(operation: (storage: Storage) => void) {
  try {
    operation(window.localStorage)
    storageIssue.value = false
    return true
  } catch {
    storageIssue.value = true
    return false
  }
}

function stopMonitoring() {
  monitoring.value = false
  historyBreak = true
  polling.stop()
  pauseBackfill()
}

function clearReadings() {
  stopMonitoring()
  activeOrigin.value = undefined
  snapshot.value = undefined
  recorderMetadata.value = undefined
  liveHistory = createLiveHistory()
  resetBackfill()
  history.value = liveHistory.view()
  error.value = undefined
}

function clearBackfillNotice() {
  clearTimeout(backfillNoticeTimer)
  backfillNoticeTimer = undefined
  backfillFinishedRecently.value = false
}

function pauseBackfill() {
  clearBackfillNotice()
  backfillReady = false
  clearTimeout(backfillTimer)
  backfillTimer = undefined
  backfillDue = Infinity
  backfillRequest?.abort()
}

function resetBackfill() {
  pauseBackfill()
  backfill = createBackfillQueue()
  backfillStatus.value = backfill.summary(-Infinity)
  suggestedChannels.value = undefined
  nextBackfillAt = 0
  backfillFailures = 0
  recorderClock.value = undefined
  clockUnavailable.value = false
  liveHistory.clearArchive()
}

function planBackfill() {
  const latest = snapshot.value?.receivedAt.getTime()
  if (latest === undefined) return
  const visible = { start: latest - periodSeconds.value * 1000, end: latest }
  let start = Infinity
  let end = -Infinity
  for (const missing of liveHistory.missingArchive(visible, backfillChannels.value)) {
    start = Math.min(start, missing.start)
    end = Math.max(end, missing.end)
  }
  if (start < end) backfill.add(start, end)
}

function scheduleBackfill() {
  const latest = snapshot.value?.receivedAt.getTime()
  if (latest === undefined) return
  const from = latest - periodSeconds.value * 1000
  backfill.prune(from)
  const activeRange = activeBackfillRange
  if (activeRange && (activeRange.end <= from || !backfillChannels.value.length)) backfillRequest?.abort()
  backfillStatus.value = backfill.summary(from)
  if (!backfillChannels.value.length || !backfillReady || backfillRequest || clockUnavailable.value) return
  const due = Math.max(backfill.nextDue(from), nextBackfillAt)
  if (due === backfillDue) return
  clearTimeout(backfillTimer)
  backfillTimer = undefined
  backfillDue = due
  if (Number.isFinite(due)) {
    backfillTimer = setTimeout(() => {
      backfillTimer = undefined
      backfillDue = Infinity
      void readBackfill()
    }, Math.max(0, due - Date.now()))
  }
}

async function readBackfill() {
  const current = snapshot.value
  const origin = activeOrigin.value
  if (!current || !origin || !backfillReady || backfillRequest) return
  const latestTime = current.receivedAt.getTime()
  const now = Date.now()
  if (now - latestTime > refreshIntervalSeconds.value * 1000 + 2000) return
  const from = latestTime - periodSeconds.value * 1000
  const queue = backfill
  const requestedChannels = [...backfillChannels.value]
  if (!requestedChannels.length) return
  const range = queue.next(from, now)
  if (!range) return
  clearBackfillNotice()
  const controller = new AbortController()
  const { signal } = controller
  backfillRequest = controller
  activeBackfillRange = range
  queue.begin(range)
  scheduleBackfill()
  let remainingBackfill: { start: number; end: number }[] | undefined
  let result: BackfillCoverage | 'error' | 'canceled' | 'clock' = 'error'
  try {
    const demoMode = isSimulatedDemo.value
    if (!demoMode && recorderClock.value === undefined) {
      const observed = await probeRecorderClock(origin, signal)
      signal.throwIfAborted()
      recorderClock.value = observed.clock
      if (observed.recorder) recorderMetadata.value = observed.recorder
    }
    const offset = demoMode ? 0 : recorderClock.value
    if (offset === undefined) {
      result = 'clock'
      return
    }
    let archive
    if (demoMode) {
      const request = demoArchive(archiveClockTime(range.start, 0), archiveClockTime(range.end, 0))
      archive = parseLprArchive(new Uint8Array(await (await request.read(signal)).arrayBuffer()))
    } else {
      const response = await readMonitoringArchive(origin, range, offset, signal)
      signal.throwIfAborted()
      if (response.clock === undefined) throw new RecorderError('invalidResponse')
      if (Math.abs(response.clock - offset) > 2) {
        recorderClock.value = response.clock
        return
      }
      archive = response.archive
    }
    signal.throwIfAborted()
    if (queue !== backfill || !queue.contains(range)) { result = 'canceled'; return }
    const latest = snapshot.value ?? current
    const visibleRange = { start: Math.max(range.start, latest.receivedAt.getTime() - periodSeconds.value * 1000), end: range.end }
    if (visibleRange.start >= visibleRange.end) { result = 'canceled'; return }
    if (archive.recorder) recorderMetadata.value = archive.recorder
    const readings = archivedReadings(archive, latest.channels, visibleRange, offset, requestedChannels)
    rememberChannelScales(origin, readings.scales)
    liveHistory.addArchive(readings.points, latest.receivedAt.getTime() - secondsPerDay * 1000)
    history.value = liveHistory.view()
    suggestedChannels.value ??= readings.suggestedChannels
    const missing = liveHistory.missingArchive(visibleRange, requestedChannels)
    result = missing.length ? readings.coverage === 'empty' ? 'empty' : 'partial' : 'filled'
    remainingBackfill = missing
  } catch {
    if (signal.aborted) result = 'canceled'
    else if (!isSimulatedDemo.value) recorderClock.value = undefined
  } finally {
    const finishedAt = Date.now()
    queue.finish(range, result === 'clock' ? 'canceled' : result, finishedAt, remainingBackfill)
    if (queue === backfill) {
      if (result === 'error' || result === 'clock') backfillFailures += 1
      else if (result !== 'canceled') backfillFailures = 0
      if (backfillFailures >= 3 && !isSimulatedDemo.value && recorderClock.value === undefined) clockUnavailable.value = true
      const delay = clockUnavailable.value ? 300_000 : backfillFailures ? Math.min(20_000 * backfillFailures, 60_000) : 3000
      nextBackfillAt = finishedAt + delay
    }
    backfillRequest = undefined
    activeBackfillRange = undefined
    scheduleBackfill()
    const { loading, pending, received, unavailable } = backfillStatus.value
    if (queue === backfill && result !== 'canceled' && backfillReady &&
      !loading && (!pending || clockUnavailable.value) && (received || unavailable || clockUnavailable.value)) {
      backfillFinishedRecently.value = true
      backfillNoticeTimer = setTimeout(clearBackfillNotice, backfillNoticeMs)
    }
  }
}

function updateAddress(value: string, chosenId?: string) {
  let normalized = value.trim()
  if (normalized !== demo.value.origin) {
    try { normalized = recorderAddress(parseRecorderAddress(value)) } catch { /* Keep incomplete input. */ }
  }
  const profile = options.value.find(item => chosenId ? item.id === chosenId : item.origin === normalized)
  if (value !== address.value) clearReadings()
  address.value = value
  const id = profile?.id ?? ''
  if (selectedId.value !== id) {
    selectedId.value = id
    withStorage((storage) => storeRecorderSelection(storage, id))
  }
}

function openProfileEditor() {
  storageIssue.value = false
  profileDialog.value?.showModal()
}

function rememberChannelScales(origin: URL, incoming: ReadonlyMap<string, KnownPlotScale>) {
  const profile = selectedProfile.value
  if (!profile || new URL(profile.origin).href !== origin.href) return
  const merged = mergePlotScales(channelScales.value, incoming)
  if (merged === channelScales.value) return
  channelScales.value = merged
  withStorage(storage => {
    const saved = loadChannelScales(storage, profile)
    const latest = mergePlotScales(saved, Object.entries(merged))
    if (latest !== saved) storeChannelScales(storage, profile, latest)
    channelScales.value = latest
  })
}
function persistProfile(profile: RecorderProfile) {
  if (!withStorage((storage) => storeRecorderProfile(storage, profile))) return false
  profiles.value = [...profiles.value.filter((entry) => entry.id !== profile.id), profile]
  selectedId.value = profile.id
  address.value = profile.origin
  withStorage((storage) => storeRecorderSelection(storage, profile.id))
  return true
}

function saveCollapsedChannels(id: string, collapsedChannels: string[]) {
  if (id === demo.value.id) {
    demo.value = { ...demo.value, collapsedChannels }
    withStorage(storage => storeDemoProfile(storage, demo.value))
    return
  }
  const profile = profiles.value.find(item => item.id === id)
  if (!profile) return
  const updated = { ...profile, collapsedChannels }
  profiles.value = profiles.value.map(item => item.id === id ? updated : item)
  withStorage(storage => storeRecorderProfile(storage, updated))
}

function saveProfile(settings: Omit<RecorderProfile, 'id'>, dynamicScale: boolean) {
  if (isDemo.value) {
    const profile = { ...demo.value, ...settings }
    if (!withStorage(storage => storeDemoProfile(storage, profile))) return
    demo.value = profile
  } else {
    const previous = selectedProfile.value ?? profiles.value.find(item => item.origin === settings.origin)
    const profile = {
      ...settings,
      collapsedChannels: previous?.collapsedChannels,
      id: previous?.id ?? crypto.randomUUID(),
    }
    if (!persistProfile(profile)) return
    if (!activeOrigin.value || recorderAddress(activeOrigin.value) !== profile.origin) clearReadings()
  }
  dynamicPlotScale.value = dynamicScale
  profileDialog.value?.close()
}

function deleteProfile() {
  const profile = selectedProfile.value
  if (isDemo.value || !profile || !window.confirm(t('confirmDelete', { name: profile.name || profile.origin }))) {
    return
  }
  if (!withStorage((storage) => removeRecorderProfile(storage, profile.id))) return
  profiles.value = profiles.value.filter((entry) => entry.id !== profile.id)
  updateAddress('')
  profileDialog.value?.close()
}

function toggleMonitoring() {
  recorderInput.value?.close()
  if (monitoring.value) {
    stopMonitoring()
    return
  }
  let origin: URL
  try {
    origin = isDemo.value ? new URL(demo.value.origin) : parseRecorderAddress(address.value)
  } catch (failure) {
    if (!(failure instanceof RecorderError)) throw failure
    error.value = failure
    return
  }
  if (!isDemo.value) {
    const baseAddress = recorderAddress(origin)
    const existing = selectedProfile.value?.origin === baseAddress
      ? selectedProfile.value
      : profiles.value.find(profile => profile.origin === baseAddress)
    persistProfile(existing ?? {
      id: crypto.randomUUID(), name: '', origin: baseAddress, refreshIntervalSeconds: liveIntervalSeconds,
    })
  }
  error.value = undefined
  activeOrigin.value = origin
  monitoring.value = true
  polling.start()
}

async function readCurrent(signal: AbortSignal): Promise<boolean> {
  const origin = activeOrigin.value
  if (!origin) return false

  try {
    const channels = await readLiveChannels(origin, isSimulatedDemo.value ? async () => demoChannelResponse(Date.now()) : readJson, signal)
    if (signal.aborted) return false
    const receivedAt = new Date()
    const previous = snapshot.value?.receivedAt.getTime()
    const time = receivedAt.getTime()
    if (previous !== undefined && time < previous) {
      resetBackfill()
      liveHistory = createLiveHistory()
    }
    const interrupted = historyBreak || (previous !== undefined && time - previous > refreshIntervalSeconds.value * 1000 + 2000)
    snapshot.value = { channels, receivedAt }
    liveHistory.append(time, snapshot.value.channels, interrupted)
    if (clockUnavailable.value && (interrupted || time >= nextBackfillAt)) {
      clockUnavailable.value = false
      backfillFailures = 0
      nextBackfillAt = 0
    }
    if (previous === undefined || time < previous || interrupted) planBackfill()
    const keepFrom = time - secondsPerDay * 1000
    backfill.prune(keepFrom)
    liveHistory.pruneArchive(keepFrom)
    backfillReady = true
    scheduleBackfill()
    history.value = liveHistory.view()
    historyBreak = false
    error.value = undefined
    return true
  } catch (failure) {
    if (!signal.aborted) {
      historyBreak = true
      pauseBackfill()
      error.value = failure instanceof RecorderError ? failure : new RecorderError('network')
    }
    return false
  }
}
</script>

<template>
  <header class="row">
    <div class="header-left">
      <h1>LPZ Recorder Tools</h1>
      <span class="header-divider" aria-hidden="true">|</span>
      <nav class="header-switch" :aria-label="t('workspace')">
        <template v-for="(label, section) in sections" :key="section">
          <span v-if="view === section" aria-current="page">{{ t(label) }}</span>
          <a v-else :href="sectionLinks[section]" @click.prevent="view = section">{{ t(label) }}</a>
        </template>
      </nav>
    </div>
    <div class="header-switch" role="group" :aria-label="t('language')">
      <template v-for="(label, code) in languages" :key="code">
        <span v-if="locale === code" aria-current="true">{{ label }}</span>
        <a v-else :href="'?lang=' + code + sectionLinks[view]" @click.prevent="locale = code">{{ label }}</a>
      </template>
    </div>
  </header>

  <main>
    <div v-show="view === 'live'">
    <form @submit.prevent="toggleMonitoring">
      <div>
        <div class="field-label status-heading">
          <span id="recorder-address-label">{{ t('monitoring.connection') }}</span>
          <span class="status-badge" :data-tone="connectionTones[connectionState]">{{ t(`monitoring.connectionState.${connectionState}`) }}</span>
        </div>
        <div class="row">
          <RecorderInput id="recorder-address" ref="recorderInput" :value="address" :options="options"
            :selected-id="selectedId" labelled-by="recorder-address-label" :invalid="addressInvalid"
            :described-by="addressInvalid ? 'read-error' : showRecorderHint ? 'monitoring-status' : undefined"
            @change="updateAddress" />
          <button type="submit" :disabled="!monitoring && !address.trim()">
            {{ monitoring ? t('pause') : snapshot ? t('resume') : t('connect') }}
          </button>
          <button type="button" class="recorder-settings-action" :aria-label="t('configure')" :title="t('configure')"
            aria-haspopup="dialog" @click="openProfileEditor()">
            <MaterialIcon name="settings" />
          </button>
        </div>
        <div v-if="snapshot || monitoringStatus || readFailure || addressInvalid || storageIssue" class="status-messages">
          <StatusMessage v-if="snapshot" tone="success" :datetime="snapshot.receivedAt.toISOString()"
            :text="t('lastRead', { time: receivedTime })" />
          <StatusMessage v-if="monitoringStatus" id="monitoring-status" role="status"
            :tone="monitoringStatus.tone" :text="monitoringStatus.text" />
          <StatusMessage v-if="readFailure" tone="error" role="alert" :text="readFailure" />
          <StatusMessage v-if="readFailure && monitoring" tone="info" role="status" :text="t('retrying')" />
          <StatusMessage v-if="addressInvalid" id="read-error" tone="error" role="alert" :text="t('errors.invalidAddress')" />
          <StatusMessage v-if="storageIssue" tone="warning" role="alert" :text="t('storageIssue')" />
        </div>
      </div>
    </form>

    <RecorderSettingsDialog ref="profileDialog" :address="address" :profile="selectedProfile"
      :is-demo="isDemo" :storage-issue="storageIssue" :dynamic-scale="dynamicPlotScale" @save="saveProfile" @remove="deleteProfile" />

    <RecorderSummary v-if="recorderTitle" :title="recorderTitle" :details="recorderDetails" :clock-offset="isSimulatedDemo ? 0 : recorderClock" />
    <LiveChart :key="selectedId" :dynamic-scale="dynamicPlotScale" :scales="channelScales"
      :history="history" :seconds="periodSeconds" :recorder="chartProfile" :snapshot="snapshot"
      @collapse="saveCollapsedChannels" />
    </div>
    <ArchiveView v-show="view === 'archive'" :dynamic-scale="dynamicPlotScale"
      :simulated-demo-origin="simulatedDemoOrigin" :recorders="archiveRecorders" :default-recorder="archiveDefaultRecorder"
      @collapse="saveCollapsedChannels" />
  </main>
  <footer class="app-footer">
    <a href="https://github.com/yuriyapostol/lpz-recorder-tools" target="_blank" rel="noopener noreferrer">
      <svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
      </svg>
      {{ t('githubProject') }}
    </a>
  </footer>
</template>

