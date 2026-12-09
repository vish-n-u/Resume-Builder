// Resume dates are stored as "YYYY-MM" (what the month pickers and templates use), or "YYYY" when
// only the year is known. Uploaded resumes and AI output arrive in many shapes ("Jul 2026",
// "08/2025", "April 2026", "Present"), so everything that saves dates runs them through here.
// Copy of server/utils/dates.js (keep in sync), plus display helpers for the app.

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 }
const PRESENT = /^(present|current|currently|now|ongoing|till date|to date|today)$/i

const pad = (n) => String(n).padStart(2, '0')
const fullYear = (y) => (String(y).length === 2 ? 2000 + Number(y) : Number(y))
const validMonth = (m) => m >= 1 && m <= 12
const validYear = (y) => y >= 1950 && y <= 2100

export const isPresentWord = (value) => typeof value === 'string' && PRESENT.test(value.trim())

// Returns "YYYY-MM", "YYYY", "" (empty or a "present" word), or the original text if it can't be read
export const normalizeDate = (value) => {
  if (value === null || value === undefined) return ''
  const raw = String(value).trim()
  if (!raw || isPresentWord(raw)) return ''
  const s = raw.replace(/\s+/g, ' ')
  let m

  // 2026-07, 2026-07-15, 2026/07, 2026.7
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.]\d{1,2})?(?:T.*)?$/))) {
    const y = +m[1], mo = +m[2]
    if (validYear(y) && validMonth(mo)) return `${y}-${pad(mo)}`
  }
  // 07/2026, 7-2026, 07.26
  if ((m = s.match(/^(\d{1,2})[-/.](\d{4}|\d{2})$/))) {
    const mo = +m[1], y = fullYear(m[2])
    if (validYear(y) && validMonth(mo)) return `${y}-${pad(mo)}`
  }
  // 15/07/2026: read day-first (India/UK); 07/15/2026 still works because 15 can't be a month
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) {
    const a = +m[1], b = +m[2], y = +m[3]
    const mo = b <= 12 ? b : a
    if (validYear(y) && validMonth(mo)) return `${y}-${pad(mo)}`
  }
  // Jul 2026, July 2026, Jul. 2026, Jul '26, Jul-2026, July, 2026
  if ((m = s.match(/^([A-Za-z]{3,9})\.?[\s,\-']*'?(\d{4}|\d{2})$/))) {
    const mo = MONTHS[m[1].slice(0, 4).toLowerCase()] || MONTHS[m[1].slice(0, 3).toLowerCase()]
    const y = fullYear(m[2])
    if (mo && validYear(y)) return `${y}-${pad(mo)}`
  }
  // 2026 Jul
  if ((m = s.match(/^(\d{4})\s+([A-Za-z]{3,9})\.?$/))) {
    const mo = MONTHS[m[2].slice(0, 3).toLowerCase()], y = +m[1]
    if (mo && validYear(y)) return `${y}-${pad(mo)}`
  }
  // 2026
  if ((m = s.match(/^(\d{4})$/)) && validYear(+m[1])) return m[1]

  return raw
}

const fixList = (list, fields) => Array.isArray(list)
  ? list.map(item => {
      if (!item || typeof item !== 'object') return item
      const next = { ...item }
      for (const f of fields) if (f in next) next[f] = normalizeDate(next[f])
      return next
    })
  : list

// Normalizes the dates in a resume or profile object (returns a copy; other fields untouched)
export const normalizeResumeDates = (data) => {
  if (!data || typeof data !== 'object') return data
  const out = { ...data }
  if (Array.isArray(data.experience)) {
    out.experience = data.experience.map(item => {
      if (!item || typeof item !== 'object') return item
      const next = { ...item }
      if (isPresentWord(next.end_date)) next.is_current = true
      next.start_date = normalizeDate(next.start_date)
      next.end_date = next.is_current ? '' : normalizeDate(next.end_date)
      return next
    })
  }
  if ('education' in data) out.education = fixList(data.education, ['graduation_date'])
  if ('certifications' in data) out.certifications = fixList(data.certifications, ['date'])
  if ('achievements' in data) out.achievements = fixList(data.achievements, ['date'])
  return out
}


const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// For resume templates: "2026-07" → "Jul 2026", "2026" → "2026"; anything unreadable is shown as typed
// (never "Invalid Date")
export const formatResumeDate = (value) => {
  if (isPresentWord(value)) return 'Present'
  const n = normalizeDate(value)
  const m = n.match(/^(\d{4})-(\d{2})$/)
  if (m) return `${SHORT[+m[2] - 1]} ${m[1]}`
  return n
}

// For <input type="month">: only "YYYY-MM" can be shown there
export const toMonthInput = (value) => {
  const n = normalizeDate(value)
  return /^\d{4}-\d{2}$/.test(n) ? n : ''
}

// A saved date the month picker can't show (e.g. year only), so the form can say what's stored
export const unpickableDate = (value) => {
  const n = normalizeDate(value)
  return n && !/^\d{4}-\d{2}$/.test(n) ? n : ''
}

// Newest first, the order recruiters expect: current roles first, then by end date, then start date.
// Year-only dates count as the end of that year; undated items keep their order, after dated ones.
// Keep in sync with server/utils/dates.js.
const sortKey = (value) => {
  const n = normalizeDate(value)
  if (/^\d{4}-\d{2}$/.test(n)) return n
  if (/^\d{4}$/.test(n)) return `${n}-12`
  return ''
}
export const sortNewestFirst = (items, { end = 'end_date', start = 'start_date', current = 'is_current' } = {}) => {
  if (!Array.isArray(items)) return items
  const keyOf = (item) => {
    const isCurrent = !!item?.[current] || isPresentWord(item?.[end])
    const e = isCurrent ? '9999-99' : sortKey(item?.[end]) || sortKey(item?.[start])
    return [e, sortKey(item?.[start])]
  }
  return items
    .map((item, i) => ({ item, i, k: keyOf(item) }))
    .sort((a, b) => {
      if (!a.k[0] !== !b.k[0]) return a.k[0] ? -1 : 1
      if (a.k[0] !== b.k[0]) return a.k[0] < b.k[0] ? 1 : -1
      if (a.k[1] !== b.k[1]) return a.k[1] < b.k[1] ? 1 : -1
      return a.i - b.i
    })
    .map(x => x.item)
}
// Education has one date (graduation)
export const sortEducationNewestFirst = (items) => sortNewestFirst(items, { end: 'graduation_date', start: 'graduation_date', current: '_none' })
