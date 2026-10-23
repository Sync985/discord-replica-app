import { useEffect, useState } from 'react'
import { serverApi } from '../api.js'
import Avatar from './Avatar.jsx'

export default function MemberList({ serverID, isCreator }) {
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!serverID) return
    setLoading(true)
    serverApi.listMembers(serverID)
      .then(setMembers)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [serverID])

  if (!serverID) return null

  return (
    <div className="member-list">
      <h3>Members — {members.length}</h3>
      {loading && <div className="loading">Loading…</div>}
      {members.map(m => (
        <div key={m.email} className="member-entry">
          <Avatar name={m.nickName || m.email} size={32} />
          <div className="member-name">{m.nickName || m.email}</div>
          {m.isCreator && <span className="member-badge">Owner</span>}
        </div>
      ))}
    </div>
  )
}
