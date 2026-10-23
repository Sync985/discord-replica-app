import { useEffect, useState } from 'react'
import { serverApi } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import Avatar from './Avatar.jsx'
import Modal from './Modal.jsx'
import { avatarColor, initials } from '../utils.js'

export default function ServerRail({ selectedServerID, onSelectServer, onSelectDM }) {
  const { user } = useAuth()
  const [servers, setServers]         = useState([])
  const [showCreate, setShowCreate]   = useState(false)
  const [showJoin, setShowJoin]       = useState(false)
  const [serverName, setServerName]   = useState('')
  const [joinID, setJoinID]           = useState('')
  const [error, setError]             = useState('')

  async function loadServers() {
    try {
      const all = await serverApi.list()
      setServers(all)
    } catch { setServers([]) }
  }

  useEffect(() => { loadServers() }, [])

  async function createServer() {
    const name = serverName.trim()
    if (!name) return
    setError('')
    try {
      const s = await serverApi.create({ serverName: name })
      // Auto join as creator (already joined via create)
      await loadServers()
      setShowCreate(false)
      setServerName('')
      onSelectServer(s.serverID)
    } catch (err) { setError(err.message) }
  }

  async function joinServer() {
    const id = joinID.trim()
    if (!id) return
    setError('')
    try {
      await serverApi.join(id)
      await loadServers()
      setShowJoin(false)
      setJoinID('')
      onSelectServer(id)
    } catch (err) { setError(err.message) }
  }

  return (
    <div className="server-rail">
      {/* DM button */}
      <div
        className={`tooltip-wrapper dm-icon ${selectedServerID === null ? 'active' : ''}`}
        onClick={onSelectDM}
      >
        💬
        <span className="tooltip">Direct Messages</span>
      </div>

      <div className="rail-divider" />

      {/* Server icons */}
      {servers.map(s => (
        <div
          key={s.serverID}
          className={`tooltip-wrapper server-icon ${selectedServerID === s.serverID ? 'active' : ''}`}
          onClick={() => onSelectServer(s.serverID)}
        >
          {initials(s.serverName)}
          <span className="tooltip">{s.serverName}</span>
        </div>
      ))}

      <div className="rail-divider" />

      {/* Add server */}
      <div className="tooltip-wrapper add-server-btn" onClick={() => setShowCreate(true)}>
        +
        <span className="tooltip">Create a Server</span>
      </div>

      {/* Join server */}
      <div className="tooltip-wrapper add-server-btn" style={{ fontSize: 18 }} onClick={() => setShowJoin(true)}>
        🔍
        <span className="tooltip">Join a Server</span>
      </div>

      {/* Create Server Modal */}
      {showCreate && (
        <Modal title="Create Your Server" desc="Give your server a name to get started." onClose={() => { setShowCreate(false); setError('') }}>
          {error && <div className="error-msg">{error}</div>}
          <label>Server Name</label>
          <input
            value={serverName}
            onChange={e => setServerName(e.target.value)}
            placeholder="My Awesome Server"
            onKeyDown={e => e.key === 'Enter' && createServer()}
            autoFocus
          />
          <div className="modal-actions">
            <button className="btn-ghost" onClick={() => { setShowCreate(false); setError('') }}>Cancel</button>
            <button className="btn-confirm" onClick={createServer}>Create</button>
          </div>
        </Modal>
      )}

      {/* Join Server Modal */}
      {showJoin && (
        <Modal title="Join a Server" desc="Enter a server ID to join an existing server." onClose={() => { setShowJoin(false); setError('') }}>
          {error && <div className="error-msg">{error}</div>}
          <label>Server ID</label>
          <input
            value={joinID}
            onChange={e => setJoinID(e.target.value)}
            placeholder="cm1abc123..."
            onKeyDown={e => e.key === 'Enter' && joinServer()}
            autoFocus
          />
          <div className="modal-actions">
            <button className="btn-ghost" onClick={() => { setShowJoin(false); setError('') }}>Cancel</button>
            <button className="btn-confirm" onClick={joinServer}>Join</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
