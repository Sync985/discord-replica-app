import { useEffect, useState } from 'react'
import { serverApi } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import Avatar from './Avatar.jsx'
import UserProfilePanel from './UserProfilePanel.jsx'

export default function MemberList({ serverID, isCreator, onOpenSettings }) {
  const { socket, presence } = useAuth()
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(false)
  const [profileTarget, setProfileTarget] = useState(null)

  useEffect(() => {
    if (!serverID) return
    setLoading(true)
    serverApi.listMembers(serverID)
      .then(setMembers)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [serverID])

  useEffect(() => {
    if (!socket || !serverID) return
    const refreshMembers = event => {
      if (event.serverID !== serverID) return
      if (event.eventType === 'server.nickname-changed') {
        setMembers(prev => prev.map(m =>
          m.email === event.targetEmail ? { ...m, nickName: event.nickName } : m
        ))
      } else if (event.eventType === 'server.member-left') {
        serverApi.listMembers(serverID).then(setMembers).catch(() => {})
      }
    }
    socket.on('server:event', refreshMembers)
    return () => socket.off('server:event', refreshMembers)
  }, [socket, serverID])

  if (!serverID) return null

  return (
    <div className="member-list">
      <h3>Members — {members.length}</h3>
      {loading && <div className="loading">Loading…</div>}
      {members.map(m => (
        <div
          key={m.email}
          className="member-entry"
          onClick={() => setProfileTarget(m.email)}
        >
          <Avatar name={m.nickName || m.email} size={32} status={presence[m.email] ?? 'offline'} />
          <div className="member-name">{m.nickName || m.email}</div>
          {m.isCreator && <span className="member-badge">Owner</span>}
        </div>
      ))}

      {profileTarget && (
        <UserProfilePanel
          email={profileTarget}
          serverID={serverID}
          onClose={() => setProfileTarget(null)}
          onOpenSettings={onOpenSettings}
        />
      )}
    </div>
  )
}
