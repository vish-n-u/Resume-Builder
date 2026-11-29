import React, { useEffect, useState } from 'react'
import { TimerIcon, LoaderCircleIcon } from 'lucide-react'
import api from '../../configs/api'

const SCREEN_NAMES = {
  app_start: 'Opening the app',
  login: 'Login',
  signup: 'Sign up',
  guest_login: 'Login as guest',
  shared_resume: 'Shared resume link',
}

const PERIODS = [7, 30, 90]

const formatSeconds = (s) => (s == null ? '–' : s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${Math.round(s)}s`)
const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0)

// "Slow loading" summary for the admin dashboard: waits of more than 3 seconds
// (when the "Lots of people are using Flower Resume" message shows), and how many
// people gave up and left before the app loaded.
const SlowLoadPanel = ({ token }) => {
  const [days, setDays] = useState(30)
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let cancelled = false
    setData(null); setError(false)
    api.get(`/api/admin/slow-loads?days=${days}`, { headers: { Authorization: token } })
      .then(({ data }) => { if (!cancelled) setData(data) })
      .catch(() => { if (!cancelled) setError(true) })
    return () => { cancelled = true }
  }, [days, token])

  const totals = data?.totals
  const leftRate = totals ? percent(totals.abandoned, totals.slow) : 0

  return (
    <section className='bg-white border border-slate-200 rounded-xl shadow-sm p-4 sm:p-5 mb-6'>
      <div className='flex flex-wrap items-start justify-between gap-3 mb-4'>
        <div className='flex items-center gap-2'>
          <TimerIcon className='size-5 text-amber-600' />
          <div>
            <h2 className='font-semibold text-slate-800'>Slow loading</h2>
            <p className='text-xs text-slate-500'>Waits over 3 seconds, when the "Lots of people are using Flower Resume" message shows</p>
          </div>
        </div>
        <div className='flex rounded-lg border border-slate-200 overflow-hidden text-sm' role='group' aria-label='Period'>
          {PERIODS.map(p => (
            <button key={p} onClick={() => setDays(p)} className={`px-3 py-1.5 ${days === p ? 'bg-amber-500 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>
              {p} days
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <p className='text-sm text-red-600'>Couldn't load slow-loading numbers.</p>
      ) : !data ? (
        <div className='flex justify-center py-6'><LoaderCircleIcon className='size-6 animate-spin text-amber-600' /></div>
      ) : totals.slow === 0 ? (
        <p className='text-sm text-slate-500 py-2'>No slow loads recorded in the last {days} days.</p>
      ) : (
        <>
          <div className='grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4'>
            <div className='rounded-lg bg-slate-50 p-3'>
              <p className='text-xs text-slate-500'>Hit a slow load</p>
              <p className='text-2xl font-bold text-slate-800'>{totals.slow}</p>
            </div>
            <div className='rounded-lg bg-green-50 p-3'>
              <p className='text-xs text-green-700'>Waited and got in</p>
              <p className='text-2xl font-bold text-green-800'>{totals.finished}</p>
              <p className='text-xs text-green-700'>avg wait {formatSeconds(totals.avgWaitFinished)}</p>
            </div>
            <div className='rounded-lg bg-red-50 p-3'>
              <p className='text-xs text-red-700'>Left while waiting</p>
              <p className='text-2xl font-bold text-red-700'>{totals.abandoned} <span className='text-base font-semibold'>({leftRate}%)</span></p>
              <p className='text-xs text-red-700'>gave up after {formatSeconds(totals.avgWaitAbandoned)} on average</p>
            </div>
          </div>

          <div className='overflow-x-auto'>
            <table className='w-full text-sm'>
              <thead>
                <tr className='text-left text-slate-500 border-b border-slate-100'>
                  <th className='py-2 pr-3 font-medium'>Screen</th>
                  <th className='py-2 px-3 font-medium text-right'>Got in</th>
                  <th className='py-2 px-3 font-medium text-right'>Left</th>
                  <th className='py-2 px-3 font-medium text-right'>% left</th>
                  <th className='py-2 pl-3 font-medium text-right whitespace-nowrap'>Avg wait</th>
                </tr>
              </thead>
              <tbody>
                {data.byScreen.map(row => (
                  <tr key={row.where} className='border-b border-slate-50 last:border-0'>
                    <td className='py-2 pr-3 text-slate-800'>{SCREEN_NAMES[row.where] || row.where}</td>
                    <td className='py-2 px-3 text-right text-slate-700'>{row.finished}</td>
                    <td className='py-2 px-3 text-right text-slate-700'>{row.abandoned}</td>
                    <td className={`py-2 px-3 text-right font-medium ${percent(row.abandoned, row.finished + row.abandoned) >= 30 ? 'text-red-600' : 'text-slate-700'}`}>{percent(row.abandoned, row.finished + row.abandoned)}%</td>
                    <td className='py-2 pl-3 text-right text-slate-700 whitespace-nowrap'>{formatSeconds(row.avgWaitFinished ?? row.avgWaitAbandoned)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}

export default SlowLoadPanel
