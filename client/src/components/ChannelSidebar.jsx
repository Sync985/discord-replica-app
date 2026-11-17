import { useEffect, useState } from 'react'
import { FolderUp, Plus, Settings, Trash2, Users, Volume2, X } from 'lucide-react'
import { channelApi, serverApi, userApi } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import Modal from './Modal.jsx'
import Avatar from './Avatar.jsx'
import VoicePresence from './VoicePresence.jsx'

export default function ChannelSidebar({
  serverID,
  serverName,
  isCreator,
  selectedTarget,
  onSelect,
  onServerInvalidated,
  onLeave,
  onDeleteServer,
  onOpenSettings,
  dmNames: parentDmNames,
  onUpdateDmName,
}) {
  const { user, socket, presence } = useAuth()
  const [channels, setChannels]             = useState([])
  const [conversations, setConversations]   = useState([])
  const [localDmNames, setLocalDmNames]     = useState({})
  const dmNames = parentDmNames || localDmNames
  const [showCreateCh, setShowCreateCh]     = useState(false)
  const [showNewDM, setShowNewDM]           = useState(false)
  const [chForm, setChForm]                 = useState({ channelName: '', channelType: 'text' })
  const [dmEmail, setDmEmail]               = useState('')
  const [error, setError]                   = useState('')

  async function loadChannels() {
    try { setChannels(await channelApi.listForServer(serverID)) }
    catch { setChannels([]) }
  }

  async function loadConversations() {
    try { setConversations(await channelApi.listConversations()) }
    catch { setConversations([]) }
  }

  // Resolve display names for DM participants
  useEffect(() => {
    if (serverID || conversations.length === 0) return
    const emailsToResolve = new Set()
    conversations.forEach(conv => {
      const otherEmail = conv.participantEmails?.find(e => e !== user?.email) ?? null
      if (otherEmail && !dmNames[otherEmail]) {
        emailsToResolve.add(otherEmail)
      }
    })
    if (emailsToResolve.size === 0) return

    Promise.all(
      [...emailsToResolve].map(email => {
        const stored = localStorage.getItem(`custom_dm_nick_${email}`)
        if (stored) return Promise.resolve({ email, name: stored })
        return userApi.getProfile(email)
          .then(profile => ({ email, name: profile.discordName || profile.fullName || email }))
          .catch(() => ({ email, name: email }))
      })
    ).then(results => {
      setLocalDmNames(prev => {
        const next = { ...prev }
        results.forEach(({ email, name }) => { next[email] = name })
        return next
      })
      if (onUpdateDmName) {
        results.forEach(({ email, name }) => { onUpdateDmName(email, name) })
      }
    })
  }, [conversations, serverID, user?.email])

  useEffect(() => {
    if (!serverID) { loadConversations(); return }
    loadChannels()
  }, [serverID])

  useEffect(() => {
    if (!socket || !serverID) return
    const room = { type: 'server', id: serverID }
    const refreshChannels = () => {
      channelApi.listForServer(serverID).then(setChannels).catch(() => setChannels([]))
    }
    const joinServerRoom = () => {
      socket.emit('room:join', room, response => {
        if (!response?.ok) {
          console.error('Unable to join Socket.IO server room:', response?.error)
          return
        }
        refreshChannels()
      })
    }
    const handleChannelEvent = event => {
      if (event.serverID !== serverID) return
      if (event.eventType === 'channel.created' && event.channel) {
        setChannels(previous => previous.some(channel => channel.channelID === event.channel.channelID)
          ? previous
          : [...previous, event.channel])
      } else if (event.eventType === 'channel.deleted') {
        setChannels(previous => previous.filter(channel => channel.channelID !== event.channelID))
        if (selectedTarget?.id === event.channelID) onSelect(null)
      }
    }
    const handleServerEvent = event => {
      if (event.serverID !== serverID) return
      if (
        event.eventType === 'server.deleted' ||
        (event.eventType === 'server.member-left' && event.targetEmail === user?.email)
      ) {
        onServerInvalidated(null)
      }
    }
    socket.on('connect', joinServerRoom)
    socket.on('channel:event', handleChannelEvent)
    socket.on('server:event', handleServerEvent)
    if (socket.connected) joinServerRoom()
    return () => {
      socket.off('connect', joinServerRoom)
      socket.off('channel:event', handleChannelEvent)
      socket.off('server:event', handleServerEvent)
      if (socket.connected) socket.emit('room:leave', room)
    }
  }, [socket, serverID, selectedTarget?.id, onSelect, onServerInvalidated, user?.email])

  // If in DM mode (no server selected), poll conversations
  useEffect(() => {
    if (serverID) return
    const id = setInterval(loadConversations, 4000)
    return () => clearInterval(id)
  }, [serverID])

  async function createChannel() {
    try {
      setError('')
      const ch = await channelApi.create({ ...chForm, serverID })
      setChannels(prev => prev.some(channel => channel.channelID === ch.channelID)
        ? prev
        : [...prev, ch])
      setShowCreateCh(false)
      setChForm({ channelName: '', channelType: 'text' })
    } catch (err) { setError(err.message) }
  }

  async function updateServerName() {
    const trimmed = serverNameInput.trim()
    if (!trimmed) return
    try {
      setError('')
      await serverApi.update(serverID, { serverName: trimmed })
      setShowEditServer(false)
    } catch (err) { setError(err.message) }
  }

  async function updateMyNickname() {
    const trimmed = nickInput.trim()
    if (!trimmed) return
    try {
      setError('')
      await serverApi.updateMemberNickname(serverID, user.email, trimmed)
      setShowEditNick(false)
    } catch (err) { setError(err.message) }
  }

  async function deleteChannel(channel) {
    if (!confirm(`Delete #${channel.channelName}? This cannot be undone.`)) return
    try {
      await channelApi.delete(channel.channelID)
    } catch (err) {
      alert(err.message)
    }
  }

  async function startDM() {
    const email = dmEmail.trim().toLowerCase()
    if (!email) return
    setError('')
    try {
      const conv = await channelApi.createConversation([user.email, email])
      await loadConversations()
      setShowNewDM(false)
      setDmEmail('')
      // Resolve the name for the new DM participant
      let displayName = email
      try {
        const profile = await userApi.getProfile(email)
        displayName = profile.discordName || profile.fullName || email
        setDmNames(prev => ({ ...prev, [email]: displayName }))
      } catch { /* use email as fallback */ }
      onSelect({ type: 'dm', id: conv._id, name: displayName })
    } catch (err) { setError(err.message) }
  }

  // DM mode
  if (!serverID) {
    return (
      <div className="channel-sidebar">
        <div className="sidebar-header">
          <span className="server-name">Direct Messages</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {onOpenSettings && (
              <button
                className="icon-btn"
                title="Direct Message Settings Console"
                aria-label="Direct Message Settings Console"
                onClick={() => onOpenSettings('dm', 'dm-nickname')}
              >
                <Settings aria-hidden="true" size={18} />
              </button>
            )}
            <button className="icon-btn" title="New DM" aria-label="New DM" onClick={() => setShowNewDM(true)}>
              <Plus aria-hidden="true" size={18} />
            </button>
          </div>
        </div>
        <div className="sidebar-content">
          <div className="sidebar-section-label"><span>Conversations</span></div>
          {conversations.map(conv => {
            const otherEmail = conv.participantEmails?.find(e => e !== user?.email) ?? conv._id
            const displayName = dmNames[otherEmail] || otherEmail
            const isActive = selectedTarget?.id === conv._id
            return (
              <div
                key={conv._id}
                className={`dm-item ${isActive ? 'active' : ''}`}
                onClick={() => onSelect({ type: 'dm', id: conv._id, name: displayName })}
              >
                <Avatar name={otherEmail} size={28} status={presence[otherEmail] ?? 'offline'} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {displayName}
                </span>
              </div>
            )
          })}
          {conversations.length === 0 && (
            <div style={{ padding: '16px', fontSize: 13, color: 'var(--text-muted)' }}>
              No conversations yet. Use New DM to start a conversation.
            </div>
          )}

          <div style={{ height: 16 }} />
          <div className="sidebar-section-label"><span>Management Console</span></div>
          {onOpenSettings && (
            <>
              <div
                className="channel-item"
                onClick={() => onOpenSettings('dm', 'folder-upload')}
              >
                <span className="ch-prefix">
                  <FolderUp aria-hidden="true" size={18} />
                </span>
                <span>Folder Upload Manager</span>
              </div>
              <div
                className="channel-item"
                onClick={() => onOpenSettings('dm', 'dm-nickname')}
              >
                <span className="ch-prefix">
                  <Settings aria-hidden="true" size={18} />
                </span>
                <span>Contact Nicknames Console</span>
              </div>
            </>
          )}
        </div>

        {showNewDM && (
          <Modal title="Open a Direct Message" onClose={() => { setShowNewDM(false); setError('') }}>
            {error && <div className="error-msg">{error}</div>}
            <label>User Email</label>
            <input
              value={dmEmail}
              onChange={e => setDmEmail(e.target.value)}
              placeholder="friend@example.com"
              onKeyDown={e => e.key === 'Enter' && startDM()}
              autoFocus
            />
            <div className="modal-actions">
              <button className="btn-ghost" onClick={() => { setShowNewDM(false); setError('') }}>Cancel</button>
              <button className="btn-confirm" onClick={startDM}>Open DM</button>
            </div>
          </Modal>
        )}
      </div>
    )
  }

  // Server channel mode
  return (
    <div className="channel-sidebar">
      <div className="sidebar-header">
        <span className="server-name">{serverName}</span>
        {onOpenSettings && (
          <button
            className="icon-btn"
            title="Server Settings Console"
            aria-label="Server Settings Console"
            onClick={() => onOpenSettings('server', 'server-name')}
          >
            <Settings aria-hidden="true" size={18} />
          </button>
        )}
      </div>
      <div className="sidebar-content">
        <div className="sidebar-section-label">
          <span>Channels</span>
          {isCreator && (
            <button title="Add channel" aria-label="Add channel" onClick={() => setShowCreateCh(true)}>
              <Plus aria-hidden="true" size={16} />
            </button>
          )}
        </div>
        {channels.map(ch => {
          const isActive = selectedTarget?.id === ch.channelID
          return (
            <div key={ch.channelID}>
              <div
                className={`channel-item ${isActive ? 'active' : ''}`}
                onClick={() => onSelect(ch.channelType === 'voice'
                  ? {
                      type: 'voice',
                      roomType: 'channel',
                      id: ch.channelID,
                      name: ch.channelName,
                      serverID,
                    }
                  : { type: 'channel', id: ch.channelID, name: ch.channelName })}
              >
                <span className="ch-prefix">
                  {ch.channelType === 'voice' ? <Volume2 aria-hidden="true" size={18} /> : '#'}
                </span>
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {ch.channelName}
                </span>
                {isCreator && (
                  <button
                    type="button"
                    title={`Delete ${ch.channelName}`}
                    aria-label={`Delete ${ch.channelName}`}
                    onClick={event => {
                      event.stopPropagation()
                      deleteChannel(ch)
                    }}
                    style={{ color: 'var(--danger)', padding: '0 4px' }}
                  >
                    <Trash2 aria-hidden="true" size={16} />
                  </button>
                )}
              </div>
              {ch.channelType === 'voice' && (
                <VoicePresence channelID={ch.channelID} roomType="channel" />
              )}
            </div>
          )
        })}
        {channels.length === 0 && (
          <div style={{ padding: '8px 16px', fontSize: 13, color: 'var(--text-muted)' }}>
            {isCreator ? 'Create your first channel →' : 'No channels yet.'}
          </div>
        )}

        <div style={{ height: 16 }} />
        <div className="sidebar-section-label"><span>Server Management</span></div>
        {onOpenSettings && (
          <>
            <div
              className="channel-item"
              onClick={() => onOpenSettings('server', 'server-name')}
            >
              <span className="ch-prefix">
                <Settings aria-hidden="true" size={18} />
              </span>
              <span>Server Settings Console</span>
            </div>
            <div
              className="channel-item"
              onClick={() => onOpenSettings('server', 'folder-upload')}
            >
              <span className="ch-prefix">
                <FolderUp aria-hidden="true" size={18} />
              </span>
              <span>Folder Upload Manager</span>
            </div>
            <div
              className="channel-item"
              onClick={() => onOpenSettings('server', 'members-nickname')}
            >
              <span className="ch-prefix">
                <Users aria-hidden="true" size={18} />
              </span>
              <span>Members & Nicknames</span>
            </div>
          </>
        )}
        <div className="channel-item" onClick={onLeave}>
          <span className="ch-prefix" style={{ color: 'var(--danger)' }}>
            <X aria-hidden="true" size={18} />
          </span>
          <span style={{ color: 'var(--danger)' }}>Leave Server</span>
        </div>
        {isCreator && (
          <div className="channel-item" onClick={onDeleteServer}>
            <span className="ch-prefix" style={{ color: 'var(--danger)' }}>
              <Trash2 aria-hidden="true" size={18} />
            </span>
            <span style={{ color: 'var(--danger)' }}>Delete Server</span>
          </div>
        )}
      </div>

      {showCreateCh && (
        <Modal title="Create Channel" onClose={() => { setShowCreateCh(false); setError('') }}>
          {error && <div className="error-msg">{error}</div>}
          <label>Channel Name</label>
          <input
            value={chForm.channelName}
            onChange={e => setChForm(f => ({ ...f, channelName: e.target.value }))}
            placeholder="general"
            autoFocus
          />
          <label>Channel Type</label>
          <select
            value={chForm.channelType}
            onChange={e => setChForm(f => ({ ...f, channelType: e.target.value }))}
          >
            <option value="text">Text</option>
            <option value="voice">Voice chat</option>
          </select>
          <div className="modal-actions">
            <button className="btn-ghost" onClick={() => { setShowCreateCh(false); setError('') }}>Cancel</button>
            <button className="btn-confirm" onClick={createChannel}>Create</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
