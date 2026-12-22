import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const manifestPath = path.join(root, 'public/manifest.webmanifest')
const swPath = path.join(root, 'public/sw.js')
const htmlPath = path.join(root, 'index.html')

function fail(message) {
  console.error(`PWA check failed: ${message}`)
  process.exitCode = 1
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
const sw = fs.readFileSync(swPath, 'utf8')
const html = fs.readFileSync(htmlPath, 'utf8')

if (manifest.display !== 'standalone') fail('manifest display must be standalone')
if (!manifest.start_url || !manifest.scope) fail('manifest start_url and scope are required')
if (!manifest.name || !manifest.short_name) fail('manifest app names are required')
if (!Array.isArray(manifest.icons) || manifest.icons.length < 2) fail('at least two install icons are required')

for (const icon of manifest.icons || []) {
  const iconPath = path.join(root, 'public', icon.src.replace(/^\//, ''))
  if (!fs.existsSync(iconPath)) fail(`manifest icon is missing: ${icon.src}`)
  if (!icon.sizes || !icon.type) fail(`manifest icon metadata is incomplete: ${icon.src}`)
}

for (const route of ['/auth/', '/rest/', '/storage/', '/functions/', '/realtime/']) {
  if (!sw.includes(route)) fail(`service worker must bypass ${route}`)
}

if (!sw.includes("request.headers.has('authorization')")) {
  fail('service worker must bypass requests carrying authorization headers')
}
if (!html.includes('rel="manifest"')) fail('index.html must link the web app manifest')
if (!html.includes('theme-color')) fail('index.html must declare theme color')

if (!process.exitCode) console.log('PWA manifest, icons, metadata and cache exclusions look valid.')
