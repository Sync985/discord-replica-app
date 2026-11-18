import { useEffect, useState } from 'react'
import { Check, Clock, Pencil, UserCheck, UserPlus, X } from 'lucide-react'
import { friendApi, userApi, serverApi } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import Avatar from './Avatar.jsx'

export default function UserProfilePanel({ email, serverID, onClose, onOpenSettings }) {
  const { user, presence, socket } = useAuth()
  const [profile, setProfile] = useState(null)
  const [serverNickname, setServerNickname] = useState(null)
  const [loading, setLoading] = useState(true)
  const [isEditingNick, setIsEditingNick] = useState(false)
  const [nickInput, setNickInput] = useState('')
  const [savingNick, setSavingNick] = useState(false)
  const [nickError, setNickError] = useState('')

  const [friendStatus, setFriendStatus] = useState(null) // null | 'friends' | 'pending_incoming' | 'pending_outgoing' | 'none'
  const [incomingRequestID, setIncomingRequestID] = useState(null)
  const [sendingFriendReq, setSendingFriendReq] = useState(false)
  const [friendFeedback, setFriendFeedback] = useState('')

  const isOtherUser = Boolean(email && user?.email && email.toLowerCase() !== user.email.toLowerCase())

  const loadFriendStatus = async () => {
    if (!isOtherUser) return
    try {
      const data = await friendApi.list()
      const normalized = email.toLowerCase()
      if (data.friends?.some(f => f.email?.toLowerCase() === normalized)) {
        setFriendStatus('friends')
      } else {
        const incoming = data.pendingIncoming?.find(f => f.senderEmail?.toLowerCase() === normalized)
        if (incoming) {
          setFriendStatus('pending_incoming')
          setIncomingRequestID(incoming.requestID)
        } else if (data.pendingOutgoing?.some(f => f.receiverEmail?.toLowerCase() === normalized)) {
          setFriendStatus('pending_outgoing')
        } else {
          setFriendStatus('none')
        }
      }
    } catch {
      setFriendStatus('none')
    }
  }

  useEffect(() => {
    if (!email) return
    setLoading(true)
    setProfile(null)
    setServerNickname(null)

    const loadProfile = async () => {
      try {
        const profileData = await userApi.getProfile(email)
        setProfile(profileData)
      } catch {
        setProfile(null)
      }

      if (serverID) {
        try {
          const member = await serverApi.getMember(serverID, email)
          const nick = member.nickName || null
          setServerNickname(nick)
          setNickInput(nick || '')
        } catch {
          setServerNickname(null)
        }
      }

      setLoading(false)
    }

    loadProfile()
    if (isOtherUser) {
      loadFriendStatus()
    }
  }, [email, serverID, isOtherUser])

  // Listen for real-time friend events
  useEffect(() => {
    if (!socket || !isOtherUser) return
    const onFriendEvent = () => {
      loadFriendStatus()
    }
    socket.on('friend:event', onFriendEvent)
    return () => socket.off('friend:event', onFriendEvent)
  }, [socket, isOtherUser])

  // Listen for real-time nickname changes
  useEffect(() => {
    if (!socket || !serverID) return
    const onServerEvent = event => {
      if (
        event?.eventType === 'server.nickname-changed' &&
        event.serverID === serverID &&
        event.targetEmail === email
      ) {
        setServerNickname(event.nickName)
        setNickInput(event.nickName)
      }
    }
    socket.on('server:event', onServerEvent)
    return () => socket.off('server:event', onServerEvent)
  }, [socket, serverID, email])

  if (!email) return null

  const status = presence[email] ?? 'offline'
  const displayName = serverNickname || profile?.discordName || profile?.fullName || email

  const handleSendFriendRequest = async () => {
    setSendingFriendReq(true)
    setFriendFeedback('')
    try {
      const res = await friendApi.sendRequest(email)
      if (res?.accepted) {
        setFriendStatus('friends')
        setFriendFeedback('You are now friends!')
      } else {
        setFriendStatus('pending_outgoing')
        setFriendFeedback('Friend request sent!')
      }
    } catch (err) {
      setFriendFeedback(err.message || 'Failed to send friend request.')
    } finally {
      setSendingFriendReq(false)
    }
  }

  const handleAcceptFriendRequest = async () => {
    if (!incomingRequestID) return
    try {
      await friendApi.acceptRequest(incomingRequestID)
      setFriendStatus('friends')
      setFriendFeedback('Friend request accepted!')
    } catch (err) {
      setFriendFeedback(err.message || 'Failed to accept friend request.')
    }
  }

  const handleSaveNickname = async () => {
    const trimmed = nickInput.trim()
    if (!trimmed) {
      setNickError('Nickname cannot be empty.')
      return
    }
    setSavingNick(true)
    setNickError('')
    try {
      await serverApi.updateMemberNickname(serverID, email, trimmed)
      setServerNickname(trimmed)
      setIsEditingNick(false)
    } catch (err) {
      setNickError(err.message || 'Failed to update nickname.')
    } finally {
      setSavingNick(false)
    }
  }

  return (
    <div className="user-profile-overlay" onClick={onClose}>
      <div className="user-profile-panel" onClick={e => e.stopPropagation()}>
        {/* Banner */}
        <div className="user-profile-banner" />

        {/* Close button */}
        <button className="user-profile-close" onClick={onClose} aria-label="Close profile">
          <X size={18} />
        </button>

        {/* Avatar */}
        <div className="user-profile-avatar-wrapper">
          <Avatar name={email} size={80} status={status} />
        </div>

        {/* Body */}
        <div className="user-profile-body">
          {loading ? (
            <div className="loading">Loading…</div>
          ) : profile ? (
            <>
              <h3 className="user-profile-name">{displayName}</h3>
              {profile.discordName && (
                <div className="user-profile-discord">{profile.discordName}#{profile.idTag || '0000'}</div>
              )}

              {isOtherUser && (
                <div className="user-profile-friend-action" style={{ margin: '10px 0 6px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {friendStatus === 'friends' ? (
                    <span className="friend-badge-pill"><UserCheck size={14} /> Friends</span>
                  ) : friendStatus === 'pending_outgoing' ? (
                    <span className="friend-badge-pill pending"><Clock size={14} /> Request Pending</span>
                  ) : friendStatus === 'pending_incoming' ? (
                    <button
                      type="button"
                      className="btn-primary-sm"
                      onClick={handleAcceptFriendRequest}
                    >
                      <Check size={14} /> Accept Friend Request
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn-confirm"
                      style={{ padding: '6px 14px', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                      onClick={handleSendFriendRequest}
                      disabled={sendingFriendReq}
                    >
                      <UserPlus size={15} /> {sendingFriendReq ? 'Sending…' : 'Add Friend'}
                    </button>
                  )}
                  {friendFeedback && (
                    <span style={{ fontSize: 12, color: friendFeedback.includes('!') ? '#57f287' : '#ed4245' }}>
                      {friendFeedback}
                    </span>
                  )}
                </div>
              )}

              <div className="user-profile-divider" />

              {serverID && (
                <div className="user-profile-section">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <h4>Server Nickname</h4>
                    {!isEditingNick && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {onOpenSettings && (
                          <button
                            type="button"
                            className="user-profile-edit-btn"
                            onClick={() => {
                              onClose()
                              onOpenSettings('server', 'members-nickname')
                            }}
                            title="Manage nicknames in Console"
                          >
                            Settings Console
                          </button>
                        )}
                        <button
                          type="button"
                          className="user-profile-edit-btn"
                          onClick={() => {
                            setNickInput(serverNickname || profile.fullName || '')
                            setIsEditingNick(true)
                            setNickError('')
                          }}
                          title="Change server nickname"
                          aria-label="Change server nickname"
                        >
                          <Pencil size={13} /> Edit
                        </button>
                      </div>
                    )}
                  </div>
                  {isEditingNick ? (
                    <div className="nickname-edit-box">
                      <input
                        type="text"
                        value={nickInput}
                        onChange={e => setNickInput(e.target.value)}
                        placeholder="Enter server name"
                        autoFocus
                        onKeyDown={e => {
                          if (e.key === 'Enter') handleSaveNickname()
                          if (e.key === 'Escape') setIsEditingNick(false)
                        }}
                      />
                      {nickError && <div className="error-msg" style={{ padding: '4px 8px', fontSize: 12, margin: '4px 0' }}>{nickError}</div>}
                      <div className="nickname-edit-actions">
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          onClick={() => setIsEditingNick(false)}
                          disabled={savingNick}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="btn-confirm"
                          style={{ padding: '4px 10px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}
                          onClick={handleSaveNickname}
                          disabled={savingNick}
                        >
                          <Check size={14} /> {savingNick ? 'Saving…' : 'Save'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p>{serverNickname || profile.fullName || '—'}</p>
                  )}
                </div>
              )}

              {profile.userDescription && (
                <div className="user-profile-section">
                  <h4>About Me</h4>
                  <p>{profile.userDescription}</p>
                </div>
              )}

              <div className="user-profile-section">
                <h4>Full Name</h4>
                <p>{profile.fullName || '—'}</p>
              </div>

              {profile.country && (
                <div className="user-profile-section">
                  <h4>Country</h4>
                  <p>{profile.country}</p>
                </div>
              )}
            </>
          ) : (
            <div className="user-profile-error">Could not load user profile.</div>
          )}
        </div>
      </div>
    </div>
  )
}
