import { useEffect, useState } from 'react'
import { useAuth } from '../AuthContext.jsx'
import Avatar from './Avatar.jsx'

export default function VoicePresence({ channelID, roomType }) {
  const { socket } = useAuth()
  const [participants, setParticipants] = useState([])

  useEffect(() => {
    if (!socket?.connected || !channelID) return

    const fetchPresence = () => {
      socket.emit(
        'voice:presence',
        { type: roomType || 'channel', id: channelID },
        response => {
          if (response?.ok) {
            setParticipants(response.participants || [])
          }
        },
      )
    }

    // Poll periodically for voice presence
    fetchPresence()
    const intervalId = setInterval(fetchPresence, 5000)

    // Also update on voice events
    const onJoined = participant => {
      setParticipants(current => [
        ...current.filter(p => p.socketID !== participant.socketID),
        participant,
      ])
    }
    const onLeft = ({ socketID }) => {
      setParticipants(current => current.filter(p => p.socketID !== socketID))
    }
    const onUpdated = participant => {
      setParticipants(current =>
        current.map(p => p.socketID === participant.socketID ? participant : p),
      )
    }

    socket.on('voice:participant-joined', onJoined)
    socket.on('voice:participant-left', onLeft)
    socket.on('voice:participant-updated', onUpdated)

    return () => {
      clearInterval(intervalId)
      socket.off('voice:participant-joined', onJoined)
      socket.off('voice:participant-left', onLeft)
      socket.off('voice:participant-updated', onUpdated)
    }
  }, [socket, channelID, roomType])

  if (participants.length === 0) return null

  return (
    <div className="voice-presence">
      {participants.map(p => (
        <div className="voice-presence-user" key={p.socketID}>
          <Avatar name={p.email || p.name} size={20} />
          <span>{p.name}</span>
          {p.muted && <span className="voice-presence-muted">🔇</span>}
        </div>
      ))}
    </div>
  )
}
