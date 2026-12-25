import { demoChannelResponse } from './core/channels/demo'
import { loadRecorderPreferences } from './storage/recorder-preferences'
import './demo-pages.css'

const table = document.querySelector<HTMLTableElement>('#table_channels')!
const clock = document.querySelector('#recorder-clock')!
const archiveButton = document.querySelector<HTMLInputElement>('#button')!
let language = 'uk'
try { language = loadRecorderPreferences(localStorage).language } catch { /* Storage is optional. */ }

if (language === 'en') {
  document.documentElement.lang = 'en'
  document.title = 'Demo recorder · LPZ Recorder Tools'
  document.querySelector('h1')!.textContent = 'Demo recorder'
  for (const [index, label] of ['№', 'Channel', 'Value', 'Units'].entries()) {
    table.rows[0].cells[index].textContent = label
  }
  archiveButton.value = 'Copy archive'
}

function updateReadings() {
  while (table.rows.length > 1) table.deleteRow(-1)
  for (const channel of demoChannelResponse(Date.now()).channels) {
    const row = table.insertRow()
    for (const value of [channel.Number, channel.channelName, channel.channelValue, channel.channelUnits]) {
      row.insertCell().textContent = String(value)
    }
  }
}

archiveButton.addEventListener('click', () => window.open(new URL('archive/', location.href), '_blank', 'noopener'))
if (!clock.textContent) clock.textContent = new Date().toISOString().slice(0, 19).replace('T', ' ')
updateReadings()
setInterval(updateReadings, 1000)
