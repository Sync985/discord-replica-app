import { createContext, useContext, useState, useCallback, useEffect } from 'react'
import { io } from 'socket.io-client'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('token'))
  const [socket, setSocket] = useState(null)
  const [presence, setPresence] = useState({})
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
      setPresence({})
      return undefined
    }

    const channelSocket = io(
      import.meta.env.VITE_CHANNEL_API_URL || 'http://localhost:3003',
      { auth: { token } },
    )
    const handlePresenceSnapshot = users => {
      const currentUsers = Array.isArray(users) ? users : []
      setPresence({
        ...Object.fromEntries(currentUsers.map(({ email, status }) => [email, status])),
        ...(user?.email ? { [user.email]: channelSocket.connected ? 'online' : 'offline' } : {}),
      })
    }
    const handleRoomPresenceSnapshot = users => {
      if (!Array.isArray(users)) return
      setPresence(previous => ({
        ...previous,
        ...Object.fromEntries(users.map(({ email, status }) => [email, status])),
      }))
    }
    const handlePresenceUpdate = ({ email, status }) => {
      setPresence(previous => ({ ...previous, [email]: status }))
    }
    const handleConnect = () => {
      if (user?.email) {
        setPresence(previous => ({ ...previous, [user.email]: 'online' }))
      }
    }
    const handleDisconnect = () => {
      if (user?.email) {
        setPresence(previous => ({ ...previous, [user.email]: 'offline' }))
      }
    }
    channelSocket.on('presence:snapshot', handlePresenceSnapshot)
    channelSocket.on('presence:room-snapshot', handleRoomPresenceSnapshot)
    channelSocket.on('presence:update', handlePresenceUpdate)
    channelSocket.on('connect', handleConnect)
    channelSocket.on('disconnect', handleDisconnect)
    setSocket(channelSocket)
    if (channelSocket.connected && user?.email) handleConnect()
    return () => {
      channelSocket.disconnect()
    }
  }, [token, user?.email])

  return (
    <AuthContext.Provider value={{ token, user, socket, presence, login, logout, isAuth: !!token }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
