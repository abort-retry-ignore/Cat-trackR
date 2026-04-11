import fs from 'fs'
import path from 'path'
import sharp from 'sharp'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const publicDir = path.join(rootDir, 'public')
const splashDir = path.join(publicDir, 'apple-splash')
const emojiSvg = fs.readFileSync(path.join(rootDir, 'assets', 'cat-emoji.svg'), 'utf8')
const emojiDataUrl = `data:image/svg+xml;base64,${Buffer.from(emojiSvg).toString('base64')}`

const splashScreens = [
  { width: 1320, height: 2868 },
  { width: 2868, height: 1320 },
  { width: 1290, height: 2796 },
  { width: 2796, height: 1290 },
  { width: 1179, height: 2556 },
  { width: 2556, height: 1179 },
  { width: 1170, height: 2532 },
  { width: 2532, height: 1170 },
  { width: 1125, height: 2436 },
  { width: 2436, height: 1125 },
  { width: 1242, height: 2688 },
  { width: 2688, height: 1242 },
  { width: 828, height: 1792 },
  { width: 1792, height: 828 },
  { width: 1536, height: 2048 },
  { width: 2048, height: 1536 },
  { width: 1668, height: 2388 },
  { width: 2388, height: 1668 },
  { width: 1640, height: 2360 },
  { width: 2360, height: 1640 },
  { width: 2048, height: 2732 },
  { width: 2732, height: 2048 }
]

fs.mkdirSync(publicDir, { recursive: true })
fs.mkdirSync(splashDir, { recursive: true })

function roundedSquareSvg(size, insetRatio = 0.08) {
  const inset = Math.round(size * insetRatio)
  const innerSize = size - inset * 2
  const radius = Math.round(size * 0.26)
  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#f59e0b" />
          <stop offset="100%" stop-color="#f97316" />
        </linearGradient>
        <radialGradient id="glow" cx="28%" cy="20%" r="80%">
          <stop offset="0%" stop-color="rgba(255,255,255,0.34)" />
          <stop offset="100%" stop-color="rgba(255,255,255,0)" />
        </radialGradient>
      </defs>
      <rect width="${size}" height="${size}" rx="${radius}" fill="#0a0a0f" />
      <rect x="${inset}" y="${inset}" width="${innerSize}" height="${innerSize}" rx="${Math.round(radius * 0.84)}" fill="url(#bg)" />
      <rect x="${inset}" y="${inset}" width="${innerSize}" height="${Math.round(innerSize * 0.52)}" rx="${Math.round(radius * 0.84)}" fill="url(#glow)" />
      <image href="${emojiDataUrl}" x="${Math.round(size * 0.19)}" y="${Math.round(size * 0.17)}" width="${Math.round(size * 0.62)}" height="${Math.round(size * 0.62)}" />
    </svg>
  `
}

function splashSvg(width, height) {
  const portrait = height >= width
  const iconBox = Math.round(Math.min(width, height) * (portrait ? 0.28 : 0.22))
  const iconInset = Math.round(iconBox * 0.13)
  const iconRadius = Math.round(iconBox * 0.25)
  const iconX = Math.round((width - iconBox) / 2)
  const iconY = Math.round(height * (portrait ? 0.23 : 0.2))
  const titleSize = Math.round(Math.min(width, height) * (portrait ? 0.072 : 0.058))
  const subtitleSize = Math.round(titleSize * 0.34)
  const textY = iconY + iconBox + Math.round(titleSize * 1.3)

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <defs>
        <linearGradient id="bg" x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stop-color="#07080f" />
          <stop offset="100%" stop-color="#0f172a" />
        </linearGradient>
        <radialGradient id="sun" cx="50%" cy="20%" r="44%">
          <stop offset="0%" stop-color="rgba(245,158,11,0.26)" />
          <stop offset="100%" stop-color="rgba(245,158,11,0)" />
        </radialGradient>
        <radialGradient id="moon" cx="50%" cy="82%" r="42%">
          <stop offset="0%" stop-color="rgba(59,130,246,0.14)" />
          <stop offset="100%" stop-color="rgba(59,130,246,0)" />
        </radialGradient>
        <linearGradient id="panel" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="rgba(255,255,255,0.12)" />
          <stop offset="100%" stop-color="rgba(255,255,255,0.05)" />
        </linearGradient>
      </defs>
      <rect width="${width}" height="${height}" fill="url(#bg)" />
      <rect width="${width}" height="${height}" fill="url(#sun)" />
      <rect width="${width}" height="${height}" fill="url(#moon)" />
      <rect x="${iconX}" y="${iconY}" width="${iconBox}" height="${iconBox}" rx="${iconRadius}" fill="url(#panel)" stroke="rgba(255,255,255,0.14)" />
      <rect x="${iconX + iconInset}" y="${iconY + iconInset}" width="${iconBox - iconInset * 2}" height="${iconBox - iconInset * 2}" rx="${Math.round(iconRadius * 0.82)}" fill="rgba(245,158,11,0.16)" />
      <image href="${emojiDataUrl}" x="${Math.round(iconX + iconBox * 0.18)}" y="${Math.round(iconY + iconBox * 0.16)}" width="${Math.round(iconBox * 0.64)}" height="${Math.round(iconBox * 0.64)}" />
      <text x="50%" y="${textY}" text-anchor="middle" fill="#f8fafc" font-size="${titleSize}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-weight="700">Cat TrackR</text>
      <text x="50%" y="${textY + Math.round(subtitleSize * 1.8)}" text-anchor="middle" fill="rgba(226,232,240,0.84)" font-size="${subtitleSize}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" letter-spacing="${Math.round(subtitleSize * 0.12)}">FELINE AND THE FLAP</text>
    </svg>
  `
}

async function writePng(filePath, svg, size = null) {
  let image = sharp(Buffer.from(svg))
  if (size) {
    image = image.resize(size, size)
  }
  await image.png().toFile(filePath)
}

await writePng(path.join(publicDir, 'icon-192.png'), roundedSquareSvg(192), 192)
await writePng(path.join(publicDir, 'icon-512.png'), roundedSquareSvg(512), 512)
await writePng(path.join(publicDir, 'maskable-icon-192.png'), roundedSquareSvg(192, 0.03), 192)
await writePng(path.join(publicDir, 'maskable-icon-512.png'), roundedSquareSvg(512, 0.03), 512)
await writePng(path.join(publicDir, 'apple-touch-icon.png'), roundedSquareSvg(180), 180)

for (const screen of splashScreens) {
  await sharp(Buffer.from(splashSvg(screen.width, screen.height)))
    .png()
    .toFile(path.join(splashDir, `${screen.width}x${screen.height}.png`))
}
