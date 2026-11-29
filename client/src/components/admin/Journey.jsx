import React, { useEffect, useState } from 'react'
import { XIcon, LoaderCircleIcon, CheckIcon, PlayCircleIcon, AlertTriangleIcon, InfoIcon } from 'lucide-react'
import api from '../../configs/api'
import { STEP_LABELS, stageLabel, isGuestEmail } from './journeyStages'

const formatDateTime = (value) => value ? new Date(value).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
const formatDate = (value) => value ? new Date(value).toLocaleDateString('en-GB') : ''

const gap = (from, to) => {
  if (!from || !to) return ''
  const minutes = Math.round((new Date(to) - new Date(from)) / 60000)
  if (minutes < 1) return 'within a minute'
  if (minutes < 60) return `${minutes} min later`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours} h later`
  return `${Math.round(hours / 24)} days later`
}

// Five dots for the Journey column
export const JourneyCell = ({ journey, email, onOpen }) => {
  const guest = isGuestEmail(email)
  const reached = journey?.reached ?? 0
  const good = reached >= 3
  return (
    <button type='button' onClick={(e) => { e.stopPropagation(); onOpen() }} title='See this user’s journey'
      className='group flex flex-col items-start gap-1 rounded-lg px-2 py-1 -mx-2 hover:bg-amber-50 text-left'>
      <span className='flex items-center gap-1' aria-hidden='true'>
        {STEP_LABELS.map((label, i) => (
          <span key={label} className={`size-2.5 rounded-full ${journey?.done?.[i] ? (good ? 'bg-green-500' : 'bg-amber-500') : 'bg-slate-200'}`} />
        ))}
      </span>
      <span className={`text-xs whitespace-nowrap ${guest ? 'text-slate-500' : good ? 'text-green-700' : 'text-slate-600'} group-hover:underline`}>
        {stageLabel(journey, guest)}{good && !guest ? ' ✓' : ''}
      </span>
    </button>
  )
}

// Side panel with one user's story
export const JourneyDrawer = ({ userId, token, onClose }) => {
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    setData(null); setError(false)
    api.get(`/api/admin/users/${userId}/journey`, { headers: { Authorization: token } })
      .then(({ data }) => { if (!cancelled) setData(data) })
      .catch(() => { if (!cancelled) setError(true) })
    return () => { cancelled = true }
  }, [userId, token])

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!userId) return null
  const activity = data?.activity

  return (
    <div className='fixed inset-0 z-50 flex justify-end' role='dialog' aria-modal='true' aria-label='User journey'>
      <div className='absolute inset-0 bg-black/40' onClick={onClose} />
      <aside className='relative h-full w-full max-w-lg bg-white shadow-2xl overflow-y-auto'>
        <div className='sticky top-0 bg-white border-b border-slate-200 px-5 py-4 flex items-start justify-between gap-3 z-10'>
          <div className='min-w-0'>
            <p className='text-xs text-amber-700 font-medium'>User journey</p>
            <h2 className='text-lg font-bold text-slate-800 truncate'>{data?.user?.name || '…'}</h2>
            <p className='text-sm text-slate-500 truncate'>{data?.user?.email}</p>
          </div>
          <button onClick={onClose} aria-label='Close' className='p-2 rounded-lg hover:bg-slate-100'><XIcon className='size-5 text-slate-500' /></button>
        </div>

        {error ? (
          <p className='p-5 text-sm text-red-600'>Couldn't load this user's journey.</p>
        ) : !data ? (
          <div className='flex justify-center py-16'><LoaderCircleIcon className='size-7 animate-spin text-amber-600' /></div>
        ) : (
          <div className='p-5 space-y-6'>
            {data.isGuest && (
              <Notice>This is the shared guest account. Many different people use it, so this isn't one person's story.</Notice>
            )}

            {/* Summary */}
            <section className='grid grid-cols-2 gap-2 text-sm'>
              <Fact label='Joined' value={formatDate(data.user.createdAt)} />
              <Fact label='Last seen' value={activity?.found ? formatDate(activity.lastSeen) : '–'} />
              <Fact label='Visits' value={activity?.found ? activity.visitCount : '–'} />
              <Fact label='Came from' value={activity?.found ? activity.cameFrom : '–'} />
              {activity?.found && (activity.country || activity.device) && (
                <Fact label='Where / device' value={[activity.country, activity.device].filter(Boolean).join(' · ')} wide />
              )}
            </section>

            {/* Steps */}
            <section>
              <h3 className='text-sm font-semibold text-slate-800 mb-3'>Steps</h3>
              <ol className='space-y-3'>
                {data.steps.map((step, i) => {
                  const prev = data.steps.slice(0, i).reverse().find(s => s.done && s.at)
                  return (
                    <li key={step.key} className='flex gap-3'>
                      <span className={`mt-0.5 size-5 rounded-full shrink-0 flex items-center justify-center ${step.done ? 'bg-green-500 text-white' : 'border-2 border-slate-300'}`}>
                        {step.done && <CheckIcon className='size-3' />}
                      </span>
                      <div className='min-w-0'>
                        <p className={`text-sm ${step.done ? 'text-slate-800 font-medium' : 'text-slate-500'}`}>
                          {step.label}
                          {step.done && step.at && <span className='font-normal text-slate-500'> · {step.dateIsApprox ? 'last ' : ''}{formatDateTime(step.at)}</span>}
                          {!step.done && <span className='font-normal'> · not yet</span>}
                        </p>
                        {step.done && i > 0 && step.at && prev && !step.dateIsApprox && (
                          <p className='text-xs text-slate-500'>{gap(prev.at, step.at)}</p>
                        )}
                        {step.detail && <p className='text-xs text-slate-500'>{step.detail}</p>}
                      </div>
                    </li>
                  )
                })}
              </ol>
            </section>

            {/* Warning signs */}
            {data.warnings.length > 0 && (
              <section>
                <h3 className='text-sm font-semibold text-slate-800 mb-2'>Warning signs</h3>
                <ul className='flex flex-wrap gap-2'>
                  {data.warnings.map(w => (
                    <li key={w} className='flex items-center gap-1 text-xs bg-red-50 text-red-700 border border-red-200 rounded-full px-2.5 py-1'>
                      <AlertTriangleIcon className='size-3' /> {w}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Visits */}
            <section>
              <h3 className='text-sm font-semibold text-slate-800 mb-3'>Visits</h3>
              {!activity?.enabled ? (
                <Notice>Visits, where they came from and session recordings appear here once a PostHog personal API key is added on the server (Render → Environment → <code>POSTHOG_PERSONAL_API_KEY</code>).</Notice>
              ) : activity.error ? (
                <Notice>{activity.error}. Try again in a minute.</Notice>
              ) : !activity.found ? (
                <Notice>{data.joinedBeforeTracking ? 'This user joined before activity tracking started (18/09/2026), so there are no visits to show.' : 'No tracked visits yet. Their browser may block PostHog.'}</Notice>
              ) : (
                <ol className='space-y-4'>
                  {activity.visits.map((visit, i) => (
                    <li key={visit.start} className='border border-slate-200 rounded-xl p-3'>
                      <div className='flex items-center justify-between gap-2 mb-2'>
                        <p className='text-sm font-medium text-slate-800'>
                          {formatDateTime(visit.start)} <span className='font-normal text-slate-500'>· visit {activity.visitCount - i} · {visit.minutes} min</span>
                        </p>
                        {visit.recordingUrl && (
                          <a href={visit.recordingUrl} target='_blank' rel='noreferrer' className='flex items-center gap-1 text-xs font-medium text-amber-700 hover:underline whitespace-nowrap'>
                            <PlayCircleIcon className='size-4' /> Watch
                          </a>
                        )}
                      </div>
                      <ul className='space-y-1 text-sm text-slate-600 list-disc pl-5'>
                        {visit.steps.map((s, k) => <li key={k}>{s}</li>)}
                        {visit.moreSteps > 0 && <li className='text-slate-400'>…and {visit.moreSteps} more</li>}
                      </ul>
                      {visit.leftFrom && <p className='text-xs text-slate-500 mt-2'>Left from {visit.leftFrom}</p>}
                    </li>
                  ))}
                  {activity.olderVisits > 0 && <li className='text-xs text-slate-500'>{activity.olderVisits} older visits not shown</li>}
                </ol>
              )}
            </section>
          </div>
        )}
      </aside>
    </div>
  )
}

const Fact = ({ label, value, wide }) => (
  <div className={`bg-slate-50 rounded-lg px-3 py-2 ${wide ? 'col-span-2' : ''}`}>
    <p className='text-xs text-slate-500'>{label}</p>
    <p className='text-slate-800 font-medium break-words'>{value}</p>
  </div>
)

const Notice = ({ children }) => (
  <p className='flex gap-2 items-start text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3'>
    <InfoIcon className='size-4 shrink-0 mt-0.5 text-slate-400' /> <span>{children}</span>
  </p>
)
