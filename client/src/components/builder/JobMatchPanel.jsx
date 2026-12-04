import React, { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, LoaderCircleIcon, RefreshCw, Target, SparklesIcon, Undo2Icon, XIcon } from 'lucide-react'
import toast from 'react-hot-toast'
import api from '../../configs/api'
import { computeJobMatch } from '../../utils/jdMatch'
import { pickUndoFields, sameUndoFields, loadAutofitUndo, saveAutofitUndo } from '../../utils/autofit'
import { usePostHog } from 'posthog-js/react'
import AutofitModal from './AutofitModal'

const scoreStyle = (score) => {
  if (score >= 75) return { label: 'Strong match', bar: 'bg-green-500', text: 'text-green-700' }
  if (score >= 50) return { label: 'Fair match', bar: 'bg-amber-500', text: 'text-amber-700' }
  return { label: 'Low match', bar: 'bg-red-500', text: 'text-red-700' }
}

const KeywordChips = ({ keywords, className }) => (
  <div className='flex flex-wrap gap-1.5'>
    {keywords.map(keyword => (
      <span key={keyword.term} className={`px-2 py-0.5 rounded-full text-xs border ${className}`}>
        {keyword.term}{keyword.importance === 'preferred' && <span className='opacity-60'> · nice to have</span>}
      </span>
    ))}
  </div>
)

// Shows how well the resume covers the job description's keywords. Keywords are extracted by AI once
// per job description (cached on the server); the score itself is recomputed live as the resume changes.
// Must match JD_ANALYSIS_VERSION on the server (aiController.js)
const JD_ANALYSIS_VERSION = 3

