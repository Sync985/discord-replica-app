import { useEffect, useState } from 'react'
import { Check, Pencil, X } from 'lucide-react'
import { userApi, serverApi } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import Avatar from './Avatar.jsx'

export default function UserProfilePanel({ email, serverID, onClose, onOpenSettings }) {
  const { presence, socket } = useAuth()
  const [profile, setProfile] = useState(null)
  const [serverNickname, setServerNickname] = useState(null)
  const [loading, setLoading] = useState(true)
  const [isEditingNick, setIsEditingNick] = useState(false)
  const [nickInput, setNickInput] = useState('')
  const [savingNick, setSavingNick] = useState(false)
  const [nickError, setNickError] = useState('')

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
  }, [email, serverID])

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
