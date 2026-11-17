import { useCallback, useEffect, useRef, useState } from 'react'
import { FileText, MessageCircle, Paperclip, Pencil, Send, Trash2, Volume2, X } from 'lucide-react'
import { channelApi, serverApi, userApi } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import Avatar from './Avatar.jsx'
import UserProfilePanel from './UserProfilePanel.jsx'
import { formatDateTime, autoResize } from '../utils.js'

const MAX_ATTACHMENTS = 10
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024
const MAX_IMAGE_DIMENSION = 1920

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
    reader.readAsDataURL(file)
  })
}

async function prepareAttachment(file) {
  let preparedFile = file
  let optimized = false
  const canCompress = file.type.startsWith('image/')
    && !['image/gif', 'image/svg+xml'].includes(file.type.toLowerCase())

  if (canCompress && typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file)
    try {
      const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const compressed = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.82))
      if (compressed && compressed.type === 'image/webp' && compressed.size < file.size) {
        const baseName = file.name.replace(/\.[^.]+$/, '')
        preparedFile = new File([compressed], `${baseName}.webp`, {
          type: 'image/webp',
          lastModified: file.lastModified,
        })
        optimized = true
      }
    } finally {
      bitmap.close()
    }
  }

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    name: preparedFile.name,
    type: preparedFile.type || 'application/octet-stream',
    size: preparedFile.size,
    data: await readAsDataURL(preparedFile),
    path: file.webkitRelativePath || '',
    isImage: preparedFile.type.startsWith('image/'),
    optimized,
    previewUrl: preparedFile.type.startsWith('image/')
      ? URL.createObjectURL(preparedFile)
      : '',
  }
}

function mergeMessages(current, incoming) {
  const byId = new Map(current.map(message => [message._id, message]))
  incoming.forEach(message => {
    if (message?._id) byId.set(message._id, message)
  })
  return [...byId.values()].sort(
    (left, right) => new Date(left.sentAt) - new Date(right.sentAt),
  )
}

