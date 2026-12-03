/**
 * Nia, the AdminOS mark: generates every web, app and store image from one source.
 * Run from the repo root: node scripts/nia-brand.mjs   (needs sharp)
 */
import sharp from 'sharp'
import { writeFileSync, mkdirSync } from 'fs'

const INK = '#2A1633', CORAL = '#FF5A4E', CREAM = '#FFF7EF', GOLD = '#FFE27A'
const body = (c = CREAM) => `<path fill="${c}" stroke="${c}" stroke-width="28" stroke-linejoin="round" d="M128 52L210 208H166L128 180L90 208H46z"/>`
const star = (c = GOLD, x = 209, y = 48, r = 30) => `<path fill="${c}" d="M${x} ${y - r}Q${x + r * .18} ${y - r * .18} ${x + r} ${y}Q${x + r * .18} ${y + r * .18} ${x} ${y + r}Q${x - r * .18} ${y + r * .18} ${x - r} ${y}Q${x - r * .18} ${y - r * .18} ${x} ${y - r}z"/>`
const eye = (x) => `<ellipse cx="${x}" cy="128" rx="12" ry="15" fill="${INK}"/><circle cx="${x + 4}" cy="122" r="4.5" fill="#fff"/>`
const face = eye(108) + eye(148) + `<path d="M112 153Q130 170 150 151" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round"/>`
const nia = body() + face + star()
const plain = body() + star()
const mono = body('#fff') + star('#fff')

const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">${inner}</svg>`
const bg = (rx) => `<rect width="256" height="256" rx="${rx}" fill="${CORAL}"/>`
/** Shrink art around the centre (launcher safe zones). */
const inset = (art, k) => `<g transform="translate(128 128) scale(${k}) translate(-128 -128)">${art}</g>`

const png = async (path, size, inner, { opaque = false } = {}) => {
  let img = sharp(Buffer.from(svg(inner)), { density: 72 * (size / 256) }).resize(size, size)
  if (opaque) img = img.flatten({ background: CORAL }).removeAlpha()
  await img.png().toFile(path)
}

mkdirSync('public/icons', { recursive: true })
writeFileSync('public/icons/icon.svg', svg(bg(58) + nia))
await png('public/icons/icon-192.png', 192, bg(0) + inset(nia, .86), { opaque: true })
await png('public/icons/icon-512.png', 512, bg(0) + inset(nia, .86), { opaque: true })

// favicon.ico: one 48px PNG in an ICO container. Faceless so it stays crisp.
const fav = await sharp(Buffer.from(svg(bg(58) + plain))).resize(48, 48).png().toBuffer()
const head = Buffer.alloc(22)
head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); head[6] = 48; head[7] = 48
head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(fav.length, 14); head.writeUInt32LE(22, 18)
writeFileSync('app/favicon.ico', Buffer.concat([head, fav]))

const A = 'expo-app/assets'
await png(`${A}/icon.png`, 1024, bg(0) + nia, { opaque: true })
await png(`${A}/adaptive-icon.png`, 1024, inset(nia, .66))
await png(`${A}/adaptive-icon-monochrome.png`, 1024, inset(mono, .66))
await png(`${A}/notification-icon.png`, 96, mono)
await png(`${A}/splash-icon.png`, 512, bg(58) + nia)
await png(`${A}/favicon.png`, 48, bg(58) + plain)
await png(`${A}/store/play-icon-512.png`, 512, bg(0) + nia)
await png(`${A}/store/appgallery-icon-216.png`, 216, bg(0) + nia)

const graphic = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500">
  <rect width="1024" height="500" fill="${INK}"/>
  <g transform="translate(96 140) scale(0.86)">${bg(58)}${nia}</g>
  <g font-family="Segoe UI, Arial, sans-serif" fill="${CREAM}">
    <text x="360" y="232" font-size="86" font-weight="700">Admin<tspan fill="${CORAL}">OS</tspan></text>
    <text x="364" y="292" font-size="34">Run your business from your phone</text>
    <text x="364" y="342" font-size="26" fill="${GOLD}">Invoices · Leave · Payslips · Tasks</text>
  </g>
</svg>`
await sharp(Buffer.from(graphic)).flatten({ background: INK }).removeAlpha().png().toFile(`${A}/store/play-feature-graphic-1024x500.png`)
console.log('Nia assets written')
