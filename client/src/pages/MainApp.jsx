import { useCallback, useEffect, useState } from 'react'
import { LogOut } from 'lucide-react'
import { useAuth } from '../AuthContext.jsx'
import { serverApi } from '../api.js'
import ServerRail from '../components/ServerRail.jsx'
import ChannelSidebar from '../components/ChannelSidebar.jsx'
import MessagePane from '../components/MessagePane.jsx'
import MemberList from '../components/MemberList.jsx'
import Avatar from '../components/Avatar.jsx'
import VoiceCall from '../components/VoiceCall.jsx'

export default function MainApp() {
  const { user, logout, presence, socket } = useAuth()

  // null = DM mode, string = server ID
  const [selectedServerID, setSelectedServerID] = useState(null)
  const [serverInfo, setServerInfo]             = useState(null)
  const [selectedTarget, setSelectedTarget]     = useState(null)
  const [isCreator, setIsCreator]               = useState(false)
  const [voiceTarget, setVoiceTarget]           = useState(null)

  const selectTarget = useCallback(target => {
    setSelectedTarget(target)
    if (target?.type === 'voice') {
      setVoiceTarget({
        type: target.roomType,
        id: target.id,
        name: target.name,
        serverID: target.serverID,
      })
    }
  }, [])

  const startVoiceCall = useCallback(target => {
    setVoiceTarget({ type: target.type, id: target.id, name: target.name })
  }, [])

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

  // Listen for server update events
  useEffect(() => {
    if (!socket || !selectedServerID) return
    const onServerEvent = event => {
      if (event?.serverID === selectedServerID && event?.eventType === 'server.updated') {
        serverApi.get(selectedServerID).then(setServerInfo).catch(() => {})
      }
    }
    socket.on('server:event', onServerEvent)
    return () => socket.off('server:event', onServerEvent)
  }, [socket, selectedServerID])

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
        onSelect={selectTarget}
        onServerInvalidated={setSelectedServerID}
        onLeave={leaveServer}
        onDeleteServer={deleteServer}
      />

      {/* Main content area */}
      <MessagePane
        target={selectedTarget}
        onStartVoice={startVoiceCall}
        activeVoiceTarget={voiceTarget}
        serverID={selectedServerID}
      />
      {voiceTarget && (
        <VoiceCall
          key={`${voiceTarget.type}:${voiceTarget.id}`}
          target={voiceTarget}
          onClose={() => setVoiceTarget(null)}
        />
      )}

      {/* Member list (only in server view) */}
      {selectedServerID && (
        <MemberList serverID={selectedServerID} isCreator={isCreator} />
      )}

      {/* Floating user panel anchored to bottom of channel sidebar */}
      {/* (rendered inside ChannelSidebar) */}
      {/* User panel at bottom-left */}
      <UserPanel user={user} status={presence[user?.email] ?? 'offline'} onLogout={logout} />
    </div>
  )
}

function UserPanel({ user, status, onLogout }) {
  const displayName = user?.discordName || user?.fullName || user?.email || '?'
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
      <Avatar name={user?.email ?? '?'} size={32} status={status} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-white)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {displayName}
        </div>
      </div>
      <button
        className="logout-btn"
        title="Log out"
        aria-label="Log out"
        onClick={onLogout}
      >
        <LogOut aria-hidden="true" size={18} />
      </button>
    </div>
  )
}
