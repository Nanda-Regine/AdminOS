import test from 'node:test'
import assert from 'node:assert/strict'
import { sniffMedia, parseRange } from '../lib/storage/media.ts'

const bytes = (...n: number[]) => new Uint8Array(n)
const text = (s: string, pad = 0) => new Uint8Array([...s].map((c) => c.charCodeAt(0)).concat(Array(pad).fill(0)))

test('reads the type from the bytes, not the name', () => {
  assert.equal(sniffMedia(bytes(0xff, 0xd8, 0xff, 0xe0), 'holiday.mp4')?.mime, 'image/jpeg')
  assert.equal(sniffMedia(bytes(0x89, 0x50, 0x4e, 0x47), 'x.jpg')?.mime, 'image/png')
})

test('rejects scripts, HTML and SVG even when renamed to look like media', () => {
  assert.equal(sniffMedia(text('<html><script>alert(1)</script>'), 'clip.mp4'), null)
  assert.equal(sniffMedia(text('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'logo.png'), null)
  assert.equal(sniffMedia(text('MZ'), 'setup.mp3'), null)
})

test('tells mp4, mov and m4a apart', () => {
  const ftyp = (brand: string) => new Uint8Array([0, 0, 0, 24, ...text('ftyp'), ...text(brand)])
  assert.equal(sniffMedia(ftyp('isom'), 'a.mp4')?.mime, 'video/mp4')
  assert.equal(sniffMedia(ftyp('qt  '), 'a.mov')?.mime, 'video/quicktime')
  assert.equal(sniffMedia(ftyp('M4A '), 'a.m4a')?.mime, 'audio/mp4')
})

test('recognises wav, mp3, ogg, webm and pdf', () => {
  assert.equal(sniffMedia(new Uint8Array([...text('RIFF'), 0, 0, 0, 0, ...text('WAVE')]), 'a.wav')?.mime, 'audio/wav')
  assert.equal(sniffMedia(text('ID3'), 'a.mp3')?.mime, 'audio/mpeg')
  assert.equal(sniffMedia(text('OggS'), 'a.ogg')?.mime, 'audio/ogg')
  assert.equal(sniffMedia(bytes(0x1a, 0x45, 0xdf, 0xa3), 'a.webm')?.mime, 'video/webm')
  assert.equal(sniffMedia(text('%PDF-1.7'), 'a.pdf')?.mime, 'application/pdf')
})

test('range header: normal, open-ended, suffix, and nonsense', () => {
  assert.deepEqual(parseRange('bytes=0-99', 1000), { start: 0, end: 99 })
  assert.deepEqual(parseRange('bytes=900-', 1000), { start: 900, end: 999 })
  assert.deepEqual(parseRange('bytes=-100', 1000), { start: 900, end: 999 })
  assert.deepEqual(parseRange('bytes=0-5000', 1000), { start: 0, end: 999 })
  assert.equal(parseRange(null, 1000), null)
  assert.equal(parseRange('bytes=2000-3000', 1000), 'invalid')
  assert.equal(parseRange('bytes=5-2', 1000), 'invalid')
  assert.equal(parseRange('bytes=-', 1000), 'invalid')
  assert.equal(parseRange('items=0-1', 1000), 'invalid')
})
