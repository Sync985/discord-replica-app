import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { userApi, serverApi } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import Avatar from './Avatar.jsx'

export default function UserProfilePanel({ email, serverID, onClose }) {
  const { presence } = useAuth()
  const [profile, setProfile] = useState(null)
  const [serverNickname, setServerNickname] = useState(null)
  const [loading, setLoading] = useState(true)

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
          setServerNickname(member.nickName || null)
        } catch {
          setServerNickname(null)
        }
      }

      setLoading(false)
    }

    loadProfile()
  }, [email, serverID])

  if (!email) return null

  const status = presence[email] ?? 'offline'
  const displayName = serverNickname || profile?.discordName || profile?.fullName || email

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
                  <h4>Server Nickname</h4>
                  <p>{serverNickname || profile.fullName || '—'}</p>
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
