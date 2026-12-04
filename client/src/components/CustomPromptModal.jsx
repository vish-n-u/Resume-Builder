import React, { useState } from 'react'
import { X, Sparkles, Loader2 } from 'lucide-react'
import api from '../configs/api'
import { useSelector } from 'react-redux'
import toast from 'react-hot-toast'
import { usePostHog } from 'posthog-js/react'
import { AI_PROMPT_FIELDS } from './builder/AiPromptUndoBar'

const CustomPromptModal = ({ isOpen, onClose, resumeData, setResumeData, onApplied }) => {
  const [prompt, setPrompt] = useState('')
  const [isGenerating, setIsGenerating] = useState(false)
  const posthog = usePostHog()
  const { token } = useSelector(state => state.auth)

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      toast.error('Please enter a prompt')
      return
    }

    const startedAt = Date.now()
    const track = (props) => posthog?.capture('ai_prompt_used', {
      prompt: prompt.slice(0, 1000), prompt_length: prompt.length,
      seconds: Math.round((Date.now() - startedAt) / 100) / 10, ...props,
    })

    try {
      setIsGenerating(true)

      const response = await api.post(
        '/api/ai/custom-prompt',
        { userPrompt: prompt, currentResumeData: resumeData },
        { headers: { Authorization: token } }
      )

      // A design request (template, colours, fonts): explain which control to use
      if (response.data.supported === false) {
        track({ supported: false })
        toast.error(
          <div className="space-y-2">
            <div className="font-semibold">{response.data.reason || "That's a design change"}</div>
            {response.data.suggestion && <div className="text-sm">{response.data.suggestion}</div>}
          </div>,
          { duration: 7000, style: { maxWidth: '500px' } }
        )
        return
      }

      const previousData = resumeData
      const updatedData = { ...resumeData, ...response.data.generatedData }
      const changes = Array.isArray(response.data.changes) ? response.data.changes : []
      const kept = Array.isArray(response.data.kept) ? response.data.kept : []
      const contentOf = (d) => JSON.stringify(AI_PROMPT_FIELDS.map(f => d?.[f] ?? null))

      if (contentOf(updatedData) === contentOf(previousData)) {
        track({ supported: true, changed: false })
        toast(response.data.notes || "Nothing changed. Try saying exactly what to add or change, and where.", { icon: '🤔', duration: 7000 })
        return
      }

      setResumeData(updatedData)
      onApplied?.(previousData, updatedData, changes)
      track({ supported: true, changed: true, changes, kept_count: kept.length })

      toast.success(`Resume updated${changes.length ? `: ${changes.length} change${changes.length === 1 ? '' : 's'}` : ''}. You can undo it above the preview.`, { duration: 5000 })

      if (kept.length) {
        toast(`Kept ${kept.slice(0, 3).join(', ')}${kept.length > 3 ? ` and ${kept.length - 3} more` : ''}. Your request didn't ask to remove ${kept.length === 1 ? 'it' : 'them'}.`, { icon: '🛡️', duration: 8000 })
      }
      if (response.data.notes) toast(response.data.notes, { icon: 'ℹ️', duration: 8000 })

      // Warn about placeholders the AI left for facts it didn't have, so they don't end up in a downloaded resume
      const countPlaceholders = (data) => (JSON.stringify(data).match(/\[[^\]\n"]{2,40}\]/g) || []).length
      if (countPlaceholders(updatedData) > countPlaceholders(previousData)) {
        toast('AI left some [placeholders] where it needed details from you. Fill them in before downloading.', {
          icon: '✏️',
          duration: 8000,
        })
      }
      setPrompt('')
      onClose()
    } catch (error) {
      track({ error: true })
      toast.error(error?.response?.data?.message || error.message || 'Failed to generate content')
    } finally {
      setIsGenerating(false)
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full max-h-[90dvh] overflow-y-auto">
        {/* Header */}
        <div className="sticky top-0 bg-white border-b border-gray-200 px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="size-5 sm:size-6 text-purple-600" />
            <h2 className="text-lg sm:text-xl font-bold text-gray-900">AI Custom Prompt</h2>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
            disabled={isGenerating}
          >
            <X className="size-5 text-gray-500" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 sm:p-6">
          <div className="mb-3 sm:mb-4">
            <p className="text-gray-600 text-xs sm:text-sm mb-2">
              Describe what you want to add or modify in your resume.
            </p>
            <p className="text-gray-500 text-[10px] sm:text-xs">
              <strong>Examples:</strong>
              <br />• "Add my e-commerce project from my profile"
              <br />• "Make my first experience more impactful and use bullet points"
              <br />• "Add AWS Solutions Architect certification, issued by Amazon in 2024"
            </p>
          </div>

          <div className="mb-3 sm:mb-4">
            <label className="block text-xs sm:text-sm font-medium text-gray-700 mb-2">
              Your Custom Prompt
            </label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g., Add my e-commerce project and bold the technologies in it..."
              className="w-full px-3 sm:px-4 py-2 sm:py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent resize-none text-sm"
              rows={6}
              disabled={isGenerating}
              data-ph-unmask="true"
            />
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 sm:p-4 mb-3 sm:mb-4">
            <p className="text-blue-800 text-[10px] sm:text-sm">
              <strong>Tip:</strong> AI Prompt changes what your resume says. For the look (template, colours, section order) use the buttons above the editor. AI only uses facts from your resume, your profile, or what you type here. Anything it doesn't know — like a metric or tech stack — is left as a <strong>[placeholder]</strong> for you to fill in.
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex gap-2 sm:gap-3 justify-end">
            <button
              onClick={onClose}
              className="px-4 sm:px-6 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors text-sm"
              disabled={isGenerating}
            >
              Cancel
            </button>
            <button
              onClick={handleGenerate}
              disabled={isGenerating || !prompt.trim()}
              className="px-4 sm:px-6 py-2 bg-gradient-to-br from-purple-500 to-purple-600 text-white rounded-lg hover:from-purple-600 hover:to-purple-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 text-sm"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span className="hidden sm:inline">Working on it…</span>
                  <span className="sm:hidden">...</span>
                </>
              ) : (
                <>
                  <Sparkles className="size-4" />
                  <span className="hidden sm:inline">Generate with AI</span>
                  <span className="sm:hidden">Generate</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default CustomPromptModal
