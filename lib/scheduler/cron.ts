/**
 * Five-field cron (minute hour day-of-month month day-of-week), evaluated in a
 * fixed UTC offset. South Africa has no daylight saving, so SAST is a constant
 * +120 minutes, which keeps this exact with no timezone database. An optional
 * "TZ=Africa/Johannesburg " prefix (as Inngest used) is understood.
 * Supports *, lists (1,3), ranges (1-5), steps (*\/15, 1-10/2) and names-free
 * numbers only. Pure, no imports; loaded directly by tests.
 *
 * Like standard cron, when BOTH day-of-month and day-of-week are restricted a
 * day matches if EITHER does.
 */

export interface CronSpec {
  minutes: Set<number>
  hours: Set<number>
  dom: Set<number>
  months: Set<number>
  dow: Set<number>
  domRestricted: boolean
  dowRestricted: boolean
  /** Minutes east of UTC. */
  offsetMinutes: number
}

const SAST = 120

function field(src: string, min: number, max: number, what: string): { set: Set<number>; restricted: boolean } {
  const set = new Set<number>()
  for (const part of src.split(',')) {
    const [rangeSrc, stepSrc] = part.split('/')
    const step = stepSrc === undefined ? 1 : Number(stepSrc)
    if (!Number.isInteger(step) || step < 1) throw new Error(`Bad step in ${what}: ${part}`)
    let lo: number
    let hi: number
    if (rangeSrc === '*') { lo = min; hi = max }
    else if (/^\d+$/.test(rangeSrc)) { lo = Number(rangeSrc); hi = stepSrc === undefined ? lo : max }
    else if (/^\d+-\d+$/.test(rangeSrc)) { [lo, hi] = rangeSrc.split('-').map(Number) }
    else throw new Error(`Bad ${what}: ${part}`)
    if (lo < min || hi > max || lo > hi) throw new Error(`${what} out of range: ${part}`)
    for (let v = lo; v <= hi; v += step) set.add(v)
  }
  return { set, restricted: src !== '*' && !/^\*\/1$/.test(src) }
}

export function parseCron(expr: string): CronSpec {
  let body = expr.trim()
  let offsetMinutes = 0
  const tz = /^TZ=(\S+)\s+/.exec(body)
  if (tz) {
    if (tz[1] !== 'Africa/Johannesburg') throw new Error(`Unsupported timezone: ${tz[1]}`)
    offsetMinutes = SAST
    body = body.slice(tz[0].length)
  }
  const parts = body.split(/\s+/)
  if (parts.length !== 5) throw new Error(`A cron needs 5 fields: ${expr}`)
  const minutes = field(parts[0], 0, 59, 'minute')
  const hours = field(parts[1], 0, 23, 'hour')
  const dom = field(parts[2], 1, 31, 'day of month')
  const months = field(parts[3], 1, 12, 'month')
  const dowRaw = field(parts[4].replace(/\b7\b/g, '0'), 0, 6, 'day of week')
  return {
    minutes: minutes.set, hours: hours.set, dom: dom.set, months: months.set, dow: dowRaw.set,
    domRestricted: dom.restricted, dowRestricted: dowRaw.restricted, offsetMinutes,
  }
}

function dayMatches(spec: CronSpec, month: number, dom: number, dow: number): boolean {
  if (!spec.months.has(month)) return false
  const d = spec.dom.has(dom)
  const w = spec.dow.has(dow)
  if (spec.domRestricted && spec.dowRestricted) return d || w
  if (spec.domRestricted) return d
  if (spec.dowRestricted) return w
  return true
}

/** The first run strictly after `after`, as a UTC Date. Looks up to ~13 months ahead. */
export function nextRun(expr: string | CronSpec, after: Date): Date {
  const spec = typeof expr === 'string' ? parseCron(expr) : expr
  const off = spec.offsetMinutes * 60_000
  // Work in "local" wall-clock time held in a UTC Date.
  let t = new Date(after.getTime() + off)
  t = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes() + 1))
  const limit = t.getTime() + 400 * 86_400_000
  while (t.getTime() < limit) {
    if (!dayMatches(spec, t.getUTCMonth() + 1, t.getUTCDate(), t.getUTCDay())) {
      t = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + 1))
      continue
    }
    if (!spec.hours.has(t.getUTCHours())) {
      t = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), t.getUTCHours() + 1))
      continue
    }
    if (!spec.minutes.has(t.getUTCMinutes())) {
      t = new Date(t.getTime() + 60_000)
      continue
    }
    return new Date(t.getTime() - off)
  }
  throw new Error('Cron never fires in the next 13 months')
}
