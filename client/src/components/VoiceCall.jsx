import { useCallback, useEffect, useRef, useState } from 'react'
import { Mic, MicOff, PhoneOff, Video, VideoOff } from 'lucide-react'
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

function VideoFeed({ stream, isLocal = false }) {
  const videoRef = useRef(null)

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream
    }
  }, [stream])

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted={isLocal}
      className={`voice-video-element ${isLocal ? 'local-video' : ''}`}
    />
  )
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
      const maxX = Math.max(0, window.innerWidth - panel.offsetWidth)
      const maxY = Math.max(0, window.innerHeight - panel.offsetHeight)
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
  const [cameraEnabled, setCameraEnabled] = useState(false)
  const [cameraBusy, setCameraBusy] = useState(false)
  const [remoteCameraStates, setRemoteCameraStates] = useState({})
  const [error, setError] = useState('')
  const [participants, setParticipants] = useState([])
  const [remoteStreams, setRemoteStreams] = useState({})
  const streamRef = useRef(null)
  const localVideoTrackRef = useRef(null)
  const peersRef = useRef(new Map())
  const pendingCandidatesRef = useRef(new Map())
  const pendingNegotiationsRef = useRef(new Map())
  const joiningRef = useRef(false)
  const joinedRef = useRef(false)
  const mutedRef = useRef(muted)
  const cameraEnabledRef = useRef(cameraEnabled)
  const togglingCameraRef = useRef(false)
  const onCloseRef = useRef(onClose)
  mutedRef.current = muted
  cameraEnabledRef.current = cameraEnabled
  onCloseRef.current = onClose
  const { panelRef, onMouseDown } = useDraggable()

  const hasAnyVideo = cameraEnabled || Object.values(remoteCameraStates).some(Boolean)

  // Keep panel within viewport boundaries if it expands due to video
  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const rect = panel.getBoundingClientRect()
    if (rect.right > window.innerWidth) {
      panel.style.left = `${Math.max(0, window.innerWidth - panel.offsetWidth - 16)}px`
    }
    if (rect.bottom > window.innerHeight) {
      panel.style.top = `${Math.max(0, window.innerHeight - panel.offsetHeight - 16)}px`
    }
  }, [hasAnyVideo])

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
    pendingNegotiationsRef.current.delete(socketID)
    setRemoteStreams(current => {
      if (!current[socketID]) return current
      const next = { ...current }
      delete next[socketID]
      return next
    })
    setRemoteCameraStates(current => {
      if (!current[socketID]) return current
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
    setRemoteCameraStates({})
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
    streamRef.current?.getTracks().forEach(track => {
      peer.addTrack(track, streamRef.current)
    })
    peer.onicecandidate = event => {
      if (event.candidate) sendSignal(participant.socketID, event.candidate.toJSON())
    }
    peer.ontrack = event => {
      const stream = event.streams[0] || new MediaStream([event.track])
      setRemoteStreams(current => ({ ...current, [participant.socketID]: stream }))
      if (event.track.kind === 'video') {
        setRemoteCameraStates(current => ({ ...current, [participant.socketID]: true }))
        event.track.onended = () => {
          setRemoteCameraStates(current => ({ ...current, [participant.socketID]: false }))
        }
      }
    }
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'failed') {
        setError(`Could not establish connection with ${participant.name || 'a participant'}.`)
        closePeer(participant.socketID)
      }
    }
    return peer
  }, [addParticipant, closePeer, sendSignal])

  const negotiateWith = useCallback(async participant => {
    let peer
    try {
      peer = getPeerConnection(participant)
      if (peer.signalingState !== 'stable') {
        pendingNegotiationsRef.current.set(participant.socketID, participant)
        return
      }

      pendingNegotiationsRef.current.delete(participant.socketID)
      const offer = await peer.createOffer()
      if (peer.signalingState !== 'stable') {
        pendingNegotiationsRef.current.set(participant.socketID, participant)
        return
      }
      await peer.setLocalDescription(offer)
      sendSignal(participant.socketID, peer.localDescription.toJSON())
    } catch (joinError) {
      if (peer && peer.signalingState !== 'stable') {
        pendingNegotiationsRef.current.set(participant.socketID, participant)
      }
      console.warn('Voice negotiation error:', joinError)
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
          if (cameraEnabledRef.current) {
            sendSignal(participant.socketID, { type: 'camera-toggle', enabled: true })
          }
        })
        resolve(true)
      },
    )
  }), [negotiateWith, sendSignal, socket, target.id, target.type, user?.discordName, user?.email])

  const startCall = useCallback(async (withCamera = false) => {
    if (!socket?.connected) {
      setError('Connecting to the voice service. Please try again in a moment.')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser does not support media access.')
      return
    }

    setError('')
    setStatus('joining')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: withCamera ? {
          width: { ideal: 1280, max: 1920 },
          height: { ideal: 720, max: 1080 },
          facingMode: 'user',
        } : false,
      })
      streamRef.current = stream
      setMuted(false)
      const videoTrack = stream.getVideoTracks()[0]
      if (videoTrack) {
        localVideoTrackRef.current = videoTrack
        setCameraEnabled(true)
      } else {
        setCameraEnabled(false)
      }
      if (!(await joinVoiceRoom())) {
        stream.getTracks().forEach(track => track.stop())
        streamRef.current = null
        localVideoTrackRef.current = null
        setCameraEnabled(false)
      }
    } catch (joinError) {
      streamRef.current?.getTracks().forEach(track => track.stop())
      streamRef.current = null
      localVideoTrackRef.current = null
      setCameraEnabled(false)
      setStatus('idle')
      setError(joinError.message || 'Could not access your microphone or camera.')
    }
  }, [joinVoiceRoom, socket])

  const handleSignal = useCallback(async ({ from, participant, signal }) => {
    if (typeof from !== 'string' || !signal || typeof signal !== 'object') return

    if (signal.type === 'camera-toggle') {
      setRemoteCameraStates(current => ({
        ...current,
        [from]: Boolean(signal.enabled),
      }))
      return
    }

    const peerParticipant = participant || {
      socketID: from,
      name: 'Participant',
      muted: false,
    }

    try {
      const peer = getPeerConnection(peerParticipant)
      if (signal.type === 'offer') {
        const isPolite = socket?.id && from ? socket.id < from : false
        if (peer.signalingState !== 'stable') {
          if (!isPolite) return
          await peer.setLocalDescription({ type: 'rollback' })
        }
        await peer.setRemoteDescription(signal)
        const candidates = pendingCandidatesRef.current.get(from) || []
        pendingCandidatesRef.current.delete(from)
        await Promise.all(candidates.map(candidate => peer.addIceCandidate(candidate).catch(() => {})))
        const answer = await peer.createAnswer()
        await peer.setLocalDescription(answer)
        sendSignal(from, peer.localDescription.toJSON())
        if (cameraEnabledRef.current) {
          sendSignal(from, { type: 'camera-toggle', enabled: true })
        }
      } else if (signal.type === 'answer') {
        if (peer.signalingState === 'have-local-offer') {
          await peer.setRemoteDescription(signal)
          const candidates = pendingCandidatesRef.current.get(from) || []
          pendingCandidatesRef.current.delete(from)
          await Promise.all(candidates.map(candidate => peer.addIceCandidate(candidate).catch(() => {})))
        }
      } else if (signal.candidate) {
        if (peer.remoteDescription) {
          await peer.addIceCandidate(signal).catch(() => {})
        } else {
          const candidates = pendingCandidatesRef.current.get(from) || []
          candidates.push(signal)
          pendingCandidatesRef.current.set(from, candidates)
        }
      }
      if (peer.signalingState === 'stable') {
        const pending = pendingNegotiationsRef.current.get(from)
        if (pending) {
          pendingNegotiationsRef.current.delete(from)
          void negotiateWith(pending)
        }
      }
    } catch (signalError) {
      console.warn('Voice signal processing error:', signalError)
    }
  }, [getPeerConnection, negotiateWith, sendSignal, socket?.id])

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

  const toggleCamera = useCallback(async () => {
    if (status !== 'joined' || togglingCameraRef.current) return
    togglingCameraRef.current = true
    setCameraBusy(true)

    const nextEnabled = !cameraEnabledRef.current

    if (nextEnabled) {
      let videoStream
      let videoTrack
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('This browser does not support camera access.')
        }
        videoStream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280, max: 1920 },
            height: { ideal: 720, max: 1080 },
            facingMode: 'user',
          },
        })
        videoTrack = videoStream.getVideoTracks()[0]
        if (!videoTrack) {
          videoStream.getTracks().forEach(track => track.stop())
          setError('No video track found from camera.')
          return
        }

        localVideoTrackRef.current = videoTrack
        if (streamRef.current) {
          streamRef.current.addTrack(videoTrack)
        } else {
          streamRef.current = new MediaStream([videoTrack])
        }

        setCameraEnabled(true)
        setError('')

        for (const [socketID, peer] of peersRef.current.entries()) {
          const videoTransceiver = peer.getTransceivers().find(transceiver => (
            transceiver.sender.track?.kind === 'video' ||
            transceiver.receiver.track?.kind === 'video'
          ))
          if (videoTransceiver) {
            await videoTransceiver.sender.replaceTrack(videoTrack)
          } else {
            peer.addTrack(videoTrack, streamRef.current)
          }
          const participant = participants.find(p => p.socketID === socketID) || { socketID }
          void negotiateWith(participant)
          sendSignal(socketID, { type: 'camera-toggle', enabled: true })
        }
      } catch (camError) {
        if (videoTrack) {
          for (const [socketID, peer] of peersRef.current.entries()) {
            const videoTransceiver = peer.getTransceivers().find(transceiver => (
              transceiver.sender.track === videoTrack ||
              transceiver.sender.track?.kind === 'video' ||
              transceiver.receiver.track?.kind === 'video'
            ))
            if (videoTransceiver) {
              try {
                await videoTransceiver.sender.replaceTrack(null)
              } catch (cleanupError) {
                console.warn('Could not detach camera track:', cleanupError)
              }
            }
            sendSignal(socketID, { type: 'camera-toggle', enabled: false })
          }
        }
        videoStream?.getTracks().forEach(track => track.stop())
        if (videoTrack && streamRef.current) streamRef.current.removeTrack(videoTrack)
        if (localVideoTrackRef.current === videoTrack) localVideoTrackRef.current = null
        setCameraEnabled(false)
        setError(camError.message || 'Could not access your camera.')
      } finally {
        togglingCameraRef.current = false
        setCameraBusy(false)
      }
    } else {
      const videoTrack = localVideoTrackRef.current
      localVideoTrackRef.current = null

      for (const [socketID, peer] of peersRef.current.entries()) {
        const videoTransceiver = peer.getTransceivers().find(transceiver => (
          transceiver.sender.track === videoTrack ||
          transceiver.sender.track?.kind === 'video' ||
          transceiver.receiver.track?.kind === 'video'
        ))
        if (videoTransceiver) {
          try {
            await videoTransceiver.sender.replaceTrack(null)
          } catch (camError) {
            setError(camError.message || 'Could not turn off your camera.')
          }
        }
        const participant = participants.find(p => p.socketID === socketID) || { socketID }
        void negotiateWith(participant)
        sendSignal(socketID, { type: 'camera-toggle', enabled: false })
      }

      videoTrack?.stop()
      if (videoTrack && streamRef.current) streamRef.current.removeTrack(videoTrack)
      setCameraEnabled(false)
      togglingCameraRef.current = false
      setCameraBusy(false)
    }
  }, [negotiateWith, participants, sendSignal, status])

  const leaveCall = useCallback(() => {
    if (socket?.connected && joinedRef.current) socket.emit('voice:leave')
    joinedRef.current = false
    joiningRef.current = false
    if (localVideoTrackRef.current) {
      localVideoTrackRef.current.stop()
      localVideoTrackRef.current = null
    }
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
    clearPeers()
    setStatus('idle')
    setMuted(false)
    setCameraEnabled(false)
    setRemoteCameraStates({})
    onCloseRef.current()
  }, [clearPeers, socket])

  useEffect(() => {
    if (!socket) return undefined

    const onParticipantJoined = participant => {
      addParticipant(participant)
      if (cameraEnabledRef.current) {
        sendSignal(participant.socketID, { type: 'camera-toggle', enabled: true })
      }
    }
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
      if (localVideoTrackRef.current) {
        localVideoTrackRef.current.stop()
        localVideoTrackRef.current = null
      }
      streamRef.current?.getTracks().forEach(track => track.stop())
      for (const peer of peersRef.current.values()) peer.close()
      peersRef.current.clear()
      pendingCandidatesRef.current.clear()
      pendingNegotiationsRef.current.clear()
    }
  }, [addParticipant, clearPeers, closePeer, handleSignal, joinVoiceRoom, leaveCall, sendSignal, socket, target.id, target.serverID, target.type, user?.email])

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
      className={`voice-call-panel ${hasAnyVideo ? 'has-video' : ''}`}
      aria-label={`${target.name} voice call`}
    >
      <header className="voice-call-header" onMouseDown={onMouseDown} style={{ cursor: 'grab' }}>
        <div>
          <strong>{target.name}</strong>
          <span>{statusText}{hasAnyVideo ? ' • Video' : ''}</span>
        </div>
        {status === 'idle' && (
          <button type="button" className="btn-ghost" onClick={onClose}>Close</button>
        )}
      </header>

      {error && <div className="voice-call-error" role="alert">{error}</div>}

      {hasAnyVideo ? (
        <div className="voice-video-grid">
          {/* Local participant tile */}
          <div className="voice-video-tile local-tile">
            {cameraEnabled ? (
              <VideoFeed stream={streamRef.current} isLocal={true} />
            ) : (
              <div className="voice-video-placeholder">
                <Avatar name={user?.discordName || user?.email} size={56} />
              </div>
            )}
            <div className="voice-tile-overlay">
              <span className="voice-tile-name">
                {user?.discordName || user?.email || 'You'} (You)
              </span>
              <span className={`voice-tile-status ${muted ? 'is-muted' : ''}`}>
                {muted ? <MicOff size={13} /> : <Mic size={13} />}
                {cameraEnabled ? <Video size={13} /> : <VideoOff size={13} />}
              </span>
            </div>
          </div>

          {/* Remote participants tiles */}
          {participants
            .filter(participant => participant.socketID !== socket?.id)
            .map(participant => {
              const hasVideo = remoteCameraStates[participant.socketID] && remoteStreams[participant.socketID]
              return (
                <div className="voice-video-tile" key={participant.socketID}>
                  {hasVideo ? (
                    <VideoFeed stream={remoteStreams[participant.socketID]} isLocal={false} />
                  ) : (
                    <div className="voice-video-placeholder">
                      <Avatar name={participant.email || participant.name} size={56} />
                    </div>
                  )}
                  <div className="voice-tile-overlay">
                    <span className="voice-tile-name">{participant.name}</span>
                    <span className={`voice-tile-status ${participant.muted ? 'is-muted' : ''}`}>
                      {participant.muted ? <MicOff size={13} /> : <Mic size={13} />}
                      {hasVideo ? <Video size={13} /> : <VideoOff size={13} />}
                    </span>
                  </div>
                  {remoteStreams[participant.socketID] && (
                    <RemoteAudio stream={remoteStreams[participant.socketID]} />
                  )}
                </div>
              )
            })}
        </div>
      ) : (
        <div className="voice-participant-list">
          {participants.map(participant => (
            <div className="voice-participant" key={participant.socketID}>
              <Avatar name={participant.email || participant.name} size={32} />
              <span>{participant.name}{participant.email === user?.email ? ' (you)' : ''}</span>
              <span className="voice-participant-state">
                {participant.muted ? 'Muted' : 'Connected'}
              </span>
              {participant.socketID !== socket?.id && remoteStreams[participant.socketID] && (
                <RemoteAudio stream={remoteStreams[participant.socketID]} />
              )}
            </div>
          ))}
          {status !== 'joined' && status !== 'reconnecting' && (
            <p className="voice-call-hint">Join to talk with everyone in this call.</p>
          )}
        </div>
      )}

      <footer className="voice-call-controls">
        {status === 'idle' ? (
          <div className="voice-join-actions">
            <button type="button" className="btn-confirm" onClick={() => startCall(false)}>
              Join Call
            </button>
            <button
              type="button"
              className="btn-ghost voice-control-btn"
              onClick={() => startCall(true)}
              title="Join with Camera"
            >
              <Video size={16} />
              <span>Join with Video</span>
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              className={`voice-control-btn ${muted ? 'is-danger' : 'btn-ghost'}`}
              onClick={toggleMute}
              disabled={status !== 'joined'}
              title={muted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {muted ? <MicOff size={16} /> : <Mic size={16} />}
              <span>{muted ? 'Unmute' : 'Mute'}</span>
            </button>
            <button
              type="button"
              className={`voice-control-btn ${cameraEnabled ? 'is-active' : 'btn-ghost'}`}
              onClick={toggleCamera}
              disabled={status !== 'joined' || cameraBusy}
              title={cameraBusy ? 'Changing camera state' : cameraEnabled ? 'Turn off camera' : 'Turn on camera'}
              aria-pressed={cameraEnabled}
            >
              {cameraEnabled ? <VideoOff size={16} /> : <Video size={16} />}
              <span>{cameraBusy ? 'Changing Camera…' : cameraEnabled ? 'Turn Off Camera' : 'Turn On Camera'}</span>
            </button>
            <button
              type="button"
              className="voice-leave-btn voice-control-btn"
              onClick={leaveCall}
              title="Leave call"
            >
              <PhoneOff size={16} />
              <span>Leave Call</span>
            </button>
          </>
        )}
      </footer>
    </section>
  )
}
