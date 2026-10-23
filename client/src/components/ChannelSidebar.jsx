import { useEffect, useState } from 'react'
import { channelApi } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import Modal from './Modal.jsx'
import Avatar from './Avatar.jsx'

export default function ChannelSidebar({
  serverID,
  serverName,
  isCreator,
  selectedTarget,
  onSelect,
  onLeave,
  onDeleteServer,
}) {
  const { user } = useAuth()
  const [channels, setChannels]             = useState([])
  const [conversations, setConversations]   = useState([])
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

  useEffect(() => {
    if (!serverID) { loadConversations(); return }
    loadChannels()
  }, [serverID])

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
      setChannels(prev => [...prev, ch])
      setShowCreateCh(false)
      setChForm({ channelName: '', channelType: 'text' })
    } catch (err) { setError(err.message) }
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
      onSelect({ type: 'dm', id: conv._id, name: email })
    } catch (err) { setError(err.message) }
  }

  // DM mode
  if (!serverID) {
    return (
      <div className="channel-sidebar">
        <div className="sidebar-header">
          <span className="server-name">Direct Messages</span>
          <button className="icon-btn" title="New DM" onClick={() => setShowNewDM(true)}>+</button>
        </div>
        <div className="sidebar-content">
          {conversations.map(conv => {
            const otherEmail = conv.participantEmails?.find(e => e !== user?.email) ?? conv._id
            const isActive = selectedTarget?.id === conv._id
            return (
              <div
                key={conv._id}
                className={`dm-item ${isActive ? 'active' : ''}`}
                onClick={() => onSelect({ type: 'dm', id: conv._id, name: otherEmail })}
              >
                <Avatar name={otherEmail} size={28} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {otherEmail}
                </span>
              </div>
            )
          })}
          {conversations.length === 0 && (
            <div style={{ padding: '16px', fontSize: 13, color: 'var(--text-muted)' }}>
              No conversations yet. Start one with +
            </div>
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
      </div>
      <div className="sidebar-content">
        <div className="sidebar-section-label">
          <span>Channels</span>
          {isCreator && (
            <button title="Add channel" onClick={() => setShowCreateCh(true)}>+</button>
          )}
        </div>
        {channels.map(ch => {
          const isActive = selectedTarget?.id === ch.channelID
          return (
            <div
              key={ch.channelID}
              className={`channel-item ${isActive ? 'active' : ''}`}
              onClick={() => onSelect({ type: 'channel', id: ch.channelID, name: ch.channelName })}
            >
              <span className="ch-prefix">#</span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {ch.channelName}
              </span>
            </div>
          )
        })}
        {channels.length === 0 && (
          <div style={{ padding: '8px 16px', fontSize: 13, color: 'var(--text-muted)' }}>
            {isCreator ? 'Create your first channel →' : 'No channels yet.'}
          </div>
        )}

        <div style={{ height: 16 }} />
        <div className="sidebar-section-label"><span>Server</span></div>
        <div className="channel-item" onClick={onLeave}>
          <span className="ch-prefix" style={{ color: 'var(--danger)' }}>✕</span>
          <span style={{ color: 'var(--danger)' }}>Leave Server</span>
        </div>
        {isCreator && (
          <div className="channel-item" onClick={onDeleteServer}>
            <span className="ch-prefix" style={{ color: 'var(--danger)' }}>🗑</span>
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
            <option value="voice">Voice</option>
            <option value="announcement">Announcement</option>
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
