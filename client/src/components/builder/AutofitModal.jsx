import React, { useEffect, useMemo, useState } from 'react'
import { XIcon, LoaderCircleIcon, TriangleAlertIcon, CheckCircle2Icon } from 'lucide-react'
import toast from 'react-hot-toast'
import { usePostHog } from 'posthog-js/react'
import api from '../../configs/api'
import { computeJobMatch } from '../../utils/jdMatch'
import { applyAutofit, stripMarkers } from '../../utils/autofit'

// Experimental "Auto-fit to this job" panel. The AI maps each missing job keyword to the user's
// closest real experience. Changes come in two groups:
//   true  — only uses what's already on the resume
//   claim — mentions a tool/skill the user hasn't listed (needs "I can talk about this if asked")
// Every change has an Add / Don't add switch (all on by default), shows only the added words
// highlighted, and can be edited. Applied changes go into the resume and autosave.

// Renders a sentence with [[added words]] highlighted
const Marked = ({ text, tone }) => {
  const parts = String(text || '').split(/(\[\[.+?\]\])/g)
  return parts.map((part, i) => part.startsWith('[[') && part.endsWith(']]')
    ? <mark key={i} className={`rounded px-1 font-semibold ${tone === 'claim' ? 'bg-amber-200 text-amber-900' : 'bg-green-200 text-green-900'}`}>{part.slice(2, -2)}</mark>
    : <React.Fragment key={i}>{part}</React.Fragment>)
}

// Just the part of a long sentence around the highlighted words, e.g. "…on [[BullMQ]] + Redis queues."
const snippet = (text) => {
  const t = String(text || '')
  const open = t.indexOf('[['), close = t.indexOf(']]', open)
  if (open < 0 || close < 0 || t.length <= 90) return t
  const from = Math.max(0, t.lastIndexOf(' ', Math.max(0, open - 40)))
  const toSpace = t.indexOf(' ', Math.min(t.length, close + 32))
  const to = toSpace < 0 ? t.length : toSpace
  return `${from > 0 ? '…' : ''}${t.slice(from, to).trim()}${to < t.length ? '…' : ''}`
}

const Switch = ({ on, tone, label, onChange }) => (
  <button type='button' role='switch' aria-checked={on} aria-label={label} onClick={onChange}
    className='flex items-center gap-2 text-sm font-medium text-gray-700 whitespace-nowrap shrink-0'>
    <span className={`relative w-10 h-6 rounded-full transition-colors ${on ? (tone === 'claim' ? 'bg-yellow-500' : 'bg-green-600') : 'bg-gray-300'}`}>
      <span className={`absolute top-[3px] size-[18px] rounded-full bg-white shadow transition-all ${on ? 'left-[19px]' : 'left-[3px]'}`} />
    </span>
    {on ? 'Add' : "Don't add"}
  </button>
)

