import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../AuthContext.jsx'
import Avatar from './Avatar.jsx'

const ICE_SERVERS = import.meta.env.VITE_WEBRTC_ICE_SERVERS
  ? JSON.parse(import.meta.env.VITE_WEBRTC_ICE_SERVERS)
  : [{ urls: 'stun:stun.l.google.com:19302' }]

function RemoteAudio({ stream }) {
  const audioRef = useRef(null)

  useEffect(() => {
    if (audioRef.current) audioRef.current.srcObject = stream
  }, [stream])

  return <audio ref={audioRef} autoPlay playsInline />
}

function useDraggable() {
  const panelRef = useRef(null)
  const dragState = useRef({ dragging: false, offsetX: 0, offsetY: 0 })

  const onMouseDown = useCallback(e => {
    if (e.target.closest('button') || e.target.closest('input') || e.target.closest('textarea')) return
    const panel = panelRef.current
    if (!panel) return

    const rect = panel.getBoundingClientRect()
    dragState.current = {
      dragging: true,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
    }

    const onMouseMove = ev => {
      if (!dragState.current.dragging) return
      const x = ev.clientX - dragState.current.offsetX
      const y = ev.clientY - dragState.current.offsetY
      const maxX = window.innerWidth - panel.offsetWidth
      const maxY = window.innerHeight - panel.offsetHeight
      panel.style.left = `${Math.max(0, Math.min(x, maxX))}px`
      panel.style.top = `${Math.max(0, Math.min(y, maxY))}px`
      panel.style.right = 'auto'
      panel.style.bottom = 'auto'
      panel.style.transform = 'none'
    }

    const onMouseUp = () => {
      dragState.current.dragging = false
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }

    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
  }, [])

  return { panelRef, onMouseDown }
}

