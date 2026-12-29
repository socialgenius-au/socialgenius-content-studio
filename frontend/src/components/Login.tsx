import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import AuthShell from './auth/AuthShell'
import {s} from './auth/authStyles'

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await login(username, password)
      navigate('/dashboard', { replace: true })
    } catch (err) {
      // Distinguish a genuine credential rejection (401) from the backend simply being
      // unreachable — the previous blanket "Invalid username or password" for every failure
      // made a real connectivity problem look identical to a typo'd password, which is exactly
      // what happened during Step 7 testing (the backend had stopped; the correct, documented
      // credentials were never actually wrong).
      const status = (err as { response?: { status?: number } })?.response?.status
      setError(status === 401 ? 'Invalid username or password' : 'Could not reach the server — please try again in a moment')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell>

        <form onSubmit={handleSubmit} style={s.form}>
          <input
            style={s.input}
            type="text"
            placeholder="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            autoFocus
            autoComplete="username"
          />
          <div style={s.passwordWrap}>
            <input
              style={{ ...s.input, ...s.passwordInput }}
              type={showPassword ? 'text' : 'password'}
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
            <button
              type="button"
              style={s.passwordToggle}
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
          {error && <p role="alert" style={s.error}>{error}</p>}
          <button style={{ ...s.btn, opacity: loading ? 0.7 : 1 }} type="submit" disabled={loading}>
            {loading ? 'Signing in…' : 'Sign In'}
          </button>
        </form>

        <Link to="/forgot-password" style={s.forgot}>Forgot password?</Link>

        {/* Local dev only: the dev-seeded accounts use predictable passwords. Production builds (including every Railway preview) never show or bundle this hint. */}
        {import.meta.env.DEV && <p style={s.hint}>ayub · priya · iqra  /  username + username123</p>}
    </AuthShell>
  )
}
