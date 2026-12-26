import { build } from 'esbuild'
import { readFileSync as read, writeFileSync as write, mkdirSync, copyFileSync } from 'node:fs'
const app = (
  await build({
    entryPoints: ['src/main.js'],
    loader: { '.jpg': 'dataurl' },
    bundle: true,
    write: false,
    minify: true,
    legalComments: 'inline',
    target: 'es2021',
  })
).outputFiles[0].text
const fonts = [
  ['Race', '@fontsource/barlow-condensed/files/barlow-condensed-latin-800-italic'],
  ['Heavy', '@fontsource/barlow/files/barlow-latin-900-italic'],
  ['UI', '@fontsource-variable/inter/files/inter-latin-wght-normal'],
]
  .map(([name, path]) => {
    const data = read('node_modules/' + path + '.woff2').toString('base64')
    return `@font-face{font-family:${name};font-weight:${name === 'UI' ? '100 900' : 'normal'};src:url(data:font/woff2;base64,${data}) format("woff2")}`
  })
  .join('')
const notices =
  read('src/assets/CREDITS.txt', 'utf8') +
  '\n' +
  [
    '@fontsource/barlow/LICENSE',
    '@fontsource/barlow-condensed/LICENSE',
    '@fontsource-variable/inter/LICENSE',
    'gl-matrix/LICENSE.md',
    'peerjs/LICENSE',
    'eventemitter3/LICENSE',
    'peerjs-js-binarypack/LICENSE',
    '@msgpack/msgpack/LICENSE',
    'sdp/LICENSE',
    'webrtc-adapter/LICENSE.md',
  ]
    .map((path) => path + '\n' + read('node_modules/' + path, 'utf8'))
    .join('\n\n')
const html = read('src/index.html', 'utf8')
  .replace('/*css*/', () => fonts + read('src/ui.css', 'utf8'))
  .replace('//bundle', () => app)
  .replace(
    '</body>',
    () => '<script type="text/plain" id="third-party-licenses">' + notices + '</script></body>',
  )
mkdirSync('dist', { recursive: true })
write('dist/index.html', html)
copyFileSync('src/cover.jpg', 'dist/cover.jpg')
