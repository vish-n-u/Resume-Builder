import React, { useEffect } from 'react'
import { Route, Routes, Navigate } from 'react-router-dom'
import Layout from './pages/Layout'
import Dashboard from './pages/Dashboard'
import ResumeBuilder from './pages/ResumeBuilder'
import Preview from './pages/Preview'
import Login from './pages/Login'
import UserProfile from './pages/UserProfile'
import AdminDashboard from './pages/AdminDashboard'
import Jobs from './pages/Jobs'
import Applied from './pages/Applied'
import Loader from './components/Loader'
import { useDispatch, useSelector } from 'react-redux'
import api from './configs/api'
import { login, setLoading } from './app/features/authSlice'
import {Toaster} from 'react-hot-toast'
import { usePostHog } from 'posthog-js/react'
import toast from 'react-hot-toast'

const App = () => {

  const dispatch = useDispatch()
  const { user } = useSelector(state => state.auth)
  const isAdmin = user?.email === import.meta.env.VITE_ADMIN_EMAIL
  const posthog = usePostHog()

  const getUserData = async () => {
    const token = localStorage.getItem('token')
    try {
      if(token){
        const { data } = await api.get('/api/users/data', {headers: {Authorization: token}})
        if(data.user){
          dispatch(login({token, user: data.user}))
          posthog?.identify(data.user._id, { email: data.user.email, name: data.user.name })
        }
        dispatch(setLoading(false))
      }else{
        dispatch(setLoading(false))
      }
    } catch (error) {
      // Old session in the retired shared guest account: sign out and open the sign-up form
      if (error?.response?.data?.code === 'GUEST_RETIRED') {
        localStorage.removeItem('token')
        posthog?.capture('retired_guest_signed_out')
        posthog?.reset()
        window.history.replaceState(null, '', '/app?state=register')
        toast("Guest access has ended. Sign up free to keep using Flower Resume. It takes 30 seconds.", { icon: '🌻', duration: 8000 })
      }
      dispatch(setLoading(false))
    }
  }

  useEffect(()=>{
    getUserData()
  },[])

  return (
    <>
    <Toaster />
      <Routes>
        <Route path='/' element={<Navigate to='/app' replace />}/>

        <Route path='app' element={<Layout />}>
          <Route index element={<Dashboard />}/>
          <Route path='builder/:resumeId' element={<ResumeBuilder />}/>
          <Route path='profile' element={<UserProfile />}/>
          <Route path='jobs' element={isAdmin ? <Jobs /> : <Navigate to='/app' replace />}/>
          <Route path='applied' element={<Applied />}/>
          <Route path='admin' element={<AdminDashboard />}/>
        </Route>

        <Route path='view/:resumeId' element={<Preview />}/>
        <Route path='test/loader' element={<Loader />}/>

      </Routes>
    </>
  )
}

export default App
