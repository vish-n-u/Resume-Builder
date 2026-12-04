import React, { useState } from 'react'
import { SparklesIcon, Undo2Icon, XIcon } from 'lucide-react'
import toast from 'react-hot-toast'
import { usePostHog } from 'posthog-js/react'

// The content AI Prompt can change. Undo puts back only these, so template/colour changes stay.
export const AI_PROMPT_FIELDS = ['professional_summary', 'skills', 'experience', 'project', 'education', 'certifications', 'achievements', 'custom_sections']
const pick = (data) => Object.fromEntries(AI_PROMPT_FIELDS.map(f => [f, data?.[f] ?? (f === 'professional_summary' ? '' : [])]))
// Ignore database ids: saving gives new items an _id, which isn't an edit by the user
const noIds = (k, v) => (k === '_id' ? undefined : v)
const same = (a, b) => JSON.stringify(pick(a), noIds) === JSON.stringify(pick(b), noIds)
const key = (resumeId) => `aiprompt_undo_${resumeId}`

export const loadAiPromptUndo = (resumeId) => {
  try { return JSON.parse(localStorage.getItem(key(resumeId)) || 'null') } catch { return null }
}
export const saveAiPromptUndo = (resumeId, value) => {
  try { value ? localStorage.setItem(key(resumeId), JSON.stringify(value)) : localStorage.removeItem(key(resumeId)) } catch { /* storage full or blocked */ }
}
export const makeAiPromptUndo = (before, after, changes) => ({ before: pick(before), after: pick(after), changes, at: Date.now() })

// Lasting bar after an AI Prompt edit: lists what changed, with Undo (warns if edited since)
const AiPromptUndoBar = ({ undo, resumeData, setResumeData, onDone }) => {
  const posthog = usePostHog()
  const [confirm, setConfirm] = useState(false)
  if (!undo) return null

  const editedSince = !same(resumeData, undo.after)
  const changes = Array.isArray(undo.changes) ? undo.changes : []

  const doUndo = () => {
    if (editedSince && !confirm) { setConfirm(true); return }
    setResumeData(prev => ({ ...prev, ...undo.before }))
    posthog?.capture('ai_prompt_undone', { edited_since: editedSince, minutes_after: Math.round((Date.now() - (undo.at || Date.now())) / 60000) })
    toast.success('AI Prompt changes removed. Your resume is back to how it was.')
    setConfirm(false)
    onDone()
  }

  return (
    <div className='rounded-lg border border-purple-200 bg-purple-50 px-3 py-2 mb-3'>
      <div className='flex items-start gap-2'>
        <SparklesIcon className='size-4 shrink-0 mt-0.5 text-purple-600' />
        <div className='flex-1 min-w-0'>
          <p className='text-xs font-semibold text-purple-900'>AI Prompt changed your resume</p>
          {changes.length > 0 && (
            <ul className='mt-0.5 text-xs text-purple-900 list-disc pl-4'>
              {changes.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
          )}
        </div>
        {!confirm && (
          <button onClick={doUndo} className='flex items-center gap-1 text-xs font-semibold text-purple-800 bg-white border border-purple-300 rounded-md px-2.5 py-1 hover:bg-purple-100'>
            <Undo2Icon className='size-3.5' /> Undo
          </button>
        )}
        <button onClick={() => { setConfirm(false); onDone() }} title='Keep the changes' aria-label='Keep the changes and hide this'
          className='text-purple-400 hover:text-purple-700'><XIcon className='size-4' /></button>
      </div>
      {confirm && (
        <div className='mt-2 flex flex-wrap items-center gap-2'>
          <p className='flex-1 min-w-[180px] text-xs text-red-700'>You've edited your resume since then. Undo will remove those edits too.</p>
          <button onClick={doUndo} className='text-xs font-semibold text-white bg-red-600 rounded-md px-2.5 py-1 hover:bg-red-700'>Undo anyway</button>
          <button onClick={() => setConfirm(false)} className='text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-md px-2.5 py-1'>Cancel</button>
        </div>
      )}
    </div>
  )
}

export default AiPromptUndoBar
