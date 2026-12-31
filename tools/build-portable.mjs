import { build } from 'vite'
import vue from '@vitejs/plugin-vue'
import { readFile, writeFile, rm } from 'node:fs/promises'
import { resolve } from 'node:path'

const out = resolve('dist-portable')
await build({
  configFile: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  base: './',
  publicDir: false,
  plugins: [vue()],
  build: {
    target: 'chrome109',
    cssTarget: 'chrome109',
    outDir: out,
    emptyOutDir: true,
    lib: {
      entry: resolve('src/main.ts'),
      name: 'LPZRecorderTools',
      formats: ['iife'],
      fileName: () => 'app.js',
      cssFileName: 'app',
    },
  },
})
// Keep the portable distribution independent of the web build and of HTTP.
const js = await readFile(resolve(out, 'app.js'), 'utf8')
let css = await readFile(resolve(out, 'app.css'), 'utf8')
const font = await readFile('public/fonts/roboto/RobotoVariable.ttf')
css = css.replace(/url\(["']?[^)"']*RobotoVariable\.ttf["']?\)/g,
  'url(data:font/ttf;base64,' + font.toString('base64') + ')')
const template = await readFile('index.html', 'utf8')
const html = template
  .replace(/<script src="\/demo\/transport\.js"><\/script>/, '')
  .replace(/<script type="module" src="\/src\/main\.ts"><\/script>/,
    () => '<script>' + js.replace(/<\/script/gi, '<\\/script') + '</script>')
  .replace('</head>', () => '<style>' + css.replace(/<\/style/gi, '<\\/style') + '</style></head>')
if (html.includes('src="/src/main.ts"') || html.includes('src="/demo/transport.js"')) {
  throw new Error('Portable HTML template has changed')
}
await writeFile(resolve(out, 'index.html'), html)
await rm(resolve(out, 'app.js'))
await rm(resolve(out, 'app.css'))
console.log('Portable entry: dist-portable/index.html')
