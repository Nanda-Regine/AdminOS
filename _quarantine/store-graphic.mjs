/**
 * Google Play feature graphic: 1024x500, 24-bit PNG (Play rejects alpha).
 * Run: node scripts/store-graphic.mjs
 */
import sharp from 'sharp'

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0A0F2C"/><stop offset="0.55" stop-color="#262A63"/><stop offset="1" stop-color="#6366F1"/>
    </linearGradient>
    <linearGradient id="mark" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#6366F1"/><stop offset="1" stop-color="#8B5CF6"/>
    </linearGradient>
  </defs>
  <rect width="1024" height="500" fill="url(#bg)"/>
  <rect x="96" y="150" width="200" height="200" rx="44" fill="url(#mark)"/>
  <path fill="#fff" fill-rule="evenodd" d="M178 190h36l46 120h-34l-8-24h-44l-8 24h-34zM196 224l-13 38h26z"/>
  <g font-family="Segoe UI, Arial, sans-serif" fill="#fff">
    <text x="344" y="230" font-size="86" font-weight="700">AdminOS</text>
    <text x="348" y="290" font-size="34">Run your business from your phone</text>
    <text x="348" y="340" font-size="26" fill="#C7D2FE">Invoices · Leave · Payslips · Tasks</text>
  </g>
</svg>`

const out = 'expo-app/assets/store/play-feature-graphic-1024x500.png'
await sharp(Buffer.from(svg)).flatten({ background: '#0A0F2C' }).removeAlpha().png().toFile(out)
const m = await sharp(out).metadata()
console.log(m.width, m.height, 'channels', m.channels, 'alpha', m.hasAlpha)
