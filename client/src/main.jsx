import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import {BrowserRouter} from 'react-router-dom'
import {Provider} from 'react-redux'
import { store } from './app/store.js'
import { HelmetProvider } from 'react-helmet-async'
import { PostHogProvider } from 'posthog-js/react'

const posthogOptions = {
  api_host: import.meta.env.VITE_POSTHOG_HOST || 'https://us.i.posthog.com',
  person_profiles: 'identified_only',
  session_recording: {
    // Inputs stay masked in recordings, except ones marked data-ph-unmask (e.g. the AI Prompt box,
    // so we can see what users ask for). Never put this on fields with personal details.
    maskInputFn: (text, element) => (element?.dataset?.phUnmask === 'true' ? text : '*'.repeat(text?.length || 0)),
  },
}

createRoot(document.getElementById('root')).render(
  <PostHogProvider apiKey={import.meta.env.VITE_POSTHOG_PROJECT_TOKEN} options={posthogOptions}>
    <HelmetProvider>
      <BrowserRouter>
        <Provider store={store}>
          <App />
        </Provider>
      </BrowserRouter>
    </HelmetProvider>
  </PostHogProvider>,
)
