import { useEffect, useState, useMemo } from 'react'
import {
  Check,
  Clock,
  Loader2,
  Mail,
  Menu,
  MessageCircle,
  Search,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react'
import { friendApi, userApi } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import Avatar from './Avatar.jsx'

export default function FriendsView({ onOpenDM, onOpenNavigation }) {
  const { user, presence, socket } = useAuth()
  const [activeTab, setActiveTab] = useState('online') // 'online' | 'all' | 'pending' | 'add'
  const [friendsData, setFriendsData] = useState({
    friends: [],
    pendingIncoming: [],
    pendingOutgoing: [],
  })
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [addEmail, setAddEmail] = useState('')
  const [sendingRequest, setSendingRequest] = useState(false)
  const [feedback, setFeedback] = useState({ type: '', message: '' })
  const [allUsers, setAllUsers] = useState([])
  const [loadingUsers, setLoadingUsers] = useState(false)

  const loadFriends = async () => {
    try {
      const data = await friendApi.list()
      setFriendsData({
        friends: data.friends || [],
        pendingIncoming: data.pendingIncoming || [],
        pendingOutgoing: data.pendingOutgoing || [],
      })
    } catch (err) {
      console.error('Failed to load friends:', err)
    } finally {
      setLoading(false)
    }
  }

  const loadAllUsers = async () => {
    setLoadingUsers(true)
    try {
      const list = await userApi.list()
      setAllUsers(Array.isArray(list) ? list.filter(u => u.email !== user?.email) : [])
    } catch {
      setAllUsers([])
    } finally {
      setLoadingUsers(false)
    }
  }

  useEffect(() => {
    loadFriends()
  }, [])

  useEffect(() => {
    if (activeTab === 'add') {
      loadAllUsers()
    }
  }, [activeTab])

  // Real-time friend events via Socket.IO
  useEffect(() => {
    if (!socket) return
    const handleFriendEvent = () => {
      loadFriends()
    }
    socket.on('friend:event', handleFriendEvent)
    return () => socket.off('friend:event', handleFriendEvent)
  }, [socket])

  const onlineFriends = useMemo(() => {
    return friendsData.friends.filter(f => (presence[f.email] ?? 'offline') === 'online')
  }, [friendsData.friends, presence])

  const filteredFriends = useMemo(() => {
    const list = activeTab === 'online' ? onlineFriends : friendsData.friends
    if (!search.trim()) return list
    const q = search.trim().toLowerCase()
    return list.filter(f =>
      (f.fullName || '').toLowerCase().includes(q) ||
      (f.discordName || '').toLowerCase().includes(q) ||
      (f.email || '').toLowerCase().includes(q)
    )
  }, [activeTab, onlineFriends, friendsData.friends, search])

  const handleSendRequest = async (targetEmail) => {
    const email = (targetEmail || addEmail).trim().toLowerCase()
    if (!email) {
      setFeedback({ type: 'error', message: 'Please enter an email address.' })
      return
    }
    if (email === user?.email?.toLowerCase()) {
      setFeedback({ type: 'error', message: 'You cannot send a friend request to yourself.' })
      return
    }
    setSendingRequest(true)
    setFeedback({ type: '', message: '' })
    try {
      const res = await friendApi.sendRequest(email)
      if (res?.accepted) {
        setFeedback({ type: 'success', message: `You and ${email} are now friends!` })
      } else {
        setFeedback({ type: 'success', message: `Success! Friend request sent to ${email}.` })
      }
      setAddEmail('')
      loadFriends()
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to send friend request.' })
    } finally {
      setSendingRequest(false)
    }
  }

  const handleAccept = async (requestID) => {
    try {
      await friendApi.acceptRequest(requestID)
      loadFriends()
    } catch (err) {
      alert(err.message || 'Failed to accept request.')
    }
  }

  const handleReject = async (requestID) => {
    try {
      await friendApi.rejectRequest(requestID)
      loadFriends()
    } catch (err) {
      alert(err.message || 'Failed to reject request.')
    }
  }

  const handleRemoveFriend = async (email) => {
    if (!confirm(`Are you sure you want to remove ${email} from your friends?`)) return
    try {
      await friendApi.removeFriend(email)
      loadFriends()
    } catch (err) {
      alert(err.message || 'Failed to remove friend.')
    }
  }

  const pendingCount = friendsData.pendingIncoming.length

  return (
    <div className="friends-view">
      {/* Top Header & Tabs Bar */}
      <div className="friends-view-header">
        <button
          type="button"
          className="mobile-nav-toggle"
          onClick={onOpenNavigation}
          aria-label="Open navigation"
        >
          <Menu aria-hidden="true" size={20} />
        </button>
        <div className="friends-header-title">
          <Users size={22} className="friends-header-icon" />
          <span>Friends</span>
        </div>
        <div className="friends-header-divider" />
        <div className="friends-header-tabs">
          <button
            type="button"
            className={`friends-tab-btn ${activeTab === 'online' ? 'active' : ''}`}
            onClick={() => setActiveTab('online')}
          >
            Online — {onlineFriends.length}
          </button>
          <button
            type="button"
            className={`friends-tab-btn ${activeTab === 'all' ? 'active' : ''}`}
            onClick={() => setActiveTab('all')}
          >
            All — {friendsData.friends.length}
          </button>
          <button
            type="button"
            className={`friends-tab-btn ${activeTab === 'pending' ? 'active' : ''}`}
            onClick={() => setActiveTab('pending')}
          >
            Pending
            {pendingCount > 0 && <span className="friends-tab-badge">{pendingCount}</span>}
          </button>
          <button
            type="button"
            className={`friends-tab-btn friends-tab-add ${activeTab === 'add' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('add')
              setFeedback({ type: '', message: '' })
            }}
          >
            <UserPlus size={16} /> Add Friend
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="friends-view-body">
        {activeTab !== 'add' && (
          <div className="friends-search-container">
            <Search size={16} className="friends-search-icon" />
            <input
              type="text"
              placeholder="Search friends…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="friends-search-input"
            />
            {search && (
              <button type="button" className="friends-search-clear" onClick={() => setSearch('')}>
                <X size={14} />
              </button>
            )}
          </div>
        )}

        {/* ─── Online or All Tab ─── */}
        {(activeTab === 'online' || activeTab === 'all') && (
          <div className="friends-list-container">
            <div className="friends-section-title">
              {activeTab === 'online' ? `ONLINE — ${filteredFriends.length}` : `ALL FRIENDS — ${filteredFriends.length}`}
            </div>

            {loading ? (
              <div className="friends-loading-state">
                <Loader2 size={24} className="spin-icon" />
                <span>Loading friends…</span>
              </div>
            ) : filteredFriends.length === 0 ? (
              <div className="friend-empty-state">
                <Users size={64} className="friend-empty-icon" />
                <h3>{activeTab === 'online' ? "No friends online right now." : "You don't have any friends yet."}</h3>
                <p>
                  {activeTab === 'online'
                    ? "Check the All tab or add new friends to get started."
                    : "Use the Add Friend tab to find colleagues or other users."}
                </p>
                {activeTab !== 'online' && (
                  <button type="button" className="btn-confirm" onClick={() => setActiveTab('add')}>
                    <UserPlus size={16} /> Add Friend
                  </button>
                )}
              </div>
            ) : (
              <div className="friends-items-list">
                {filteredFriends.map(friend => {
                  const status = presence[friend.email] ?? 'offline'
                  const displayName = friend.discordName || friend.fullName || friend.email
                  return (
                    <div key={friend.email} className="friend-row">
                      <div className="friend-row-main" onClick={() => onOpenDM(friend.email)}>
                        <Avatar name={friend.email} size={40} status={status} />
                        <div className="friend-row-info">
                          <div className="friend-row-name">
                            <span className="friend-display-name">{displayName}</span>
                            {friend.discordName && (
                              <span className="friend-discord-tag">#{friend.idTag || '0000'}</span>
                            )}
                          </div>
                          <div className="friend-row-sub">
                            <span className={`friend-status-dot ${status}`} />
                            <span className="friend-status-label">
                              {status === 'online' ? 'Online' : 'Offline'} · {friend.email}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="friend-row-actions">
                        <button
                          type="button"
                          className="friend-action-btn"
                          title="Message"
                          aria-label={`Message ${displayName}`}
                          onClick={() => onOpenDM(friend.email)}
                        >
                          <MessageCircle size={18} />
                        </button>
                        <button
                          type="button"
                          className="friend-action-btn danger"
                          title="Remove Friend"
                          aria-label={`Remove ${displayName}`}
                          onClick={() => handleRemoveFriend(friend.email)}
                        >
                          <UserX size={18} />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* ─── Pending Tab ─── */}
        {activeTab === 'pending' && (
          <div className="friends-list-container">
            {/* Incoming Requests */}
            <div className="friends-section-title">
              INCOMING — {friendsData.pendingIncoming.length}
            </div>

            {friendsData.pendingIncoming.length === 0 ? (
              <div className="friends-pending-empty">No incoming friend requests.</div>
            ) : (
              <div className="friends-items-list">
                {friendsData.pendingIncoming.map(req => {
                  const displayName = req.discordName || req.fullName || req.senderEmail
                  return (
                    <div key={req.requestID} className="friend-row">
                      <div className="friend-row-main">
                        <Avatar name={req.senderEmail} size={40} status={presence[req.senderEmail] ?? 'offline'} />
                        <div className="friend-row-info">
                          <div className="friend-row-name">
                            <span className="friend-display-name">{displayName}</span>
                            <span className="friend-request-tag">Incoming Request</span>
                          </div>
                          <div className="friend-row-sub">{req.senderEmail}</div>
                        </div>
                      </div>

                      <div className="friend-row-actions">
                        <button
                          type="button"
                          className="friend-action-btn accept"
                          title="Accept Friend Request"
                          onClick={() => handleAccept(req.requestID)}
                        >
                          <Check size={18} />
                        </button>
                        <button
                          type="button"
                          className="friend-action-btn reject"
                          title="Reject Friend Request"
                          onClick={() => handleReject(req.requestID)}
                        >
                          <X size={18} />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            <div style={{ height: 28 }} />

            {/* Outgoing Requests */}
            <div className="friends-section-title">
              OUTGOING — {friendsData.pendingOutgoing.length}
            </div>

            {friendsData.pendingOutgoing.length === 0 ? (
              <div className="friends-pending-empty">No outgoing friend requests.</div>
            ) : (
              <div className="friends-items-list">
                {friendsData.pendingOutgoing.map(req => {
                  const displayName = req.discordName || req.fullName || req.receiverEmail
                  return (
                    <div key={req.requestID} className="friend-row">
                      <div className="friend-row-main">
                        <Avatar name={req.receiverEmail} size={40} status={presence[req.receiverEmail] ?? 'offline'} />
                        <div className="friend-row-info">
                          <div className="friend-row-name">
                            <span className="friend-display-name">{displayName}</span>
                            <span className="friend-request-tag outgoing">Outgoing Request</span>
                          </div>
                          <div className="friend-row-sub">{req.receiverEmail}</div>
                        </div>
                      </div>

                      <div className="friend-row-actions">
                        <button
                          type="button"
                          className="friend-action-btn reject"
                          title="Cancel Request"
                          onClick={() => handleReject(req.requestID)}
                        >
                          <X size={18} />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* ─── Add Friend Tab ─── */}
        {activeTab === 'add' && (
          <div className="add-friend-container">
            <div className="add-friend-header">
              <h3>ADD FRIEND</h3>
              <p>You can send a friend request to any user using their email address.</p>
            </div>

            <form
              onSubmit={e => {
                e.preventDefault()
                handleSendRequest()
              }}
              className="add-friend-input-box"
            >
              <input
                type="text"
                placeholder="friend@example.com"
                value={addEmail}
                onChange={e => setAddEmail(e.target.value)}
                autoFocus
              />
              <button
                type="submit"
                className="btn-confirm"
                disabled={sendingRequest || !addEmail.trim()}
              >
                {sendingRequest ? <Loader2 size={16} className="spin-icon" /> : 'Send Friend Request'}
              </button>
            </form>

            {feedback.message && (
              <div className={`settings-alert ${feedback.type === 'error' ? 'alert-error' : 'alert-success'}`}>
                {feedback.message}
              </div>
            )}

            <div className="add-friend-divider" />

            {/* Discoverable Users Section */}
            <div className="discover-users-section">
              <h4>REGISTERED USERS</h4>
              <p className="discover-users-sub">
                You can add any user as a friend or message them directly — two users can DM each other even if they haven't accepted friend requests yet.
              </p>

              {loadingUsers ? (
                <div className="friends-loading-state">
                  <Loader2 size={20} className="spin-icon" />
                  <span>Loading users…</span>
                </div>
              ) : (
                <div className="discover-users-grid">
                  {allUsers.map(u => {
                    const isFriend = friendsData.friends.some(f => f.email.toLowerCase() === u.email.toLowerCase())
                    const isOutgoing = friendsData.pendingOutgoing.some(f => f.receiverEmail.toLowerCase() === u.email.toLowerCase())
                    const isIncoming = friendsData.pendingIncoming.some(f => f.senderEmail.toLowerCase() === u.email.toLowerCase())
                    const status = presence[u.email] ?? 'offline'

                    return (
                      <div key={u.email} className="discover-user-card">
                        <Avatar name={u.email} size={36} status={status} />
                        <div className="discover-user-info">
                          <span className="discover-user-name">{u.fullName || u.email}</span>
                          <span className="discover-user-email">{u.email}</span>
                        </div>
                        <div className="discover-user-actions">
                          {isFriend ? (
                            <span className="friend-badge-pill"><UserCheck size={14} /> Friends</span>
                          ) : isOutgoing ? (
                            <span className="friend-badge-pill pending"><Clock size={14} /> Requested</span>
                          ) : isIncoming ? (
                            <button
                              type="button"
                              className="btn-primary-sm"
                              onClick={() => {
                                const req = friendsData.pendingIncoming.find(f => f.senderEmail.toLowerCase() === u.email.toLowerCase())
                                if (req) handleAccept(req.requestID)
                              }}
                            >
                              <Check size={14} /> Accept
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn-primary-sm"
                              onClick={() => handleSendRequest(u.email)}
                            >
                              <UserPlus size={14} /> Add
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn-ghost-sm"
                            title="Direct Message"
                            onClick={() => onOpenDM(u.email)}
                          >
                            <MessageCircle size={16} /> Message
                          </button>
                        </div>
                      </div>
                    )
                  })}
                  {allUsers.length === 0 && (
                    <div className="friends-pending-empty">No other registered users found.</div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
