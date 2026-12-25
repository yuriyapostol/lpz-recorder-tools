import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'
import { demoRecorderHttp } from './tools/demo-recorder-http.ts'

export default defineConfig({
  base: './',
  input: ['index.html', 'demo/index.html', 'demo/archive/index.html'],
  plugins: [vue(), demoRecorderHttp()],
  test: { include: ['tests/**/*.test.ts'] },
})
