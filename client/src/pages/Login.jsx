import { Lock, Mail, User2Icon, Loader2, ServerCrash } from 'lucide-react'
import React from 'react'
import api from '../configs/api'
import { useDispatch } from 'react-redux'
import { login } from '../app/features/authSlice'
import toast from 'react-hot-toast'
import { usePostHog } from 'posthog-js/react'
import useSlowLoadTracking, { SLOW_AFTER_MS } from '../utils/useSlowLoadTracking'

const Login = () => {

    const dispatch = useDispatch()
    const posthog = usePostHog()
  const query = new URLSearchParams(window.location.search)
  const urlState = query.get('state')
  const [state, setState] = React.useState(urlState || "login")
    const [isLoading, setIsLoading] = React.useState(false)
    const [isGuestLoading, setIsGuestLoading] = React.useState(false)
    const [showServerMsg, setShowServerMsg] = React.useState(false)
    const serverMsgTimer = React.useRef(null)
    useSlowLoadTracking(state === 'login' ? 'login' : 'signup', isLoading)
    useSlowLoadTracking('guest_login', isGuestLoading)

    const startServerMsg = () => {
        setShowServerMsg(false)
        serverMsgTimer.current = setTimeout(() => setShowServerMsg(true), SLOW_AFTER_MS)
    }

    const clearServerMsg = () => {
        clearTimeout(serverMsgTimer.current)
        setShowServerMsg(false)
    }

    const [formData, setFormData] = React.useState({
        name: '',
        email: '',
        password: ''
    })

    const handleSubmit = async (e) => {
        e.preventDefault()
        setIsLoading(true)
        startServerMsg()
        try {
            const { data } = await api.post(`/api/users/${state}`, formData)
            dispatch(login(data))
            localStorage.setItem('token', data.token)
            posthog?.identify(data.user._id, { email: data.user.email, name: data.user.name })
            posthog?.capture(state === 'login' ? 'user_logged_in' : 'user_registered')
            toast.success(data.message)
        } catch (error) {
            toast(error?.response?.data?.message || error.message)
        } finally {
            setIsLoading(false)
            clearServerMsg()
        }
    }

    const handleChange = (e) => {
        const { name, value } = e.target
        setFormData(prev => ({ ...prev, [name]: value }))
    }

    const handleGuestLogin = async (e) => {
        e.preventDefault()
        setIsGuestLoading(true)
        startServerMsg()
        const guestCredentials = {
            email: 'guest@gmail.com',
            password: 'abcd1234'
        }
        try {
            const { data } = await api.post('/api/users/login', guestCredentials)
            dispatch(login(data))
            localStorage.setItem('token', data.token)
            posthog?.identify(data.user._id, { email: data.user.email, name: data.user.name })
            posthog?.capture('user_logged_in', { method: 'guest' })
            toast.success(data.message)
        } catch (error) {
            toast(error?.response?.data?.message || error.message)
        } finally {
            setIsGuestLoading(false)
            clearServerMsg()
        }
    }
  return (
    <div className='flex items-center justify-center min-h-screen bg-gray-50 px-4 py-8'>
      <form onSubmit={handleSubmit} className="w-full max-w-[350px] text-center border border-gray-300/60 rounded-2xl px-6 sm:px-8 bg-white">
                <h1 className="text-gray-900 text-2xl sm:text-3xl mt-8 sm:mt-10 font-medium">{state === "login" ? "Login" : "Sign up"}</h1>
                <p className="text-gray-500 text-xs sm:text-sm mt-2">Please {state} to continue</p>
                {state !== "login" && (
                    <div className="flex items-center mt-6 w-full bg-white border border-gray-300/80 h-11 sm:h-12 rounded-full overflow-hidden pl-4 sm:pl-6 gap-2">
                        <User2Icon size={16} color='#6B7280'/>
                        <input type="text" name="name" placeholder="Name" className="border-none outline-none ring-0 text-sm sm:text-base w-full" value={formData.name} onChange={handleChange} required />
                    </div>
                )}
                <div className="flex items-center w-full mt-4 bg-white border border-gray-300/80 h-11 sm:h-12 rounded-full overflow-hidden pl-4 sm:pl-6 gap-2">
                    <Mail size={13} color="#6B7280" />
                    <input type="email" name="email" placeholder="Email id" className="border-none outline-none ring-0 text-sm sm:text-base w-full" value={formData.email} onChange={handleChange} required />
                </div>
                <div className="flex items-center mt-4 w-full bg-white border border-gray-300/80 h-11 sm:h-12 rounded-full overflow-hidden pl-4 sm:pl-6 gap-2">
                    <Lock size={13} color="#6B7280"/>
                    <input type="password" name="password" placeholder="Password" className="border-none outline-none ring-0 text-sm sm:text-base w-full" value={formData.password} onChange={handleChange} required />
                </div>
                <div className="mt-4 text-left text-yellow-600">
                    <button className="text-xs sm:text-sm" type="reset">Forget password?</button>
                </div>
                <button type="submit" disabled={isLoading || isGuestLoading} className="mt-2 w-full h-10 sm:h-11 rounded-full text-white bg-yellow-500 hover:bg-yellow-600 transition-colors text-sm sm:text-base active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2">
                    {isLoading && <Loader2 className="size-4 animate-spin" />}
                    {state === "login" ? "Login" : "Sign up"}
                </button>
                {state === "login" && (
                    <button type="button" onClick={handleGuestLogin} disabled={isLoading || isGuestLoading} className="mt-3 w-full h-10 sm:h-11 rounded-full text-yellow-600 bg-white border-2 border-yellow-500 hover:bg-yellow-50 transition-colors text-sm sm:text-base active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2">
                        {isGuestLoading && <Loader2 className="size-4 animate-spin" />}
                        Login as Guest
                    </button>
                )}
                <p onClick={() => setState(prev => prev === "login" ? "register" : "login")} className="text-gray-500 text-xs sm:text-sm mt-3 mb-8 sm:mb-11 cursor-pointer">{state === "login" ? "Don't have an account?" : "Already have an account?"} <a href="#" className="text-yellow-600 hover:underline">click here</a></p>
            </form>
      {showServerMsg && (
        <div className="fixed bottom-0 left-0 right-0 bg-yellow-500 text-white px-4 py-3 flex items-center justify-center gap-3 animate-pulse z-50 shadow-lg">
            <ServerCrash className="size-5 shrink-0" />
            <p className="text-sm font-semibold">Lots of people are using Flower Resume right now — hang tight, it'll be ready in a moment...</p>
        </div>
      )}
    </div>
  )
}

export default Login
