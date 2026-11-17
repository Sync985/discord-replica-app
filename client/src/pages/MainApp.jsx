import { useCallback, useEffect, useState, useRef } from 'react'
import { LogOut } from 'lucide-react'
import { useAuth } from '../AuthContext.jsx'
import { channelApi, friendApi, serverApi, userApi } from '../api.js'
import ServerRail from '../components/ServerRail.jsx'
import ChannelSidebar from '../components/ChannelSidebar.jsx'
import MessagePane from '../components/MessagePane.jsx'
import MemberList from '../components/MemberList.jsx'
import Avatar from '../components/Avatar.jsx'
import VoiceCall from '../components/VoiceCall.jsx'
import SettingConsole from '../components/SettingConsole.jsx'
import FriendsView from '../components/FriendsView.jsx'

export default function MainApp() {
  const { user, logout, presence, socket } = useAuth()

  // null = DM mode, string = server ID
  const [selectedServerID, setSelectedServerID] = useState(null)
  const [serverInfo, setServerInfo]             = useState(null)
  const [selectedTarget, setSelectedTarget]     = useState({ type: 'friends', name: 'Friends' })
  const [isCreator, setIsCreator]               = useState(false)
  const [voiceTarget, setVoiceTarget]           = useState(null)
  const [pendingFriendsCount, setPendingFriendsCount] = useState(0)

  // Setting Console state
  const [settingsConsole, setSettingsConsole] = useState({
    isOpen: false,
    context: 'server', // 'server' | 'dm'
    tab: 'folder-upload',
  })
  const [stagedAttachments, setStagedAttachments] = useState([])
  const [dmNames, setDmNames] = useState({})

  const selectedTargetRef = useRef(selectedTarget)
  selectedTargetRef.current = selectedTarget

  // Load pending friend requests count
  const loadPendingFriends = useCallback(async () => {
    try {
      const data = await friendApi.list()
      setPendingFriendsCount(data.pendingIncoming?.length || 0)
    } catch {
      setPendingFriendsCount(0)
    }
  }, [])

  useEffect(() => {
    loadPendingFriends()
  }, [loadPendingFriends])

  useEffect(() => {
    if (!socket) return
    const onFriendEvent = () => {
      loadPendingFriends()
    }
    socket.on('friend:event', onFriendEvent)
    return () => socket.off('friend:event', onFriendEvent)
  }, [socket, loadPendingFriends])

  const updateDmName = useCallback((email, name) => {
    setDmNames(prev => ({ ...prev, [email]: name }))
    try {
      localStorage.setItem(`custom_dm_nick_${email}`, name)
    } catch {}
  }, [])

  const openSettings = useCallback((context, tab) => {
    const resolvedContext = context || (selectedServerID ? 'server' : 'dm')
    const resolvedTab = tab || (resolvedContext === 'server' ? 'server-name' : 'folder-upload')
    setSettingsConsole({
      isOpen: true,
      context: resolvedContext,
      tab: resolvedTab,
    })
  }, [selectedServerID])

  const handleStageAttachments = useCallback((files) => {
    setStagedAttachments(files)
  }, [])

  // Close / cleanup a draft DM session if no message was sent
  const cleanupDraftSessionIfNeeded = useCallback(async (prevTarget, nextTarget) => {
    if (prevTarget?.type === 'dm' && prevTarget?.isDraft && prevTarget.id !== nextTarget?.id) {
      try {
        await channelApi.deleteConversation(prevTarget.id)
      } catch {}
    }
  }, [])

  const selectTarget = useCallback((target) => {
    const prev = selectedTargetRef.current
    cleanupDraftSessionIfNeeded(prev, target)

    setSelectedTarget(target)
    if (target?.type === 'voice') {
      setVoiceTarget({
        type: target.roomType,
        id: target.id,
        name: target.name,
        serverID: target.serverID,
      })
    }
  }, [cleanupDraftSessionIfNeeded])

  // Open DM with a user (checks if saved or opens a draft session)
  const openDM = useCallback(async (targetEmail) => {
    const email = (targetEmail || '').trim().toLowerCase()
    if (!email) return

    try {
      const convs = await channelApi.listConversations()
      const existing = convs.find(c => c.participantEmails?.includes(email))

      let displayName = email
      try {
        const stored = localStorage.getItem(`custom_dm_nick_${email}`)
        if (stored) {
          displayName = stored
        } else {
          const profile = await userApi.getProfile(email)
          displayName = profile.discordName || profile.fullName || email
        }
      } catch {}

      if (existing) {
        selectTarget({
          type: 'dm',
          id: existing._id,
          name: displayName,
          participantEmail: email,
          isDraft: false,
        })
      } else {
        const conv = await channelApi.createConversation([user?.email, email])
        selectTarget({
          type: 'dm',
          id: conv._id,
          name: displayName,
          participantEmail: email,
          isDraft: true,
        })
      }
    } catch (err) {
      alert(err.message || 'Failed to open direct message.')
    }
  }, [user?.email, selectTarget])

  const closeDM = useCallback(async (convID) => {
    if (selectedTargetRef.current?.id === convID) {
      setSelectedTarget({ type: 'friends', name: 'Friends' })
    }
    try {
      await channelApi.deleteConversation(convID)
    } catch {}
  }, [])

  const startVoiceCall = useCallback(target => {
    setVoiceTarget({ type: target.type, id: target.id, name: target.name })
  }, [])

  // When server changes, fetch info + membership
  useEffect(() => {
    if (!selectedServerID) {
      setServerInfo(null)
      setIsCreator(false)
      setSelectedTarget({ type: 'friends', name: 'Friends' })
      return
    }
    setSelectedTarget(null)
    serverApi.get(selectedServerID).then(setServerInfo).catch(() => {})
    serverApi.listMembers(selectedServerID).then(members => {
      const me = members.find(m => m.email === user?.email)
      setIsCreator(me?.isCreator ?? false)
    }).catch(() => {})
  }, [selectedServerID, user?.email])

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
        onSelectDM={() => {
          setSelectedServerID(null)
          setSelectedTarget({ type: 'friends', name: 'Friends' })
        }}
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
        onOpenSettings={openSettings}
        dmNames={dmNames}
        onUpdateDmName={updateDmName}
        onOpenDM={openDM}
        onCloseDM={closeDM}
        pendingFriendsCount={pendingFriendsCount}
      />

      {/* Main content area */}
      {!selectedServerID && selectedTarget?.type === 'friends' ? (
        <FriendsView onOpenDM={openDM} />
      ) : (
        <MessagePane
          target={selectedTarget}
          onStartVoice={startVoiceCall}
          activeVoiceTarget={voiceTarget}
          serverID={selectedServerID}
          onOpenSettings={openSettings}
          stagedAttachments={stagedAttachments}
          onClearStagedAttachments={() => setStagedAttachments([])}
          dmNames={dmNames}
          onMessageSent={() => {
            if (selectedTarget) {
              selectedTarget.isDraft = false
            }
          }}
        />
      )}

      {voiceTarget && (
        <VoiceCall
          key={`${voiceTarget.type}:${voiceTarget.id}`}
          target={voiceTarget}
          onClose={() => setVoiceTarget(null)}
        />
      )}

      {/* Member list (only in server view) */}
      {selectedServerID && (
        <MemberList
          serverID={selectedServerID}
          isCreator={isCreator}
          onOpenSettings={openSettings}
        />
      )}

      {/* Floating user panel anchored to bottom of channel sidebar */}
      <UserPanel user={user} status={presence[user?.email] ?? 'offline'} onLogout={logout} />

      {/* Management Settings Console */}
      <SettingConsole
        isOpen={settingsConsole.isOpen}
        context={settingsConsole.context}
        initialTab={settingsConsole.tab}
        onClose={() => setSettingsConsole(prev => ({ ...prev, isOpen: false }))}
        serverID={selectedServerID}
        serverName={serverInfo?.serverName ?? ''}
        isCreator={isCreator}
        selectedTarget={selectedTarget}
        onServerNameUpdated={newName => {
          setServerInfo(prev => prev ? { ...prev, serverName: newName } : prev)
        }}
        onStageAttachments={handleStageAttachments}
        dmNames={dmNames}
        onUpdateDmName={updateDmName}
      />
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