const JobMatchPanel = ({ resumeId, token, resumeData, profileData, setResumeData }) => {
  const [analysis, setAnalysis] = useState(null)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [error, setError] = useState('')
  const [isExpanded, setIsExpanded] = useState(false)
  const [showAutofit, setShowAutofit] = useState(false)
  const autofitEnabled = !!setResumeData
  const posthog = usePostHog()
  // Last Auto-fit, kept per resume (survives a reload) so it can be undone: { before, after, count, scoreBefore, scoreAfter }
  const [undo, setUndo] = useState(() => loadAutofitUndo(resumeId))
  const [confirmUndo, setConfirmUndo] = useState(false)
  const setUndoSaved = (value) => { setUndo(value); saveAutofitUndo(resumeId, value); setConfirmUndo(false) }

  const onAutofitApplied = ({ before, after, count, scoreBefore, scoreAfter }) =>
    setUndoSaved({ before: pickUndoFields(before), after: pickUndoFields(after), count, scoreBefore, scoreAfter, at: Date.now() })

  // Edited since Auto-fit? Then undoing would also remove those edits, so ask first
  const editedSince = undo ? !sameUndoFields(resumeData, undo.after) : false

  const undoAutofit = () => {
    if (!undo) return
    if (editedSince && !confirmUndo) { setConfirmUndo(true); return }
    setResumeData(prev => ({ ...prev, ...undo.before }))
    posthog?.capture('autofit_undone', { count: undo.count, edited_since: editedSince, minutes_after: Math.round((Date.now() - (undo.at || Date.now())) / 60000) })
    toast.success('Auto-fit changes removed. Your resume is back to how it was.')
    setUndoSaved(null)
  }

  const analyze = async (force = false) => {
    setIsAnalyzing(true)
    setError('')
    try {
      const { data } = await api.post('/api/ai/analyze-jd', { resumeId, force }, { headers: { Authorization: token } })
      setAnalysis(data.jd_analysis)
    } catch (err) {
      const message = err?.response?.data?.message || 'Could not analyze the job description'
      setError(message)
      if (force) toast.error(message)
    }
    setIsAnalyzing(false)
  }

  // Once the resume loads, use its saved analysis, or ask the server for one (the server also
  // re-extracts if the job description changed since the saved analysis). Lists saved by older
  // extraction instructions are shown straight away and refreshed in the background.
  useEffect(() => {
    if (!resumeId || !resumeData._id || !resumeData.job_description?.trim()) return
    const saved = resumeData.jd_analysis
    if (saved?.keywords?.length) setAnalysis(saved)
    if (!saved?.keywords?.length || (saved.version || 1) < JD_ANALYSIS_VERSION) analyze(false)
  }, [resumeData._id, resumeData.job_description])

  const match = useMemo(
    () => analysis ? computeJobMatch(analysis.keywords, resumeData, profileData) : null,
    [analysis, resumeData, profileData]
  )

  if (!resumeData.job_description?.trim()) return null

  if (!match) {
    return (
      <div className='mb-3 bg-white border border-gray-200 rounded-lg px-4 py-3 flex items-center gap-2 text-sm text-gray-600'>
        {isAnalyzing ? (
          <><LoaderCircleIcon className='size-4 animate-spin text-amber-600' /> Checking how well this resume matches the job…</>
        ) : (
          <>
            <Target className='size-4 text-gray-400' />
            <span className='flex-1'>{error || 'Job match not available yet.'}</span>
            <button onClick={() => analyze(true)} className='text-xs font-medium text-amber-700 hover:underline'>Try again</button>
          </>
        )}
      </div>
    )
  }

  const style = scoreStyle(match.score)
  const total = match.matched.length + match.inProfileOnly.length + match.missing.length

  return (
    <div className='mb-3 bg-white border border-gray-200 rounded-lg shadow-sm'>
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        aria-expanded={isExpanded}
        className='w-full flex items-center gap-3 px-4 py-3 text-left'
      >
        <Target className={`size-5 shrink-0 ${style.text}`} />
        <div className='flex-1 min-w-0'>
          <div className='flex items-baseline justify-between gap-2'>
            <p className='text-sm font-semibold text-gray-900'>
              Keyword match: <span className={style.text}>{match.score}%</span>
              <span className='ml-1 text-[11px] font-normal text-gray-400'>(estimate)</span>
              <span className={`ml-2 text-xs font-medium ${style.text}`}>{style.label}</span>
            </p>
            <p className='text-xs text-gray-500 whitespace-nowrap'>{match.matched.length} of {total} keywords</p>
          </div>
          <div className='mt-1.5 h-1.5 bg-gray-100 rounded-full overflow-hidden'>
            <div className={`h-full ${style.bar} transition-all duration-500`} style={{ width: `${match.score}%` }} />
          </div>
        </div>
        {isExpanded ? <ChevronUp className='size-4 text-gray-400' /> : <ChevronDown className='size-4 text-gray-400' />}
      </button>

      {autofitEnabled && undo && (
        <div className='px-4 pb-3 -mt-1'>
          <div className='rounded-lg border border-violet-200 bg-violet-50 px-3 py-2'>
            <div className='flex items-center gap-2'>
              <SparklesIcon className='size-4 shrink-0 text-violet-600' />
              <p className='flex-1 text-xs text-violet-900'>
                Auto-fit added <b>{undo.count} change{undo.count === 1 ? '' : 's'}</b>
                {undo.scoreBefore != null && <> ({undo.scoreBefore}% → {undo.scoreAfter}%)</>}. Not happy with it?
              </p>
              {!confirmUndo && (
                <button onClick={undoAutofit} className='flex items-center gap-1 text-xs font-semibold text-violet-800 bg-white border border-violet-300 rounded-md px-2.5 py-1 hover:bg-violet-100'>
                  <Undo2Icon className='size-3.5' /> Undo
                </button>
              )}
              <button onClick={() => setUndoSaved(null)} title='Keep the changes' aria-label='Keep the changes and hide this'
                className='text-violet-400 hover:text-violet-700'><XIcon className='size-4' /></button>
            </div>
            {confirmUndo && (
              <div className='mt-2 flex flex-wrap items-center gap-2'>
                <p className='flex-1 min-w-[180px] text-xs text-red-700'>You've edited your skills, experience or projects since then. Undo will remove those edits too.</p>
                <button onClick={undoAutofit} className='text-xs font-semibold text-white bg-red-600 rounded-md px-2.5 py-1 hover:bg-red-700'>Undo anyway</button>
                <button onClick={() => setConfirmUndo(false)} className='text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-md px-2.5 py-1'>Cancel</button>
              </div>
            )}
          </div>
        </div>
      )}

      {autofitEnabled && match.missing.length > 0 && (
        <div className='px-4 pb-3 -mt-1'>
          <button onClick={() => setShowAutofit(true)}
            className='w-full flex items-center justify-center gap-2 text-sm font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg py-2 hover:bg-amber-100'>
            <SparklesIcon className='size-4' /> Auto-fit to this job
            <span className='text-[10px] font-bold uppercase tracking-wide text-white bg-violet-600 rounded px-1.5 py-0.5'>Beta</span>
            <span className='text-xs font-normal text-amber-700'>· {match.missing.length} missing keyword{match.missing.length === 1 ? '' : 's'}</span>
          </button>
          <p className='mt-1 text-center text-[11px] text-gray-500'>New: adds the job's keywords for you. You review every change, and can undo it after.</p>
        </div>
      )}
      {showAutofit && (
        <AutofitModal
          resumeId={resumeId} token={token}
          missingKeywords={match.missing} analysisKeywords={analysis.keywords}
          resumeData={resumeData} profileData={profileData} setResumeData={setResumeData}
          onApplied={onAutofitApplied}
          onClose={() => setShowAutofit(false)}
        />
      )}

      {isExpanded && (
        <div className='px-4 pb-4 space-y-3 border-t border-gray-100 pt-3'>
          {match.inProfileOnly.length > 0 && (
            <div>
              <p className='text-xs font-semibold text-amber-800 mb-1.5'>In your profile, but not on this resume — easy wins</p>
              <KeywordChips keywords={match.inProfileOnly} className='bg-amber-50 border-amber-200 text-amber-800' />
              <p className='text-[11px] text-gray-500 mt-1'>Add these to a relevant section, or check whether a hidden section contains them.</p>
            </div>
          )}

          {match.missing.length > 0 && (
            <div>
              <p className='text-xs font-semibold text-gray-700 mb-1.5'>Not in your profile</p>
              <KeywordChips keywords={match.missing} className='bg-gray-50 border-gray-200 text-gray-600' />
              <p className='text-[11px] text-gray-500 mt-1'>Only add these if you genuinely have the experience — then add them to your profile too.</p>
            </div>
          )}

          {match.matched.length > 0 && (
            <div>
              <p className='text-xs font-semibold text-green-800 mb-1.5'>Already on your resume</p>
              <KeywordChips keywords={match.matched} className='bg-green-50 border-green-200 text-green-800' />
            </div>
          )}

          {analysis.soft_skills?.length > 0 && (
            <div>
              <p className='text-xs font-semibold text-sky-800 mb-1.5'>Show these through your bullets · not scored</p>
              <div className='flex flex-wrap gap-1.5'>
                {analysis.soft_skills.map(skill => (
                  <span key={skill} className='px-2 py-0.5 rounded-full text-xs border bg-sky-50 border-sky-200 text-sky-800'>{skill}</span>
                ))}
              </div>
              <p className='text-[11px] text-gray-500 mt-1'>Recruiters don't search for these. They look for proof, like "Led a team of 5", rather than the word itself.</p>
            </div>
          )}

          <div className='flex items-start justify-between gap-3 pt-1'>
            <p className='text-[11px] text-gray-500'>An estimate of how often this resume would show up when recruiters search for these skills. Many hiring systems don't score resumes at all. Required keywords count double; hidden sections don't count.</p>
            <button
              onClick={() => analyze(true)}
              disabled={isAnalyzing}
              className='flex shrink-0 items-center gap-1 text-xs text-gray-600 hover:text-gray-900 disabled:opacity-50'
            >
              <RefreshCw className={`size-3 ${isAnalyzing ? 'animate-spin' : ''}`} /> Re-analyze job
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default JobMatchPanel
