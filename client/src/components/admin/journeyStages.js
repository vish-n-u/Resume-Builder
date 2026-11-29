// Shared helpers for the admin Journey column and panel

export const STEP_LABELS = ['Signed up', 'Profile added', 'Resume created', 'Downloaded', 'Applied to a job']

// Short label for how far someone got
export const stageLabel = (journey, isGuestAccount) => {
  if (isGuestAccount) return 'Shared guest account'
  if (!journey) return ''
  return ['Stuck at profile', 'Stuck at resume', 'Stuck at download', 'Downloaded', 'Applied'][journey.reached]
}

export const STAGE_FILTERS = [
  { value: 'all', label: 'Everyone' },
  { value: '0', label: 'Stuck at profile' },
  { value: '1', label: 'Stuck at resume' },
  { value: '2', label: 'Stuck at download' },
  { value: '3', label: 'Downloaded' },
  { value: '4', label: 'Applied' },
]

export const isGuestEmail = (email) => (email || '').toLowerCase() === 'guest@gmail.com'
