// Auto-fit (beta): apply the suggestions the user kept to the resume.
// Bullets are split the same way as on the server (server/utils/bullets.js): one per <li>,
// or the whole description as a single bullet when it has no list.

// Undo: Auto-fit only changes these sections, so undo only puts these back
const UNDO_FIELDS = ['skills', 'experience', 'project']
const undoKey = (resumeId) => `autofit_undo_${resumeId}`
export const pickUndoFields = (data) => Object.fromEntries(UNDO_FIELDS.map(f => [f, data?.[f] ?? []]))
const noIds = (k, v) => (k === '_id' ? undefined : v) // saving adds _ids; not a user edit
export const sameUndoFields = (a, b) => JSON.stringify(pickUndoFields(a), noIds) === JSON.stringify(pickUndoFields(b), noIds)
export const loadAutofitUndo = (resumeId) => {
  try { return JSON.parse(localStorage.getItem(undoKey(resumeId)) || 'null') } catch { return null }
}
export const saveAutofitUndo = (resumeId, undo) => {
  try { undo ? localStorage.setItem(undoKey(resumeId), JSON.stringify(undo)) : localStorage.removeItem(undoKey(resumeId)) } catch {}
}

const LI = /<li\b[^>]*>([\s\S]*?)<\/li>/gi

// The AI wraps added words in [[ ]] so the panel can highlight them; they never go into the resume
export const stripMarkers = (text) => String(text || '').replace(/\[\[|\]\]/g, '')

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

const htmlToText = (html) => String(html || '')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/\s+/g, ' ').trim()

export const splitBullets = (html) => {
  const items = [...String(html || '').matchAll(LI)].map(m => htmlToText(m[1]))
  if (items.length) return items
  const whole = htmlToText(html)
  return whole ? [whole] : []
}

const rewriteBullet = (html, bulletIndex, text) => {
  const matches = [...String(html || '').matchAll(LI)]
  const safe = escapeHtml(text)
  if (matches.length) {
    const m = matches[bulletIndex]
    if (!m) return null
    return html.slice(0, m.index) + `<li>${safe}</li>` + html.slice(m.index + m[0].length)
  }
  return bulletIndex === 0 ? `<p>${safe}</p>` : null
}

const addBullet = (html, text) => {
  const source = String(html || '')
  const matches = [...source.matchAll(LI)]
  const item = `<li>${escapeHtml(text)}</li>`
  if (matches.length) {
    const last = matches[matches.length - 1]
    const end = last.index + last[0].length
    return source.slice(0, end) + item + source.slice(end)
  }
  return source.trim() ? `${source}<ul>${item}</ul>` : `<ul>${item}</ul>`
}

// picks: [{ suggestion, text }] where text is the sentence the user kept (suggested, stronger, or their edit);
// for skills, text is the skill name.
// Returns the new resume data plus which picks could not be applied because the bullet changed since.
export const applyAutofit = (resumeData, picks) => {
  const next = {
    ...resumeData,
    skills: [...(resumeData.skills || [])],
    experience: (resumeData.experience || []).map(e => ({ ...e })),
    project: (resumeData.project || []).map(p => ({ ...p })),
  }
  const applied = []
  const outdated = []

  // Rewrites first (they keep bullet positions stable), then additions at the end of each item
  const ordered = [...picks].sort((a, b) => (a.suggestion.action === 'add') - (b.suggestion.action === 'add'))
  for (const pick of ordered) {
    const s = pick.suggestion
    const text = stripMarkers(pick.text).trim()
    if (!text) continue

    if (s.section === 'skills') {
      if (!next.skills.some(k => k.toLowerCase() === text.toLowerCase())) next.skills.push(text)
      applied.push(pick)
      continue
    }

    const item = next[s.section]?.[s.index]
    if (!item) { outdated.push(pick); continue }

    if (s.action === 'rewrite') {
      // Only replace the bullet if it still says what it said when the suggestion was made
      if (splitBullets(item.description)[s.bullet_index] !== s.before) { outdated.push(pick); continue }
      const updated = rewriteBullet(item.description, s.bullet_index, text)
      if (updated == null) { outdated.push(pick); continue }
      item.description = updated
    } else {
      item.description = addBullet(item.description, text)
    }
    applied.push(pick)
  }

  return { data: next, applied, outdated }
}
