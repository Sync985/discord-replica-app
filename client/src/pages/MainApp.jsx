import { useEffect, useState } from 'react'
import { useAuth } from '../AuthContext.jsx'
import { serverApi } from '../api.js'
import ServerRail from '../components/ServerRail.jsx'
import ChannelSidebar from '../components/ChannelSidebar.jsx'
import MessagePane from '../components/MessagePane.jsx'
import MemberList from '../components/MemberList.jsx'
import Avatar from '../components/Avatar.jsx'

export default function MainApp() {
  const { user, logout } = useAuth()

  // null = DM mode, string = server ID
  const [selectedServerID, setSelectedServerID] = useState(null)
  const [serverInfo, setServerInfo]             = useState(null)
  const [selectedTarget, setSelectedTarget]     = useState(null)
  const [isCreator, setIsCreator]               = useState(false)

  // When server changes, fetch info + membership
  useEffect(() => {
    if (!selectedServerID) { setServerInfo(null); setIsCreator(false); setSelectedTarget(null); return }
    setSelectedTarget(null)
    serverApi.get(selectedServerID).then(setServerInfo).catch(() => {})
    serverApi.listMembers(selectedServerID).then(members => {
      const me = members.find(m => m.email === user?.email)
      setIsCreator(me?.isCreator ?? false)
    }).catch(() => {})
  }, [selectedServerID])

  async function leaveServer() {
    if (!confirm(`Leave "${serverInfo?.serverName}"?`)) return
    try {
      await serverApi.leave(selectedServerID)
      setSelectedServerID(null)
    } catch (err) { alert(err.message) }
  }

  async function deleteServer() {
    if (!confirm(`Permanently delete "${serverInfo?.serverName}"? This cannot be undone.`)) return
    try {
      await serverApi.delete(selectedServerID)
      setSelectedServerID(null)
    } catch (err) { alert(err.message) }
  }

  return (
    <div className="app-layout">
      {/* Far-left server rail */}
      <ServerRail
        selectedServerID={selectedServerID}
        onSelectServer={id => setSelectedServerID(id)}
        onSelectDM={() => { setSelectedServerID(null); setSelectedTarget(null) }}
      />

      {/* Channel / DM sidebar */}
      <ChannelSidebar
        serverID={selectedServerID}
        serverName={serverInfo?.serverName ?? ''}
        isCreator={isCreator}
        selectedTarget={selectedTarget}
        onSelect={setSelectedTarget}
        onServerInvalidated={setSelectedServerID}
        onLeave={leaveServer}
        onDeleteServer={deleteServer}
      />

      {/* Main content area */}
      <MessagePane target={selectedTarget} />

      {/* Member list (only in server view) */}
      {selectedServerID && (
        <MemberList serverID={selectedServerID} isCreator={isCreator} />
      )}

      {/* Floating user panel anchored to bottom of channel sidebar */}
      {/* (rendered inside ChannelSidebar) */}
      {/* User panel at bottom-left */}
      <UserPanel user={user} onLogout={logout} />
    </div>
  )
}

function UserPanel({ user, onLogout }) {
  return (
    <div
      style={{
        position: 'fixed',
        bottom: 0,
        left: 72,
        width: 240,
        background: 'var(--bg-primary)',
        borderTop: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 12px',
        zIndex: 10,
      }}
    >
      <Avatar name={user?.email ?? '?'} size={32} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-white)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {user?.email}
        </div>
      </div>
      <button
        className="logout-btn"
        title="Log out"
        onClick={onLogout}
        style={{ fontSize: 16 }}
      >
        ⏏
      </button>
    </div>
  )
}
