import { useState } from 'react'
import { authApi } from '../api.js'
import { useAuth } from '../AuthContext.jsx'

export default function AuthPage() {
  const { login } = useAuth()
  const [mode, setMode]     = useState('login') // 'login' | 'register'
  const [form, setForm]     = useState({ fullName: '', email: '', phoneNum: '', country: '', password: '' })
  const [error, setError]   = useState('')
  const [loading, setLoading] = useState(false)

  function onChange(e) {
    setForm(f => ({ ...f, [e.target.name]: e.target.value }))
    setError('')
  }

  async function onSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      if (mode === 'login') {
        const { user, token } = await authApi.login({ email: form.email, password: form.password })
        login(token, user)
      } else {
        const { user, token } = await authApi.register(form)
        login(token, user)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h1>{mode === 'login' ? 'Welcome back!' : 'Create an account'}</h1>
        <p className="subtitle">
          {mode === 'login' ? 'Sign in to continue chatting.' : 'Join the conversation.'}
        </p>

        {error && <div className="error-msg">{error}</div>}

        <form onSubmit={onSubmit}>
          {mode === 'register' && (
            <>
              <div className="form-group">
                <label>Full Name</label>
                <input name="fullName" placeholder="John Doe" value={form.fullName} onChange={onChange} required />
              </div>
              <div className="form-group">
                <label>Phone Number</label>
                <input name="phoneNum" placeholder="+1234567890" value={form.phoneNum} onChange={onChange} required />
              </div>
              <div className="form-group">
                <label>Country</label>
                <input name="country" placeholder="Vietnam" value={form.country} onChange={onChange} required />
              </div>
            </>
          )}
          <div className="form-group">
            <label>Email</label>
            <input name="email" type="email" placeholder="you@example.com" value={form.email} onChange={onChange} required />
          </div>
          <div className="form-group">
            <label>Password</label>
            <input name="password" type="password" placeholder={mode === 'register' ? 'At least 10 characters' : '••••••••••'} value={form.password} onChange={onChange} required />
          </div>
          <button className="btn-primary" type="submit" disabled={loading}>
            {loading ? 'Please wait…' : mode === 'login' ? 'Log In' : 'Register'}
          </button>
        </form>

        <div className="auth-switch">
          {mode === 'login' ? (
            <>Don't have an account? <button onClick={() => { setMode('register'); setError('') }}>Register</button></>
          ) : (
            <>Already have an account? <button onClick={() => { setMode('login'); setError('') }}>Log In</button></>
          )}
        </div>
      </div>
    </div>
  )
}
