import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'

// Preserve the normal, cacheable Vite output alongside a single offline HTML file.
const types: Record<string, string> = {
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.mp3': 'audio/mpeg', '.woff': 'font/woff', '.woff2': 'font/woff2', '.gz': 'application/octet-stream',
}
function inline(file: string) {
  const mime = types[extname(file)]
  if (!mime) throw new Error('Unknown asset type ' + file)
  return `data:${mime};base64,${readFileSync(join('dist', file)).toString('base64')}`
}
const lookup: Record<string, string> = { 'crest.svg': inline('crest.svg') }
for (const folder of ['audio', 'music', 'units', 'models', 'art']) {
  for (const filename of readdirSync(join('dist', folder))) {
    const path = `${folder}/${filename}`
    // The sky and print texture are embedded through the stylesheet.
    if (path !== 'art/kingdom.webp' && path !== 'art/paper.svg') lookup[path] = inline(path)
  }
}

const page = readFileSync('dist/index.html', 'utf8')
const notices = ['react', 'react-dom', 'scheduler', 'three', '@fontsource/lilita-one', '@fontsource/luckiest-guy']
  .map(pkg => pkg + '\n' + readFileSync(join('node_modules', pkg, 'LICENSE'), 'utf8'))
  .join('\n\n')
writeFileSync('dist/NOTICE.txt', notices)
const cssTag = /<link rel="stylesheet"[^>]*href="([^"]+)">/
const scriptTag = /<script type="module"[^>]*src="([^"]+)"><\/script>/
const style = page.match(cssTag)?.[1]
const script = page.match(scriptTag)?.[1]
if (!style || !script) throw new Error('Could not find Vite entry points')
const css = readFileSync(join('dist', style), 'utf8').replace(
  /url\(["']?([^)"']+)["']?\)/g, (_, path: string) => `url(${inline(join(dirname(style), path))})`,
)
const js = readFileSync(join('dist', script), 'utf8').replaceAll('</script', '<\\/script')
const bundled = page
  .replace('</body>', () => '<script type="text/plain" id="notices">' + notices + '</script></body>')
  .replace(/<link rel="preload"[^>]+>/, '')
  .replace('./crest.svg', lookup['crest.svg'])
  .replace(cssTag, () => `<style>${css}</style>`)
  .replace(scriptTag, () => `<script type="module">window.rumbleRowAssets=${JSON.stringify(lookup)};\n${js}</script>`)
writeFileSync('dist/RumbleRow.html', bundled)
console.log('Offline demo written to dist/RumbleRow.html')
