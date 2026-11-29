import React, { useEffect, useMemo, useState } from 'react'
import { XIcon, LoaderCircleIcon, SparklesIcon, AlertTriangleIcon, ArrowRightIcon, PencilIcon } from 'lucide-react'
import toast from 'react-hot-toast'
import { usePostHog } from 'posthog-js/react'
import api from '../../configs/api'
import { computeJobMatch } from '../../utils/jdMatch'
import { applyAutofit } from '../../utils/autofit'

// Experimental: one click finds the user's closest real experience for each missing job keyword
// and suggests rewrites. Every suggestion is shown before/after; the user keeps or skips each one,
// and picks the honest "reframe" or the stronger "claim" version.
const AutofitModal = ({ resumeId, token, missingKeywords, analysisKeywords, resumeData, profileData, setResumeData, onClose }) => {
  const posthog = usePostHog()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const [skipped, setSkipped] = useState([])
  const [choices, setChoices] = useState({}) // id -> { keep, variant: 'reframe' | 'claim' | 'edit', edited }
  const [acknowledged, setAcknowledged] = useState(false)

  useEffect(() => {
    let cancelled = false
    posthog?.capture('autofit_opened', { missing: missingKeywords.length })
    api.post('/api/ai/autofit', { resumeId, keywords: missingKeywords.map(k => ({ term: k.term, importance: k.importance })) }, { headers: { Authorization: token } })
      .then(({ data }) => {
        if (cancelled) return
        setSuggestions(data.suggestions || [])
        setSkipped(data.skipped || [])
        setChoices(Object.fromEntries((data.suggestions || []).map(s => [s.id, { keep: true, variant: s.reframe ? 'reframe' : 'claim', edited: '' }])))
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

  const textFor = (s) => {
    const c = choices[s.id]
    if (!c) return ''
    if (c.variant === 'edit') return c.edited
    return c.variant === 'reframe' ? s.reframe : s.claim
  }

  const picks = suggestions.filter(s => choices[s.id]?.keep).map(s => ({ suggestion: s, text: textFor(s) }))
  const claims = picks.filter(p => choices[p.suggestion.id].variant === 'claim')

  const scores = useMemo(() => {
    const now = computeJobMatch(analysisKeywords, resumeData, profileData).score
    const after = computeJobMatch(analysisKeywords, applyAutofit(resumeData, picks).data, profileData).score
    return { now, after }
  }, [choices, suggestions, resumeData, profileData, analysisKeywords])

  const setChoice = (id, patch) => setChoices(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }))

  const apply = () => {
    const { data, applied, outdated } = applyAutofit(resumeData, picks)
    setResumeData(data)
    posthog?.capture('autofit_applied', {
      kept: applied.length,
      claims: applied.filter(p => choices[p.suggestion.id].variant === 'claim').length,
      reframes: applied.filter(p => choices[p.suggestion.id].variant === 'reframe').length,
      edited: applied.filter(p => choices[p.suggestion.id].variant === 'edit').length,
      offered: suggestions.length,
      score_before: scores.now,
    })
    toast.success(`Added ${applied.length} change${applied.length === 1 ? '' : 's'}.${outdated.length ? ` ${outdated.length} skipped because you edited those lines.` : ''}`)
    onClose()
  }

  const canApply = picks.length > 0 && picks.every(p => p.text?.trim()) && (claims.length === 0 || acknowledged)

  return (
    <div className='fixed inset-0 z-50 flex justify-end' role='dialog' aria-modal='true' aria-labelledby='autofit-title'>
      <div className='absolute inset-0 bg-black/40' onClick={onClose} />
      <div className='relative h-full w-full max-w-xl bg-white shadow-2xl flex flex-col'>
        <div className='px-5 py-4 border-b border-gray-200 flex items-start gap-3'>
          <SparklesIcon className='size-6 text-amber-500 shrink-0 mt-0.5' />
          <div className='flex-1 min-w-0'>
            <h2 id='autofit-title' className='text-lg font-bold text-gray-900'>Auto-fit to this job <span className='ml-1 align-middle text-[10px] font-semibold uppercase tracking-wide bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded'>Beta</span></h2>
            <p className='text-sm text-gray-600'>
              {loading ? 'Matching the missing keywords to your closest experience…' : suggestions.length
                ? <>Score <b>{scores.now}%</b> <ArrowRightIcon className='inline size-3.5' /> <b className='text-green-700'>{scores.after}%</b> with the changes you keep</>
                : 'No changes to suggest.'}
            </p>
          </div>
          <button onClick={onClose} aria-label='Close' className='p-2 rounded-lg hover:bg-gray-100'><XIcon className='size-5 text-gray-500' /></button>
        </div>

        <div className='flex-1 overflow-y-auto px-5 py-4 space-y-3'>
          {loading && <div className='flex justify-center py-16'><LoaderCircleIcon className='size-8 animate-spin text-amber-600' /></div>}
          {error && <p className='text-sm text-red-600'>{error}</p>}

          {!loading && !error && suggestions.length > 0 && (
            <p className='text-xs text-gray-500'>
              <b className='text-green-700'>Reframe</b> keeps it true while adding the keyword. <b className='text-amber-700'>Claim</b> states it as something you did. It matches strongly, but you may be asked about it.
            </p>
          )}

          {suggestions.map(s => {
            const c = choices[s.id] || {}
            const isClaim = c.variant === 'claim'
            return (
              <div key={s.id} className={`border rounded-xl p-3 ${!c.keep ? 'border-gray-200 opacity-60' : isClaim ? 'border-amber-300 bg-amber-50/50' : 'border-green-200 bg-green-50/40'}`}>
                <div className='flex items-start gap-2'>
                  <div className='flex-1 min-w-0'>
                    <div className='flex flex-wrap gap-1 mb-1'>
                      {s.keywords.map(k => <span key={k} className='text-xs font-semibold bg-white border border-gray-200 rounded-full px-2 py-0.5'>{k}</span>)}
                    </div>
                    <p className='text-xs text-gray-500'>{s.section === 'skills' ? 'Skills list' : `${s.where} · ${s.action === 'add' ? 'new bullet' : 'rewrites a bullet'}`}</p>
                    {s.reason && <p className='text-xs text-gray-600 mt-0.5'>{s.reason}</p>}
                  </div>
                  <label className='flex items-center gap-1.5 text-sm font-medium text-gray-700 cursor-pointer shrink-0'>
                    <input type='checkbox' checked={!!c.keep} onChange={e => setChoice(s.id, { keep: e.target.checked })} className='size-4 accent-amber-600' /> Keep
                  </label>
                </div>

                {s.before && <p className='mt-2 text-sm text-gray-500 line-through decoration-gray-400'>{s.before}</p>}

                {c.variant === 'edit' ? (
                  <textarea value={c.edited} onChange={e => setChoice(s.id, { edited: e.target.value })} rows={2}
                    className='mt-2 w-full text-sm border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-yellow-500' />
                ) : (
                  <p className='mt-2 text-sm text-gray-900'>{textFor(s)}</p>
                )}

                {c.keep && (
                  <div className='mt-2 flex flex-wrap gap-1.5'>
                    {s.reframe && (
                      <button onClick={() => setChoice(s.id, { variant: 'reframe' })} className={`text-xs px-2.5 py-1 rounded-lg border ${c.variant === 'reframe' ? 'bg-green-600 border-green-600 text-white' : 'bg-white border-gray-300 text-gray-700'}`}>Reframe (true)</button>
                    )}
                    <button onClick={() => setChoice(s.id, { variant: 'claim' })} className={`text-xs px-2.5 py-1 rounded-lg border ${c.variant === 'claim' ? 'bg-amber-500 border-amber-500 text-white' : 'bg-white border-gray-300 text-gray-700'}`}>Claim it</button>
                    <button onClick={() => setChoice(s.id, { variant: 'edit', edited: c.edited || textFor(s) })} className={`text-xs px-2.5 py-1 rounded-lg border flex items-center gap-1 ${c.variant === 'edit' ? 'bg-gray-800 border-gray-800 text-white' : 'bg-white border-gray-300 text-gray-700'}`}><PencilIcon className='size-3' /> Edit</button>
                  </div>
                )}
              </div>
            )
          })}

          {skipped.length > 0 && (
            <div className='pt-2'>
              <p className='text-xs font-semibold text-gray-700 mb-1'>Not added: nothing related in your resume</p>
              <ul className='text-xs text-gray-500 space-y-0.5'>
                {skipped.map(k => <li key={k.keyword}><b className='text-gray-700'>{k.keyword}</b>{k.reason ? `: ${k.reason}` : ''}</li>)}
              </ul>
            </div>
          )}
        </div>

        {!loading && suggestions.length > 0 && (
          <div className='border-t border-gray-200 px-5 py-4 space-y-3'>
            {claims.length > 0 && (
              <div className='flex gap-2 bg-amber-50 border border-amber-300 rounded-lg p-3 text-sm text-amber-900'>
                <AlertTriangleIcon className='size-5 shrink-0 text-amber-600' />
                <div>
                  <p><b>{claims.length} change{claims.length === 1 ? '' : 's'} claim{claims.length === 1 ? 's' : ''} experience that isn't in your profile</b> ({claims.flatMap(p => p.suggestion.keywords).join(', ')}). Recruiters may ask about it in interviews. You're responsible for what you send.</p>
                  <label className='flex items-start gap-2 mt-2 font-medium cursor-pointer'>
                    <input type='checkbox' checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)} className='size-4 mt-0.5 accent-amber-600' />
                    I understand and I'll check these lines before sending
                  </label>
                </div>
              </div>
            )}
            <button onClick={apply} disabled={!canApply}
              className='w-full py-3 rounded-lg font-semibold text-white bg-gradient-to-r from-yellow-500 to-amber-600 disabled:opacity-40 disabled:cursor-not-allowed'>
              {picks.length ? `Apply ${picks.length} change${picks.length === 1 ? '' : 's'} · ${scores.after}%` : 'Pick at least one change'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export default AutofitModal
