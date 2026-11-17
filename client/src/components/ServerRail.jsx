import { useEffect, useState } from 'react'
import { MessageCircle, Plus, Search } from 'lucide-react'
import { serverApi } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import Avatar from './Avatar.jsx'
import Modal from './Modal.jsx'
import { avatarColor, initials } from '../utils.js'

export default function ServerRail({ selectedServerID, onSelectServer, onSelectDM }) {
  const { user, socket } = useAuth()
  const [servers, setServers]         = useState([])
  const [showCreate, setShowCreate]   = useState(false)
  const [showJoin, setShowJoin]       = useState(false)
  const [serverName, setServerName]   = useState('')
  const [joinName, setJoinName]       = useState('')
  const [joinResults, setJoinResults] = useState(null)
  const [isSearching, setIsSearching] = useState(false)
  const [error, setError]             = useState('')

  async function loadServers() {
    try {
      const all = await serverApi.list()
      setServers(all)
    } catch { setServers([]) }
  }

  useEffect(() => { loadServers() }, [])

  useEffect(() => {
    if (!socket) return
    const refreshServers = () => { void loadServers() }
    socket.on('server:event', refreshServers)
    return () => socket.off('server:event', refreshServers)
  }, [socket])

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

  async function searchServers() {
    const name = joinName.trim()
    if (!name) return
    setError('')
    setJoinResults(null)
    setIsSearching(true)
    try {
      setJoinResults(await serverApi.search(name))
    } catch (err) {
      setError(err.message)
    } finally {
      setIsSearching(false)
    }
  }

  async function joinServer(serverID) {
    setError('')
    try {
      await serverApi.join(serverID)
      await loadServers()
      setShowJoin(false)
      setJoinName('')
      setJoinResults(null)
      onSelectServer(serverID)
    } catch (err) { setError(err.message) }
  }

  return (
    <div className="server-rail">
      {/* DM button */}
      <div className={`server-icon-wrapper ${selectedServerID === null ? 'active' : ''}`}>
        <div
          className={`tooltip-wrapper dm-icon ${selectedServerID === null ? 'active' : ''}`}
          onClick={onSelectDM}
        >
          <MessageCircle aria-hidden="true" size={22} />
          <span className="tooltip">Direct Messages</span>
        </div>
      </div>

      <div className="rail-divider" />

      {/* Server icons */}
      {servers.map(s => (
        <div key={s.serverID} className={`server-icon-wrapper ${selectedServerID === s.serverID ? 'active' : ''}`}>
          <div
            className={`tooltip-wrapper server-icon ${selectedServerID === s.serverID ? 'active' : ''}`}
            onClick={() => onSelectServer(s.serverID)}
          >
            {initials(s.serverName)}
            <span className="tooltip">{s.serverName}</span>
          </div>
        </div>
      ))}

      <div className="rail-divider" />

      {/* Add server */}
      <div className="server-icon-wrapper">
        <div className="tooltip-wrapper add-server-btn" onClick={() => setShowCreate(true)}>
          <Plus aria-hidden="true" size={22} />
          <span className="tooltip">Create a Server</span>
        </div>
      </div>

      {/* Join server */}
      <div className="server-icon-wrapper">
        <div className="tooltip-wrapper add-server-btn" onClick={() => setShowJoin(true)}>
          <Search aria-hidden="true" size={20} />
          <span className="tooltip">Join a Server</span>
        </div>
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
        <Modal title="Join a Server" desc="Search by server name, then choose a match to join." onClose={() => { setShowJoin(false); setError(''); setJoinResults(null) }}>
          {error && <div className="error-msg">{error}</div>}
          <label>Server Name</label>
          <input
            value={joinName}
            onChange={e => { setJoinName(e.target.value); setJoinResults(null) }}
            placeholder="Search server names"
            onKeyDown={e => e.key === 'Enter' && searchServers()}
            autoFocus
          />
          <div className="modal-actions">
            <button className="btn-ghost" onClick={() => { setShowJoin(false); setError(''); setJoinResults(null) }}>Cancel</button>
            <button className="btn-confirm" onClick={searchServers} disabled={isSearching || !joinName.trim()}>
              {isSearching ? 'Searching...' : 'Search'}
            </button>
          </div>
          {joinResults && (
            <div className="server-search-results">
              {joinResults.length ? joinResults.map(server => {
                const isJoined = servers.some(joinedServer => joinedServer.serverID === server.serverID)
                return (
                  <div className="server-search-result" key={server.serverID}>
                    <Avatar name={server.serverName} size={36} />
                    <span>{server.serverName}</span>
                    <button
                      className="btn-confirm"
                      onClick={() => joinServer(server.serverID)}
                      disabled={isJoined}
                    >
                      {isJoined ? 'Joined' : 'Join'}
                    </button>
                  </div>
                )
              }) : <p className="server-search-empty">No servers found with that name.</p>}
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
