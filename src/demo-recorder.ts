import { demoArchive, demoArchiveBounds } from './api/adapters/demo-archive'
import { RecorderError } from './api/recorder-error'
import { localArchivePeriod, localDateTime } from './core/archives/local-period'
import { downloadBlob } from './exporters/download'
import { messages } from './locales/messages'
import { loadRecorderPreferences, type InterfaceLanguage } from './storage/recorder-preferences'
import './fonts.css'
import './demo-pages.css'

let locale: InterfaceLanguage = 'uk'
try { locale = loadRecorderPreferences(localStorage).language } catch { /* Storage is optional. */ }
const labels = messages[locale]
const form = document.querySelector<HTMLFormElement>('#archive-form')!
const all = form.querySelector<HTMLInputElement>('#Check1')!
const selected = form.querySelector<HTMLInputElement>('#Check2')!
const from = form.querySelector<HTMLInputElement>('#meeting-time1')!
const to = form.querySelector<HTMLInputElement>('#meeting-time2')!
const copy = form.querySelector<HTMLInputElement>('#button')!
const status = document.querySelector('#archive-status')!
const error = document.querySelector('#archive-error')!
const fileSystem = window as Window & {
  showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>
}

document.documentElement.lang = locale
if (locale === 'en') {
  document.title = 'Demo archive · LPZ Recorder Tools'
  document.querySelector('h1')!.textContent = 'Download archive file'
  all.parentElement!.querySelector('span')!.textContent = 'All time'
  from.labels![0].textContent = labels.archive.from
  to.labels![0].textContent = labels.archive.to
  copy.value = labels.archive.copyArchive
}
selected.parentElement!.querySelector('span')!.textContent = locale === 'en'
  ? 'Choose a range in local time' : 'Виберіть період за місцевим часом'

const initial = demoArchiveBounds()
from.value = localDateTime(Date.parse(initial.from + 'Z'))
to.value = localDateTime(Date.parse(initial.to + 'Z'))

function updateMode(useAll: boolean) {
  all.checked = useAll
  selected.checked = !useAll
  from.disabled = to.disabled = useAll
}

all.addEventListener('change', () => updateMode(true))
selected.addEventListener('change', () => updateMode(false))
form.addEventListener('submit', event => {
  event.preventDefault()
  void saveArchive()
})
copy.addEventListener('click', () => void saveArchive())

async function saveArchive() {
  if (copy.disabled) return
  const controller = new AbortController()
  const cancel = () => controller.abort()
  window.addEventListener('pagehide', cancel, { once: true })
  copy.disabled = true
  error.textContent = ''
  status.textContent = labels.loading
  try {
    let period = demoArchiveBounds()
    if (!all.checked) {
      const local = localArchivePeriod(from.value, to.value)
      if (!local) throw new RecorderError('invalidPeriod')
      period = { from: new Date(local.start).toISOString().slice(0, 19), to: new Date(local.end).toISOString().slice(0, 19) }
    }
    const archive = demoArchive(period.from, period.to)
    if (fileSystem.showSaveFilePicker) {
      const file = await fileSystem.showSaveFilePicker({ suggestedName: archive.name })
      await archive.write(() => file.createWritable(), controller.signal)
      status.textContent = labels.archive.saved.replace('{name}', file.name)
    } else {
      downloadBlob(await archive.read(controller.signal), archive.name)
      status.textContent = ''
    }
  } catch (failure) {
    status.textContent = ''
    if (failure instanceof DOMException && failure.name === 'AbortError') return
    error.textContent = failure instanceof RecorderError && failure.code in labels.errors
      ? labels.errors[failure.code as keyof typeof labels.errors] : labels.archive.readFailed
  } finally {
    copy.disabled = false
    window.removeEventListener('pagehide', cancel)
  }
}
