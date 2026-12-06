/** Getting files ready to send from a browser. */

const MAX_EDGE = 1600

/**
 * Phone photos are often 4-8 MB. Shrink them before they cost the sender and
 * every reader prepaid data. GIFs are left alone so they keep moving.
 */
export async function shrinkImage(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 300 * 1024) return file
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    // JPEG has no transparency: paint white first so clear areas do not turn black.
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82))
    if (!blob || blob.size >= file.size) return file
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}

export interface Recording { stop: () => Promise<File>; cancel: () => void }

export const MAX_VOICE_SECONDS = 300

export async function startRecording(): Promise<Recording> {
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser cannot record voice notes.')
  }
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch {
    throw new Error('Allow microphone access to record a voice note.')
  }
  const webm = MediaRecorder.isTypeSupported('audio/webm')
  const recorder = new MediaRecorder(stream, { mimeType: webm ? 'audio/webm' : 'audio/mp4', audioBitsPerSecond: 32_000 })
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
  const release = () => stream.getTracks().forEach((t) => t.stop())
  recorder.start()
  return {
    stop: () => new Promise<File>((done) => {
      recorder.onstop = () => {
        release()
        done(new File(chunks, webm ? 'voice-note.webm' : 'voice-note.m4a', { type: recorder.mimeType }))
      }
      recorder.stop()
    }),
    cancel: () => { recorder.onstop = release; if (recorder.state !== 'inactive') recorder.stop() },
  }
}