const AutofitModal = ({ resumeId, token, missingKeywords, analysisKeywords, resumeData, profileData, setResumeData, onApplied, onClose }) => {
  const posthog = usePostHog()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const [skipped, setSkipped] = useState([])
  const [state, setState] = useState({}) // id -> { on, useStronger, showOrig, editing, edited }
  const [acknowledged, setAcknowledged] = useState(false)

  useEffect(() => {
    let cancelled = false
    posthog?.capture('autofit_opened', { missing: missingKeywords.length })
    api.post('/api/ai/autofit', { resumeId, keywords: missingKeywords.map(k => ({ term: k.term, importance: k.importance })) }, { headers: { Authorization: token } })
      .then(({ data }) => {
        if (cancelled) return
        const list = data.suggestions || []
        setSuggestions(list)
        setSkipped(data.skipped || [])
        setState(Object.fromEntries(list.map(s => [s.id, { on: true, useStronger: false, showOrig: false, editing: false, edited: '' }])))
      })
      .catch(err => { if (!cancelled) setError(err?.response?.data?.message || "Couldn't build suggestions right now.") })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const update = (id, patch) => setState(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }))

  // The sentence (or skill name) that would go into the resume for a suggestion
  const shownText = (s) => (state[s.id]?.useStronger && s.stronger ? s.stronger : s.text)
  const resumeText = (s) => {
    const st = state[s.id] || {}
    if ((st.edited || '').trim()) return st.edited
    return s.section === 'skills' ? s.skill : shownText(s)
  }
  // A change counts as a claim if it's in the claim group, or the user picked the stronger wording
  const isClaim = (s) => s.kind === 'claim' || (state[s.id]?.useStronger && !!s.stronger)

  const scoreOf = (data) => computeJobMatch(analysisKeywords, data, profileData).score
  const current = useMemo(() => scoreOf(resumeData), [resumeData, profileData, analysisKeywords])
  const pointsFor = useMemo(() => Object.fromEntries(suggestions.map(s =>
    [s.id, Math.max(0, scoreOf(applyAutofit(resumeData, [{ suggestion: s, text: s.section === 'skills' ? s.skill : s.text }]).data) - current)])),
  [suggestions, resumeData, current])

  const picks = suggestions.filter(s => state[s.id]?.on).map(s => ({ suggestion: s, text: resumeText(s) }))
  const projected = useMemo(() => scoreOf(applyAutofit(resumeData, picks).data), [state, suggestions, resumeData])
  const claimsOn = suggestions.filter(s => state[s.id]?.on && isClaim(s))
  const claimNames = [...new Set(claimsOn.flatMap(s => s.keywords))]

  const apply = () => {
    const { data, applied, outdated } = applyAutofit(resumeData, picks)
    setResumeData(data)
    onApplied?.({ before: resumeData, after: data, count: applied.length, scoreBefore: current, scoreAfter: scoreOf(data) })
    posthog?.capture('autofit_applied', {
      offered: suggestions.length,
      added: applied.length,
      true_added: applied.filter(p => !isClaim(p.suggestion)).length,
      claims_added: applied.filter(p => isClaim(p.suggestion)).length,
      stronger_used: applied.filter(p => state[p.suggestion.id]?.useStronger).length,
      edited: applied.filter(p => (state[p.suggestion.id]?.edited || '').trim()).length,
      score_before: current,
      score_after: projected,
    })
    toast.success(`Added ${applied.length} change${applied.length === 1 ? '' : 's'}. Score is now ${scoreOf(data)}%. You can undo this from the job match box.${outdated.length ? ` ${outdated.length} skipped because you edited those lines.` : ''}`)
    onClose()
  }

  const canApply = picks.length > 0 && picks.every(p => stripMarkers(p.text).trim()) && (claimsOn.length === 0 || acknowledged)
  const applyLabel = !picks.length ? 'Turn on at least one change'
    : (claimsOn.length && !acknowledged) ? 'Tick “I can talk about this” to continue'
    : `Add ${picks.length} change${picks.length === 1 ? '' : 's'} · ${projected}%`

  // Rendered with a plain function call (not as a component) so the edit box keeps focus while typing
  const renderCard = (s) => {
    const st = state[s.id] || {}
    const edited = st.edited || ''
    const tone = s.kind
    return (
      <div key={s.id} className={`border rounded-xl px-3.5 py-3 mb-2.5 ${st.on ? 'bg-white border-gray-200' : 'bg-gray-50 border-gray-200'}`}>
        <div className='flex items-start gap-3'>
          <p className='flex-1 text-xs text-gray-500 pt-1'>Goes in: <b className='text-gray-800 font-semibold'>{s.where}</b>{pointsFor[s.id] ? ` · +${pointsFor[s.id]} points` : ''}</p>
          <Switch on={!!st.on} tone={tone} label={`Add ${s.keywords.join(', ')}`} onChange={() => update(s.id, { on: !st.on })} />
        </div>

        {st.editing ? (
          <textarea value={edited} onChange={e => update(s.id, { edited: e.target.value })} rows={3} autoFocus
            className='mt-2 w-full text-[15px] border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-yellow-500' />
        ) : (
          <p className={`mt-1.5 text-[15px] ${st.on ? 'text-gray-900' : 'text-gray-400'}`}>
            {edited.trim() ? edited : <Marked text={shownText(s)} tone={isClaim(s) ? 'claim' : 'true'} />}
          </p>
        )}
        {s.section === 'skills' && s.reason && !st.editing && <p className='text-xs text-gray-500 mt-0.5'>{s.reason}</p>}

        {s.stronger && st.on && !st.editing && !edited.trim() && (
          <div className='mt-2 text-[13px] bg-amber-50 border border-dashed border-amber-300 rounded-lg px-3 py-2'>
            {st.useStronger ? (
              <>Using the stronger wording, which says you used {s.keywords.join(', ')} directly.{' '}
                <button onClick={() => update(s.id, { useStronger: false })} className='underline underline-offset-2 text-gray-600 hover:text-gray-900'>Go back to the true version</button></>
            ) : (
              <>Stronger option: <Marked text={snippet(s.stronger)} tone='claim' /> <span className='text-gray-500'>(says you used {s.keywords.join(', ')} directly)</span>{' '}
                <button onClick={() => update(s.id, { useStronger: true })} className='underline underline-offset-2 text-gray-600 hover:text-gray-900'>Use this</button></>
            )}
          </div>
        )}

        <div className='flex flex-wrap gap-x-4 gap-y-1 mt-1.5 text-[13px]'>
          {s.before && (
            <button onClick={() => update(s.id, { showOrig: !st.showOrig })} className='underline underline-offset-2 text-gray-500 hover:text-gray-900'>
              {st.showOrig ? 'Hide original' : 'See original'}
            </button>
          )}
          <button onClick={() => update(s.id, { editing: !st.editing, edited: st.editing ? st.edited : (st.edited || stripMarkers(resumeText(s))) })}
            className='underline underline-offset-2 text-gray-500 hover:text-gray-900'>
            {st.editing ? 'Done editing' : 'Edit wording'}
          </button>
        </div>
        {st.showOrig && s.before && <p className='mt-1.5 text-[13px] text-gray-500 bg-gray-50 rounded-lg px-3 py-1.5'><b className='font-semibold'>Before:</b> {s.before}</p>}
      </div>
    )
  }

  const trueList = suggestions.filter(s => s.kind === 'true')
  const claimList = suggestions.filter(s => s.kind === 'claim')

  return (
    <div className='fixed inset-0 z-50 flex justify-end' role='dialog' aria-modal='true' aria-labelledby='autofit-title'>
      <div className='absolute inset-0 bg-black/40' onClick={onClose} />
      <div className='relative h-full w-full max-w-xl bg-white shadow-2xl flex flex-col'>
        <div className='px-5 py-4 border-b border-gray-200'>
          <div className='flex items-start gap-3'>
            <h2 id='autofit-title' className='flex-1 text-xl font-bold text-gray-900 leading-tight'>
              Add the job's keywords to your resume
              <span className='ml-2 align-middle text-[10px] font-semibold uppercase tracking-wide bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded'>Beta</span>
            </h2>
            <button onClick={onClose} aria-label='Close' className='p-2 -m-2 rounded-lg hover:bg-gray-100'><XIcon className='size-5 text-gray-500' /></button>
          </div>
          {!loading && suggestions.length > 0 && (
            <div className='flex items-center gap-3 mt-3' aria-live='polite'>
              <div className='relative flex-1 h-2.5 bg-gray-200 rounded-full overflow-hidden' aria-hidden='true'>
                <div className='absolute inset-y-0 left-0 bg-green-500/40 rounded-full transition-all duration-300' style={{ width: `${projected}%` }} />
                <div className='absolute inset-y-0 left-0 bg-slate-400 rounded-full' style={{ width: `${current}%` }} />
              </div>
              <span className='text-sm whitespace-nowrap text-gray-600'>{current}% → <b className='text-lg text-gray-900'>{projected}%</b></span>
            </div>
          )}
        </div>

        <div className='flex-1 overflow-y-auto px-5 py-4'>
          {loading && (
            <div className='flex flex-col items-center gap-3 py-16 text-sm text-gray-500'>
              <LoaderCircleIcon className='size-8 animate-spin text-amber-600' />
              Finding where the job's keywords fit your experience…
            </div>
          )}
          {error && <p className='text-sm text-red-600'>{error}</p>}
          {!loading && !error && !suggestions.length && <p className='text-sm text-gray-600'>We couldn't find a natural place for the missing keywords in this resume.</p>}

          {trueList.length > 0 && (
            <section className='mb-6'>
              <h3 className='text-base font-semibold text-gray-900'>✅ True to your experience</h3>
              <p className='text-sm text-gray-500 mb-2.5'>These only use what's already on your resume.</p>
              {trueList.map(renderCard)}
            </section>
          )}

          {claimList.length > 0 && (
            <section className='mb-6'>
              <h3 className='text-base font-semibold text-gray-900'>⚠️ Says you've used something new</h3>
              <p className='text-sm text-gray-500 mb-2.5'>These mention tools that aren't on your resume yet. Only keep what you can talk about in an interview.</p>
              {claimList.map(renderCard)}
            </section>
          )}

          {!loading && skipped.length > 0 && (
            <section>
              <h3 className='text-base font-semibold text-gray-900 mb-1'>Not added</h3>
              <ul className='text-sm text-gray-500 space-y-1 list-disc pl-5'>
                {skipped.map(k => <li key={k.keyword}><b className='text-gray-700'>{k.keyword}</b>{k.reason ? `: ${k.reason}` : ''}</li>)}
              </ul>
            </section>
          )}
        </div>

        {!loading && suggestions.length > 0 && (
          <div className='border-t border-gray-200 px-5 py-4'>
            {claimNames.length > 0 && (
              <div className={`mb-3 rounded-xl border-2 px-4 py-3 transition-colors ${acknowledged ? 'border-green-300 bg-green-50' : 'border-orange-400 bg-orange-50'}`}>
                <div className='flex items-start gap-2.5'>
                  {acknowledged
                    ? <CheckCircle2Icon className='size-5 shrink-0 mt-0.5 text-green-600' />
                    : <TriangleAlertIcon className='size-5 shrink-0 mt-0.5 text-orange-600' />}
                  <p className={`text-sm ${acknowledged ? 'text-green-900' : 'text-orange-950'}`}>
                    <b>New claim{claimNames.length > 1 ? 's' : ''}:</b> you're adding <b>{claimNames.join(', ')}</b>, which {claimNames.length > 1 ? "aren't" : "isn't"} on your resume today. Recruiters may ask about {claimNames.length > 1 ? 'them' : 'it'} in an interview.
                  </p>
                </div>
                <label className={`flex items-center gap-2.5 mt-2.5 rounded-lg px-3 py-2 cursor-pointer font-semibold text-sm ${acknowledged ? 'bg-white/70 text-green-900' : 'bg-white text-gray-900 ring-1 ring-orange-300'}`}>
                  <input type='checkbox' checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)} className={`size-5 ${acknowledged ? 'accent-green-600' : 'accent-orange-600'}`} />
                  I can talk about this if asked
                </label>
              </div>
            )}
            <button onClick={apply} disabled={!canApply}
              className='w-full py-3 rounded-lg font-semibold text-white bg-gradient-to-r from-yellow-500 to-amber-600 disabled:opacity-45 disabled:cursor-not-allowed'>
              {applyLabel}
            </button>
            <p className='text-xs text-gray-500 text-center mt-2'>You can still edit or delete anything afterwards.</p>
          </div>
        )}
      </div>
    </div>
  )
}

export default AutofitModal