export default function VoiceCall({ target, onClose }) {
  const { user, socket } = useAuth()
  const [status, setStatus] = useState('idle')
  const [muted, setMuted] = useState(false)
  const [error, setError] = useState('')
  const [participants, setParticipants] = useState([])
  const [remoteStreams, setRemoteStreams] = useState({})
  const streamRef = useRef(null)
  const peersRef = useRef(new Map())
  const pendingCandidatesRef = useRef(new Map())
  const joiningRef = useRef(false)
  const joinedRef = useRef(false)
  const mutedRef = useRef(muted)
  const onCloseRef = useRef(onClose)
  mutedRef.current = muted
  onCloseRef.current = onClose
  const { panelRef, onMouseDown } = useDraggable()

  const addParticipant = useCallback(participant => {
    if (!participant?.socketID) return
    setParticipants(current => [
      ...current.filter(item => item.socketID !== participant.socketID),
      participant,
    ])
  }, [])

  const closePeer = useCallback(socketID => {
    const peer = peersRef.current.get(socketID)
    if (peer) {
      peer.onicecandidate = null
      peer.ontrack = null
      peer.close()
      peersRef.current.delete(socketID)
    }
    pendingCandidatesRef.current.delete(socketID)
    setRemoteStreams(current => {
      const next = { ...current }
      delete next[socketID]
      return next
    })
  }, [])

  const clearPeers = useCallback(() => {
    for (const socketID of peersRef.current.keys()) closePeer(socketID)
    setParticipants(streamRef.current ? [{
      socketID: socket?.id,
      email: user?.email,
      name: user?.discordName || user?.email || 'You',
      muted: mutedRef.current,
    }] : [])
  }, [closePeer, socket?.id, user?.discordName, user?.email])

  const sendSignal = useCallback((to, signal) => {
    if (!socket?.connected) return
    socket.timeout(10000).emit('voice:signal', { to, signal }, (timeoutError, response) => {
      if (timeoutError || !response?.ok) {
        setError(response?.error || 'Could not deliver voice signaling data.')
      }
    })
  }, [socket])

  const getPeerConnection = useCallback((participant) => {
    const existing = peersRef.current.get(participant.socketID)
    if (existing) {
      addParticipant(participant)
      return existing
    }

    const peer = new RTCPeerConnection({ iceServers: ICE_SERVERS })
    peersRef.current.set(participant.socketID, peer)
    addParticipant(participant)
    streamRef.current?.getTracks().forEach(track => peer.addTrack(track, streamRef.current))
    peer.onicecandidate = event => {
      if (event.candidate) sendSignal(participant.socketID, event.candidate.toJSON())
    }
    peer.ontrack = event => {
      const stream = event.streams[0] || new MediaStream([event.track])
      setRemoteStreams(current => ({ ...current, [participant.socketID]: stream }))
    }
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'failed') {
        setError(`Could not establish audio with ${participant.name || 'a participant'}.`)
        closePeer(participant.socketID)
      }
    }
    return peer
  }, [addParticipant, closePeer, sendSignal])

  const negotiateWith = useCallback(async participant => {
    try {
      const peer = getPeerConnection(participant)
      const offer = await peer.createOffer()
      await peer.setLocalDescription(offer)
      sendSignal(participant.socketID, peer.localDescription.toJSON())
    } catch (joinError) {
      setError(joinError.message || 'Could not start a voice connection.')
    }
  }, [getPeerConnection, sendSignal])

  const joinVoiceRoom = useCallback((reconnecting = false) => new Promise(resolve => {
    if (!socket?.connected || joiningRef.current) {
      resolve(false)
      return
    }

    joiningRef.current = true
    setStatus(reconnecting ? 'reconnecting' : 'joining')
    socket.timeout(10000).emit(
      'voice:join',
      { type: target.type, id: target.id },
      (timeoutError, response) => {
        joiningRef.current = false
        if (timeoutError || !response?.ok) {
          setError(response?.error || 'Could not join the voice call.')
          joinedRef.current = false
          if (!reconnecting) setStatus('idle')
          resolve(false)
          return
        }

        joinedRef.current = true
        setError('')
        setStatus('joined')
        const self = {
          socketID: socket.id,
          email: user?.email,
          name: user?.discordName || user?.email || 'You',
          muted: mutedRef.current,
        }
        setParticipants([self, ...response.participants])
        response.participants.forEach(participant => {
          void negotiateWith(participant)
        })
        resolve(true)
      },
    )
  }), [negotiateWith, socket, target.id, target.type, user?.discordName, user?.email])

  const startCall = useCallback(async () => {
    if (!socket?.connected) {
      setError('Connecting to the voice service. Please try again in a moment.')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser does not support microphone access.')
      return
    }

    setError('')
    setStatus('joining')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      setMuted(false)
      if (!(await joinVoiceRoom())) {
        stream.getTracks().forEach(track => track.stop())
        streamRef.current = null
      }
    } catch (joinError) {
      streamRef.current?.getTracks().forEach(track => track.stop())
      streamRef.current = null
      setStatus('idle')
      setError(joinError.message || 'Could not access your microphone.')
    }
  }, [joinVoiceRoom, socket])

  const handleSignal = useCallback(async ({ from, participant, signal }) => {
    if (typeof from !== 'string' || !signal || typeof signal !== 'object') return
    const peerParticipant = participant || {
      socketID: from,
      name: 'Participant',
      muted: false,
    }

    try {
      const peer = getPeerConnection(peerParticipant)
      if (signal.type === 'offer') {
        await peer.setRemoteDescription(signal)
        const candidates = pendingCandidatesRef.current.get(from) || []
        pendingCandidatesRef.current.delete(from)
        await Promise.all(candidates.map(candidate => peer.addIceCandidate(candidate)))
        const answer = await peer.createAnswer()
        await peer.setLocalDescription(answer)
        sendSignal(from, peer.localDescription.toJSON())
      } else if (signal.type === 'answer') {
        await peer.setRemoteDescription(signal)
        const candidates = pendingCandidatesRef.current.get(from) || []
        pendingCandidatesRef.current.delete(from)
        await Promise.all(candidates.map(candidate => peer.addIceCandidate(candidate)))
      } else if (signal.candidate) {
        if (peer.remoteDescription) {
          await peer.addIceCandidate(signal)
        } else {
          const candidates = pendingCandidatesRef.current.get(from) || []
          candidates.push(signal)
          pendingCandidatesRef.current.set(from, candidates)
        }
      }
    } catch (signalError) {
      setError(signalError.message || 'Voice connection negotiation failed.')
    }
  }, [getPeerConnection, sendSignal])

  const toggleMute = useCallback(() => {
    const nextMuted = !muted
    streamRef.current?.getAudioTracks().forEach(track => {
      track.enabled = !nextMuted
    })
    setMuted(nextMuted)
    setParticipants(current => current.map(participant => (
      participant.socketID === socket?.id ? { ...participant, muted: nextMuted } : participant
    )))
    if (joinedRef.current) {
      socket.emit('voice:mute', { muted: nextMuted }, response => {
        if (!response?.ok) setError(response?.error || 'Could not update mute state.')
      })
    }
  }, [muted, socket])

  const leaveCall = useCallback(() => {
    if (socket?.connected && joinedRef.current) socket.emit('voice:leave')
    joinedRef.current = false
    joiningRef.current = false
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
    clearPeers()
    setStatus('idle')
    setMuted(false)
    onCloseRef.current()
  }, [clearPeers, socket])

  useEffect(() => {
    if (!socket) return undefined

    const onParticipantJoined = participant => addParticipant(participant)
    const onParticipantUpdated = participant => addParticipant(participant)
    const onParticipantLeft = ({ socketID }) => {
      closePeer(socketID)
      setParticipants(current => current.filter(participant => participant.socketID !== socketID))
    }
    const onConnect = () => {
      if (!streamRef.current) return
      clearPeers()
      void joinVoiceRoom(true)
    }
    const onDisconnect = () => {
      joiningRef.current = false
      joinedRef.current = false
      clearPeers()
      if (streamRef.current) setStatus('reconnecting')
    }
    const onChannelEvent = event => {
      if (
        target.type === 'channel' &&
        event?.eventType === 'channel.deleted' &&
        event.channelID === target.id
      ) {
        leaveCall()
      }
    }
    const onServerEvent = event => {
      if (
        target.type === 'channel' &&
        event?.serverID === target.serverID &&
        (event.eventType === 'server.deleted' ||
          (event.eventType === 'server.member-left' && event.targetEmail === user?.email))
      ) {
        leaveCall()
      }
    }

    socket.on('voice:participant-joined', onParticipantJoined)
    socket.on('voice:participant-updated', onParticipantUpdated)
    socket.on('voice:participant-left', onParticipantLeft)
    socket.on('voice:signal', handleSignal)
    socket.on('channel:event', onChannelEvent)
    socket.on('server:event', onServerEvent)
    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)

    return () => {
      socket.off('voice:participant-joined', onParticipantJoined)
      socket.off('voice:participant-updated', onParticipantUpdated)
      socket.off('voice:participant-left', onParticipantLeft)
      socket.off('voice:signal', handleSignal)
      socket.off('channel:event', onChannelEvent)
      socket.off('server:event', onServerEvent)
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      if (socket.connected && joinedRef.current) socket.emit('voice:leave')
      streamRef.current?.getTracks().forEach(track => track.stop())
      for (const peer of peersRef.current.values()) peer.close()
      peersRef.current.clear()
      pendingCandidatesRef.current.clear()
    }
  }, [addParticipant, clearPeers, closePeer, handleSignal, joinVoiceRoom, leaveCall, socket, target.id, target.serverID, target.type, user?.email])

  const statusText = status === 'joined'
    ? 'Connected'
    : status === 'reconnecting'
      ? 'Reconnecting…'
      : status === 'joining'
        ? 'Joining…'
        : 'Not connected'

  return (
    <section
      ref={panelRef}
      className="voice-call-panel"
      aria-label={`${target.name} voice call`}
    >
      <header className="voice-call-header" onMouseDown={onMouseDown} style={{ cursor: 'grab' }}>
        <div>
          <strong>{target.name}</strong>
          <span>{statusText}</span>
        </div>
        {status === 'idle' && (
          <button type="button" className="btn-ghost" onClick={onClose}>Close</button>
        )}
      </header>

      {error && <div className="voice-call-error" role="alert">{error}</div>}

      <div className="voice-participant-list">
        {participants.map(participant => (
          <div className="voice-participant" key={participant.socketID}>
            <Avatar name={participant.email || participant.name} size={32} />
            <span>{participant.name}{participant.email === user?.email ? ' (you)' : ''}</span>
            <span className="voice-participant-state">
              {participant.muted ? 'Muted' : 'Connected'}
            </span>
            {remoteStreams[participant.socketID] && (
              <RemoteAudio stream={remoteStreams[participant.socketID]} />
            )}
          </div>
        ))}
        {status !== 'joined' && status !== 'reconnecting' && (
          <p className="voice-call-hint">Join to talk with everyone in this call.</p>
        )}
      </div>

      <footer className="voice-call-controls">
        {status === 'idle' ? (
          <button type="button" className="btn-confirm" onClick={startCall}>Join Call</button>
        ) : (
          <>
            <button type="button" className="btn-ghost" onClick={toggleMute} disabled={status !== 'joined'}>
              {muted ? 'Unmute' : 'Mute'}
            </button>
            <button type="button" className="voice-leave-btn" onClick={leaveCall}>Leave Call</button>
          </>
        )}
      </footer>
    </section>
  )
}