export default function MessagePane({ target, onStartVoice, activeVoiceTarget, serverID }) {
  // target: { type: 'channel', id, name } | { type: 'dm', id, name }
  const { user, socket } = useAuth()
  const [messages, setMessages] = useState([])
  const [typingUsers, setTypingUsers] = useState([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [editText, setEditText] = useState('')
  const [attachments, setAttachments] = useState([])
  const [processingAttachments, setProcessingAttachments] = useState(false)
  const [sending, setSending] = useState(false)
  const [profileTarget, setProfileTarget] = useState(null)
  const [serverNicknames, setServerNicknames] = useState({})
  const [dmUserNames, setDmUserNames] = useState({})
  const bottomRef = useRef(null)
  const inputRef = useRef(null)
  const fileInputRef = useRef(null)
  const attachmentsRef = useRef(attachments)
  attachmentsRef.current = attachments
  const targetKey = `${target?.type ?? ''}:${target?.id ?? ''}`
  const targetKeyRef = useRef(targetKey)
  targetKeyRef.current = targetKey

  useEffect(() => () => {
    attachmentsRef.current.forEach(attachment => {
      if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl)
    })
  }, [])

  // Load server member nicknames when viewing a server channel
  useEffect(() => {
    if (!serverID) {
      setServerNicknames({})
      return
    }
    serverApi.listMembers(serverID)
      .then(members => {
        const map = {}
        members.forEach(m => { map[m.email] = m.nickName || m.email })
        setServerNicknames(map)
      })
      .catch(() => {})
  }, [serverID])

  // Load DM user profiles when in DM
  useEffect(() => {
    if (target?.type !== 'dm' || !target?.id) return
    channelApi.listConversations()
      .then(convs => {
        const conv = convs.find(c => c._id === target.id)
        if (!conv?.participantEmails) return
        conv.participantEmails.forEach(email => {
          userApi.getProfile(email)
            .then(p => {
              setDmUserNames(prev => ({
                ...prev,
                [email]: p.discordName || p.fullName || email,
              }))
            })
            .catch(() => {})
        })
      })
      .catch(() => {})
  }, [target?.type, target?.id])

  const loadMessages = useCallback(async () => {
    if (!target || target.type === 'voice') return
    const requestTargetKey = targetKey
    try {
      const msgs = target.type === 'channel'
        ? await channelApi.listMessages(target.id)
        : await channelApi.listDMMessages(target.id)
      const items = Array.isArray(msgs) ? msgs : msgs?.items
      if (targetKeyRef.current === requestTargetKey && Array.isArray(items)) {
        setMessages(previous => mergeMessages(previous, items))
      }
    } catch {/* ignore during polling */ }
  }, [target?.type, target?.id, targetKey])

  useEffect(() => {
    if (!target || target.type === 'voice') {
      setMessages([])
      setLoading(false)
      return
    }
    setMessages([])
    setLoading(true)
    const requestTargetKey = targetKey
    loadMessages().finally(() => {
      if (targetKeyRef.current === requestTargetKey) setLoading(false)
    })
  }, [target?.type, target?.id, loadMessages])

  useEffect(() => {
    if (!target || target.type === 'voice' || !socket) return
    const room = { type: target.type === 'dm' ? 'dm' : 'channel', id: target.id }

    const joinRoom = () => {
      socket.emit('room:join', room, response => {
        if (!response?.ok) {
          console.error('Unable to join Socket.IO message room:', response?.error)
          return
        }
        void loadMessages()
      })
    }

    const handleMessageEvent = event => {
      if (event?.eventType === 'message.author-updated' && (!serverID || event.serverID === serverID)) {
        setServerNicknames(prev => ({
          ...prev,
          [event.authorEmail]: event.nickName,
        }))
        setMessages(prev => prev.map(m =>
          m.authorEmail === event.authorEmail
            ? { ...m, authorNickName: event.nickName, authorName: event.nickName }
            : m
        ))
        return
      }
      if (event?.room?.type !== room.type || event.room.id !== room.id) return
      const message = event.message?._id
        ? event.message
        : { ...event.message, _id: event.message?.id ?? event.messageID }
      if (event.eventType === 'message.deleted') {
        setMessages(previous => previous.filter(item => item._id !== event.messageID))
      } else if (event.eventType === 'message.sent' || event.eventType === 'message.updated') {
        setMessages(previous => mergeMessages(previous, [message]))
        if (message.attachments?.some(attachment => !attachment.data)) void loadMessages()
      }
    }
    const handleServerEvent = event => {
      if (event?.eventType === 'server.nickname-changed' && event.serverID === serverID) {
        setServerNicknames(prev => ({
          ...prev,
          [event.targetEmail]: event.nickName,
        }))
        setMessages(prev => prev.map(m =>
          m.authorEmail === event.targetEmail
            ? { ...m, authorNickName: event.nickName, authorName: event.nickName }
            : m
        ))
      }
    }
    const handleTypingEvent = event => {
      if (event?.email === user?.email) return
      setTypingUsers(previous => event.isTyping
        ? previous.includes(event.email) ? previous : [...previous, event.email]
        : previous.filter(email => email !== event.email))
    }

    socket.on('connect', joinRoom)
    socket.on('message:event', handleMessageEvent)
    socket.on('server:event', handleServerEvent)
    socket.on('activity:typing', handleTypingEvent)
    if (socket.connected) joinRoom()

    return () => {
      socket.off('connect', joinRoom)
      socket.off('message:event', handleMessageEvent)
      socket.off('server:event', handleServerEvent)
      socket.off('activity:typing', handleTypingEvent)
      if (socket.connected) socket.emit('room:leave', room)
      setTypingUsers([])
    }
  }, [socket, target?.type, target?.id, loadMessages, user?.email, serverID])

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, typingUsers.length])

  function handleInputChange(event) {
    const value = event.target.value
    setInput(value)
    autoResize(event.target)
    if (socket?.connected && target.type !== 'voice') {
      socket.emit('activity:typing', {
        type: target.type === 'dm' ? 'dm' : 'channel',
        id: target.id,
        isTyping: Boolean(value.trim()),
      })
    }
  }

  async function sendMessage() {
    const content = input.trim()
    if ((!content && !attachments.length) || !target || sending || processingAttachments) return
    if (socket?.connected && target.type !== 'voice') {
      socket.emit('activity:typing', {
        type: target.type === 'dm' ? 'dm' : 'channel',
        id: target.id,
        isTyping: false,
      })
    }
    setSending(true)
    try {
      let msg
      const uploadAttachments = attachments.map(({ name, type, size, data, path }) => ({
        name, type, size, data, path,
      }))
      if (target.type === 'channel') {
        msg = await channelApi.sendMessage(target.id, content, uploadAttachments)
      } else {
        msg = await channelApi.sendDMMessage(target.id, content, uploadAttachments)
      }

      setMessages(prev => mergeMessages(prev, [msg]))
      setInput('')
      attachments.forEach(attachment => {
        if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl)
      })
      setAttachments([])
      if (inputRef.current) inputRef.current.style.height = 'auto'
    } catch (err) {
      alert(err.message)
    } finally {
      setSending(false)
    }
  }

  async function addAttachments(fileList) {
    const files = Array.from(fileList)
    if (!files.length) return
    if (attachments.length + files.length > MAX_ATTACHMENTS) {
      alert(`You can attach up to ${MAX_ATTACHMENTS} files per message.`)
      return
    }

    setProcessingAttachments(true)
    const prepared = []
    try {
      for (const file of files) {
        if (file.size > 25 * 1024 * 1024) {
          throw new Error(`${file.name} exceeds the 25 MB per-file limit.`)
        }
        prepared.push(await prepareAttachment(file))
      }
      const totalBytes = [...attachments, ...prepared].reduce((total, file) => total + file.size, 0)
      if (totalBytes > MAX_ATTACHMENT_BYTES) {
        throw new Error('Attachments cannot exceed 8 MB total after image compression.')
      }
      setAttachments(current => [...current, ...prepared])
    } catch (error) {
      prepared.forEach(file => {
        if (file.previewUrl) URL.revokeObjectURL(file.previewUrl)
      })
      alert(error.message)
    } finally {
      setProcessingAttachments(false)
    }
  }

  function removeAttachment(id) {
    setAttachments(current => {
      const removed = current.find(attachment => attachment.id === id)
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl)
      return current.filter(attachment => attachment.id !== id)
    })
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  async function deleteMsg(msgId) {
    if (!confirm('Delete this message?')) return
    try {
      await channelApi.deleteMessage(msgId)
      setMessages(prev => prev.filter(m => m._id !== msgId))
    } catch (err) {
      alert(err.message)
    }
  }

  async function submitEdit(msgId) {
    const content = editText.trim()
    if (!content) return
    try {
      const updated = await channelApi.editMessage(msgId, content)
      setMessages(prev => prev.map(m => m._id === msgId ? { ...m, content: updated.content } : m))
      setEditingId(null)
    } catch (err) {
      alert(err.message)
    }
  }

  if (!target) {
    return (
      <div className="welcome-screen">
        <MessageCircle className="welcome-icon" aria-hidden="true" size={56} />
        <h2>Select a channel or conversation</h2>
        <p>Pick something from the sidebar to start chatting.</p>
      </div>
    )
  }

  if (target.type === 'voice') {
    return (
      <div className="message-area">
        <div className="message-area-header">
          <span className="ch-icon"><Volume2 aria-hidden="true" size={20} /></span>
          <span>{target.name}</span>
        </div>
        <div className="voice-channel-intro">
          <Volume2 aria-hidden="true" size={48} />
          <h2>{target.name}</h2>
          <p>Join the voice chat to talk with everyone in this channel.</p>
        </div>
      </div>
    )
  }

  const myEmail = user?.email
  const isInVoiceCall = activeVoiceTarget?.type === target.type
    && activeVoiceTarget?.id === target.id

  const getAuthorDisplayName = (msg) => {
    if (target?.type === 'channel') {
      return msg.authorNickName || msg.authorName || serverNicknames[msg.authorEmail] || msg.authorEmail
    }
    return msg.authorNickName || msg.authorName || dmUserNames[msg.authorEmail] || (msg.authorEmail === myEmail ? (user?.discordName || user?.fullName || 'You') : msg.authorEmail)
  }

  return (
    <div className="message-area">
      {/* Header */}
      <div className="message-area-header">
        <span className="ch-icon">
          {target.type === 'channel' ? '#' : <MessageCircle aria-hidden="true" size={20} />}
        </span>
        <span>{target.name}</span>
        {target.type === 'dm' && (
          <button
            type="button"
            className="voice-call-start-btn"
            onClick={() => onStartVoice(target)}
            disabled={isInVoiceCall}
            title={isInVoiceCall ? 'You are in this voice call' : 'Start or join a voice call'}
          >
            {isInVoiceCall ? 'In voice call' : 'Voice call'}
          </button>
        )}
      </div>

      {/* Message list */}
      <div className="message-list">
        {loading && <div className="loading">Loading messages…</div>}
        <div className="message-list-inner">
          {messages.map((msg) => {
            const isMe = msg.authorEmail === myEmail
            const isEditing = editingId === msg._id
            return (
              <div key={msg._id} className="message-group">
                <div
                  style={{ cursor: 'pointer' }}
                  onClick={() => setProfileTarget(msg.authorEmail)}
                >
                  <Avatar name={msg.authorEmail} size={40} />
                </div>
                <div className="msg-body">
                  <div className="msg-header">
                    <span className="msg-author">{getAuthorDisplayName(msg)}</span>
                    <span className="msg-time">{formatDateTime(msg.sentAt)}</span>
                  </div>
                  {isEditing ? (
                    <>
                      <textarea
                        className="msg-edit-input"
                        value={editText}
                        onChange={e => setEditText(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitEdit(msg._id) }
                          if (e.key === 'Escape') setEditingId(null)
                        }}
                        rows={1}
                        autoFocus
                      />
                      <div className="msg-edit-hint">
                        <span>Enter</span> to save · <span>Esc</span> to cancel
                      </div>
                    </>
                  ) : (
                    <>
                      {msg.content && <div className="msg-content">{msg.content}</div>}
                      {msg.attachments?.length > 0 && (
                        <div className="message-attachments">
                          {msg.attachments.map((attachment, index) => (
                            <a
                              className={`message-attachment${attachment.type?.startsWith('image/') ? ' image-attachment' : ''}`}
                              href={attachment.data || undefined}
                              download={attachment.name}
                              key={`${attachment.name}-${index}`}
                            >
                              {attachment.type?.startsWith('image/') && attachment.data && (
                                <img src={attachment.data} alt={attachment.name} loading="lazy" />
                              )}
                              <span className="attachment-name">
                                {attachment.data ? (attachment.path || attachment.name) : 'Loading attachment…'}
                              </span>
                              <span className="attachment-size">{formatFileSize(attachment.size)}</span>
                            </a>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
                {isMe && !isEditing && (
                  <div className="msg-actions">
                    <button title="Edit" aria-label="Edit message" onClick={() => { setEditingId(msg._id); setEditText(msg.content) }}>
                      <Pencil aria-hidden="true" size={14} />
                    </button>
                    <button className="delete-btn" title="Delete" aria-label="Delete message" onClick={() => deleteMsg(msg._id)}>
                      <Trash2 aria-hidden="true" size={14} />
                    </button>
                  </div>
                )}
              </div>
            )
          })}
          {typingUsers.length > 0 && (
            <div className="typing-indicator" aria-live="polite">
              {typingUsers.length === 1
                ? `${serverNicknames[typingUsers[0]] || dmUserNames[typingUsers[0]] || typingUsers[0]} is typing…`
                : `${typingUsers.length} people are typing…`}
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Input bar */}
      <div className="message-input-bar">
        {attachments.length > 0 && (
          <div className="attachment-previews">
            {attachments.map(attachment => (
              <div className="attachment-preview" key={attachment.id}>
                {attachment.isImage
                  ? <img src={attachment.previewUrl} alt={attachment.name} />
                  : <FileText className="file-preview-icon" aria-hidden="true" size={28} />}
                <div className="attachment-preview-info">
                  <span className="attachment-name" title={attachment.path || attachment.name}>
                    {attachment.path || attachment.name}
                  </span>
                  <span className="attachment-size">
                    {attachment.isImage ? (attachment.optimized ? 'HD compressed · ' : 'Original · ') : ''}
                    {formatFileSize(attachment.size)}
                  </span>
                </div>
                <button
                  type="button"
                  className="remove-attachment"
                  onClick={() => removeAttachment(attachment.id)}
                  aria-label={`Remove ${attachment.name}`}
                ><X aria-hidden="true" size={14} /></button>
              </div>
            ))}
          </div>
        )}
        {processingAttachments && <div className="attachment-status">Preparing files and optimizing images…</div>}
        <input
          ref={fileInputRef}
          className="file-picker"
          type="file"
          multiple
          onChange={event => {
            void addAttachments(event.target.files)
            event.target.value = ''
          }}
        />
        <div className="message-input-wrapper">
          <button
            type="button"
            className="attach-btn"
            title="Attach files"
            aria-label="Attach files"
            disabled={processingAttachments || sending}
            onClick={() => fileInputRef.current?.click()}
          ><Paperclip aria-hidden="true" size={18} /></button>
          <textarea
            ref={inputRef}
            placeholder={`Message ${target.type === 'channel' ? '#' : ''}${target.name}`}
            value={input}
            rows={1}
            onChange={handleInputChange}
            onKeyDown={onKeyDown}
          />
          <button
            className="send-btn"
            disabled={(!input.trim() && !attachments.length) || processingAttachments || sending}
            onClick={sendMessage}
            title="Send"
          >{sending ? '…' : <Send aria-hidden="true" size={18} />}</button>
        </div>
      </div>

      {profileTarget && (
        <UserProfilePanel
          email={profileTarget}
          serverID={target?.type === 'channel' ? serverID : null}
          onClose={() => setProfileTarget(null)}
        />
      )}
    </div>
  )
}
