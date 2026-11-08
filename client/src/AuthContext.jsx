import { createContext, useContext, useState, useCallback, useEffect } from 'react'
import { io } from 'socket.io-client'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('token'))
  const [socket, setSocket] = useState(null)
  const [user,  setUser]  = useState(() => {
    const u = localStorage.getItem('authUser')
    return u ? JSON.parse(u) : null
  })

  const login = useCallback((token, user) => {
    localStorage.setItem('token', token)
    localStorage.setItem('authUser', JSON.stringify(user))
    setToken(token)
    setUser(user)
  }, [])

  const logout = useCallback(() => {
    localStorage.removeItem('token')
    localStorage.removeItem('authUser')
    setToken(null)
    setUser(null)
  }, [])

  useEffect(() => {
    if (!token) {
      setSocket(null)
      return undefined
    }

    const channelSocket = io(
      import.meta.env.VITE_CHANNEL_API_URL || 'http://localhost:3003',
      { auth: { token } },
    )
    setSocket(channelSocket)
    return () => {
      channelSocket.disconnect()
    }
  }, [token])

  return (
    <AuthContext.Provider value={{ token, user, socket, login, logout, isAuth: !!token }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
