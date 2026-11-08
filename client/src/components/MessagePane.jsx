import { useCallback, useEffect, useRef, useState } from 'react'
import { channelApi } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import Avatar from './Avatar.jsx'
import { formatDateTime, autoResize } from '../utils.js'
function mergeMessages(current, incoming) {
  const byId = new Map(current.map(message => [message._id, message]))
  incoming.forEach(message => {
    if (message?._id) byId.set(message._id, message)
  })
  return [...byId.values()].sort(
    (left, right) => new Date(left.sentAt) - new Date(right.sentAt),
  )
}

export default function MessagePane({ target }) {
  // target: { type: 'channel', id, name } | { type: 'dm', id, name }
  const { user, socket } = useAuth()
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [editText, setEditText] = useState('')
  const bottomRef = useRef(null)
  const inputRef = useRef(null)
  const targetKey = `${target?.type ?? ''}:${target?.id ?? ''}`
  const targetKeyRef = useRef(targetKey)
  targetKeyRef.current = targetKey

  const loadMessages = useCallback(async () => {
    if (!target) return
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
    if (!target) return
    setMessages([])
    setLoading(true)
    const requestTargetKey = targetKey
    loadMessages().finally(() => {
      if (targetKeyRef.current === requestTargetKey) setLoading(false)
    })
  }, [target?.type, target?.id, loadMessages])

  useEffect(() => {
    if (!target || !socket) return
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
      if (event?.room?.type !== room.type || event.room.id !== room.id) return
      const message = event.message?._id
        ? event.message
        : { ...event.message, _id: event.message?.id ?? event.messageID }
      if (event.eventType === 'message.deleted') {
        setMessages(previous => previous.filter(item => item._id !== event.messageID))
      } else if (event.eventType === 'message.sent' || event.eventType === 'message.updated') {
        setMessages(previous => mergeMessages(previous, [message]))
      }
    }

    socket.on('connect', joinRoom)
    socket.on('message:event', handleMessageEvent)
    if (socket.connected) joinRoom()

    return () => {
      socket.off('connect', joinRoom)
      socket.off('message:event', handleMessageEvent)
      if (socket.connected) socket.emit('room:leave', room)
    }
  }, [socket, target?.type, target?.id, loadMessages])

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  async function sendMessage() {
    const content = input.trim()
    if (!content || !target) return
    setInput('')
    if (inputRef.current) { inputRef.current.style.height = 'auto' }
    try {
      let msg
      if (target.type === 'channel') {
        msg = await channelApi.sendMessage(target.id, content)
      } else {
        msg = await channelApi.sendDMMessage(target.id, content)
      }
      setMessages(prev => mergeMessages(prev, [msg]))
    } catch (err) {
      alert(err.message)
    }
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
        <span style={{ fontSize: 56 }}>💬</span>
        <h2>Select a channel or conversation</h2>
        <p>Pick something from the sidebar to start chatting.</p>
      </div>
    )
  }

  const myEmail = user?.email

  return (
    <div className="message-area">
      {/* Header */}
      <div className="message-area-header">
        <span className="ch-icon">{target.type === 'channel' ? '#' : '💬'}</span>
        <span>{target.name}</span>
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
                <Avatar name={msg.authorEmail} size={40} />
                <div className="msg-body">
                  <div className="msg-header">
                    <span className="msg-author">{msg.authorEmail}</span>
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
                    <div className="msg-content">{msg.content}</div>
                  )}
                </div>
                {isMe && !isEditing && (
                  <div className="msg-actions">
                    <button title="Edit" onClick={() => { setEditingId(msg._id); setEditText(msg.content) }}>✏️</button>
                    <button className="delete-btn" title="Delete" onClick={() => deleteMsg(msg._id)}>🗑️</button>
                  </div>
                )}
              </div>
            )
          })}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Input bar */}
      <div className="message-input-bar">
        <div className="message-input-wrapper">
          <textarea
            ref={inputRef}
            placeholder={`Message ${target.type === 'channel' ? '#' : ''}${target.name}`}
            value={input}
            rows={1}
            onChange={e => { setInput(e.target.value); autoResize(e.target) }}
            onKeyDown={onKeyDown}
          />
          <button
            className="send-btn"
            disabled={!input.trim()}
            onClick={sendMessage}
            title="Send"
          >
            ➤
          </button>
        </div>
      </div>
    </div>
  )
}
