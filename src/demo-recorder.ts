import { createApp } from 'vue'
import { createI18n } from 'vue-i18n'
import DemoRecorder from './DemoRecorder.vue'
import { messages } from './locales/messages'
import { loadRecorderPreferences } from './storage/recorder-preferences'
import './style.css'

const root = document.querySelector<HTMLElement>('#demo-recorder')!
let locale = 'uk'
try { locale = loadRecorderPreferences(localStorage).language } catch { /* Storage is optional. */ }
const i18n = createI18n({ legacy: false, locale, fallbackLocale: 'uk', messages })

createApp(DemoRecorder, { archivePage: root.dataset.page === 'archive' }).use(i18n).mount(root)
