const FALLBACK_TIME_ZONES = [
  'UTC',
  'Pacific/Auckland',
  'Australia/Sydney',
  'Europe/London',
  'America/New_York',
  'America/Los_Angeles'
]

const supportedValuesOf = (Intl as typeof Intl & {
  supportedValuesOf?: (key: string) => string[]
}).supportedValuesOf

export const TIME_ZONE_OPTIONS = (supportedValuesOf?.('timeZone') || FALLBACK_TIME_ZONES)
  .slice()
  .sort((a, b) => a.localeCompare(b))

const formatterCache = new Map<string, Intl.DateTimeFormat>()

function getFormatter(locale: Intl.LocalesArgument, options: Intl.DateTimeFormatOptions) {
  const localeKey = Array.isArray(locale) ? locale.join(',') : (locale || 'default')
  const optionsKey = Object.entries(options)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}:${String(value)}`)
    .join('|')
  const cacheKey = `${localeKey}:${optionsKey}`

  let formatter = formatterCache.get(cacheKey)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options)
    formatterCache.set(cacheKey, formatter)
  }

  return formatter
}

function getPart(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes, fallback: string) {
  return parts.find(part => part.type === type)?.value ?? fallback
}

function parseDateOnly(value: string) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!match) return null

  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3])
  }
}

export function formatAge(dobString: string) {
  if (!dobString) return 'Unknown'

  const birth = parseDateOnly(dobString)
  if (!birth) return 'Unknown'

  const today = new Date()
  let years = today.getFullYear() - birth.year
  let months = today.getMonth() + 1 - birth.month
  let days = today.getDate() - birth.day

  if (days < 0) {
    months -= 1
    const prevMonth = new Date(today.getFullYear(), today.getMonth(), 0)
    days += prevMonth.getDate()
  }

  if (months < 0) {
    years -= 1
    months += 12
  }

  const parts = []
  if (years > 0) parts.push(`${years} year${years !== 1 ? 's' : ''}`)
  if (months > 0) parts.push(`${months} month${months !== 1 ? 's' : ''}`)
  if (days > 0) parts.push(`${days} day${days !== 1 ? 's' : ''}`)

  return parts.length > 0 ? parts.join(', ') : '0 days'
}

export function formatElapsedSince(dateString: string) {
  if (!dateString) return 'Unknown'

  const past = new Date(dateString)
  if (Number.isNaN(past.getTime())) return 'Unknown'

  const diffMs = Date.now() - past.getTime()
  if (diffMs < 60_000) return 'Just now'

  const diffMins = Math.floor(diffMs / 60_000)
  const days = Math.floor(diffMins / (60 * 24))
  const hours = Math.floor((diffMins % (60 * 24)) / 60)
  const mins = diffMins % 60

  if (days > 0) return `${days}d ${hours}h ago`
  if (hours > 0) return `${hours}h ${mins}m ago`
  return `${mins}m ago`
}

export function isValidTimeZone(timeZone?: string | null) {
  if (!timeZone) return false

  try {
    getFormatter('en-US', { timeZone }).format(new Date())
    return true
  } catch {
    return false
  }
}

export function resolveTimeZone(...candidates: Array<string | null | undefined>) {
  for (const candidate of candidates) {
    if (isValidTimeZone(candidate)) return candidate as string
  }

  return 'UTC'
}

export function formatDateKeyInTimeZone(date: Date, timeZone: string) {
  const parts = getFormatter('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date)

  const year = getPart(parts, 'year', '1970')
  const month = getPart(parts, 'month', '01')
  const day = getPart(parts, 'day', '01')
  return `${year}-${month}-${day}`
}

export function formatTimeInTimeZone(date: Date, timeZone: string) {
  const parts = getFormatter('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date)

  const hour = getPart(parts, 'hour', '00')
  const minute = getPart(parts, 'minute', '00')
  return `${hour}:${minute}`
}

export function getTimeZoneOffsetMinutes(date: Date, timeZone: string) {
  const parts = getFormatter('en-US', {
    timeZone,
    timeZoneName: 'shortOffset',
    hour: '2-digit'
  }).formatToParts(date)
  const offsetLabel = getPart(parts, 'timeZoneName', 'GMT')
  const match = offsetLabel.match(/^GMT([+-])(\d{1,2})(?::?(\d{2}))?$/)

  if (!match) return 0

  const sign = match[1] === '-' ? -1 : 1
  const hours = Number(match[2])
  const minutes = Number(match[3] || 0)
  return sign * (hours * 60 + minutes)
}

export function utcClockToTimeZoneTime(utcTimeStr: string, timeZone: string) {
  if (!utcTimeStr) return ''

  const parts = utcTimeStr.split(':')
  if (parts.length < 2) return utcTimeStr

  const date = new Date()
  date.setUTCHours(parseInt(parts[0], 10), parseInt(parts[1], 10), 0, 0)
  return formatTimeInTimeZone(date, timeZone)
}

export function timeZoneClockToUtc(localTimeStr: string, timeZone: string) {
  if (!localTimeStr) return ''

  const parts = localTimeStr.split(':')
  if (parts.length < 2) return localTimeStr

  const localDateKey = formatDateKeyInTimeZone(new Date(), timeZone)
  const utcGuess = new Date(`${localDateKey}T${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}:00Z`)
  const offsetMinutes = getTimeZoneOffsetMinutes(utcGuess, timeZone)
  const utcDate = new Date(utcGuess.getTime() - offsetMinutes * 60_000)
  return `${utcDate.getUTCHours().toString().padStart(2, '0')}:${utcDate.getUTCMinutes().toString().padStart(2, '0')}:00`
}

export function addMinutesToClockTime(timeStr: string, offsetMinutes: number) {
  if (!timeStr) return ''

  const [hours, minutes] = timeStr.split(':').map(Number)
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return timeStr

  const totalMinutes = (((hours * 60 + minutes + offsetMinutes) % 1440) + 1440) % 1440
  const nextHours = Math.floor(totalMinutes / 60)
  const nextMinutes = totalMinutes % 60
  return `${String(nextHours).padStart(2, '0')}:${String(nextMinutes).padStart(2, '0')}`
}

export function isClockRangeActive(lockTime: string, unlockTime: string, timeZone: string) {
  if (!lockTime || !unlockTime) return false

  const nowLocal = formatTimeInTimeZone(new Date(), timeZone)
  if (lockTime < unlockTime) {
    return nowLocal >= lockTime && nowLocal < unlockTime
  }

  return nowLocal >= lockTime || nowLocal < unlockTime
}

export function formatSummaryDateLabel(dateKey: string) {
  const parsed = parseDateOnly(dateKey)
  if (!parsed) return dateKey

  const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0))
  return getFormatter(undefined, {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  }).format(date)
}

export function formatClockTimestamp(dateString: string | undefined, timeZone: string) {
  if (!dateString) return '--:--'

  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return '--:--'

  return getFormatter(undefined, {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(date)
}

export function formatEventTimestamp(dateString: string, timeZone: string) {
  if (!dateString) return 'Unknown'

  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return 'Unknown'

  return getFormatter(undefined, {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    day: 'numeric',
    month: 'short'
  }).format(date)
}
