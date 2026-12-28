import { createApp } from 'vue'
import { createI18n } from 'vue-i18n'
import App from './App.vue'
import { messages } from './locales/messages'
import './style.css'

const i18n = createI18n({
  legacy: false,
  locale: 'uk',
  fallbackLocale: 'uk',
  messages,
})

const root = document.querySelector<HTMLElement>('#app')!
createApp(App, { demoHttp: root.dataset.demoTransport === 'http' }).use(i18n).mount(root)
