import { useEffect, useRef, useState } from 'react'
import {
  Check,
  FileText,
  FolderUp,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Pencil,
  Search,
  Send,
  Settings,
  Trash2,
  Upload,
  UserCog,
  Users,
  X,
} from 'lucide-react'
import { serverApi, channelApi, userApi } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import Avatar from './Avatar.jsx'
import {
  formatFileSize,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  MAX_FILE_BYTES,
  prepareAttachment,
} from '../utils.js'

export default function SettingConsole({
  isOpen,
  context = 'server', // 'server' | 'dm'
  initialTab,
  onClose,
  serverID,
  serverName,
  isCreator,
  selectedTarget,
  onServerNameUpdated,
  onStageAttachments,
  dmNames = {},
  onUpdateDmName,
}) {
  const { user, presence } = useAuth()
  const defaultTab = initialTab || (context === 'server' ? 'folder-upload' : 'folder-upload')
  const [activeTab, setActiveTab] = useState(defaultTab)

  // Server Name state
  const [nameInput, setNameInput] = useState(serverName || '')
  const [savingServerName, setSavingServerName] = useState(false)
  const [serverNameSuccess, setServerNameSuccess] = useState('')
  const [serverNameError, setServerNameError] = useState('')

  // Members state
  const [members, setMembers] = useState([])
  const [loadingMembers, setLoadingMembers] = useState(false)
  const [memberSearch, setMemberSearch] = useState('')
  const [editingEmail, setEditingEmail] = useState(null)
  const [memberNickInput, setMemberNickInput] = useState('')
  const [savingNick, setSavingNick] = useState(false)
  const [nickFeedback, setNickFeedback] = useState({ email: null, error: '', success: '' })

  // Folder Upload state
  const [folderFiles, setFolderFiles] = useState([])
  const [folderName, setFolderName] = useState('')
  const [processingFolder, setProcessingFolder] = useState(false)
  const [folderError, setFolderError] = useState('')
  const [folderMessage, setFolderMessage] = useState('')
  const [sendingFolder, setSendingFolder] = useState(false)
  const [folderSuccess, setFolderSuccess] = useState('')
  const [fileFilter, setFileFilter] = useState('')
  const folderInputRef = useRef(null)
  const fileInputRef = useRef(null)

  // DM Nickname state
  const [dmParticipants, setDmParticipants] = useState([])
  const [loadingDm, setLoadingDm] = useState(false)
  const [editingDmEmail, setEditingDmEmail] = useState(null)
  const [dmNickInput, setDmNickInput] = useState('')
  const [dmFeedback, setDmFeedback] = useState({ error: '', success: '' })

  // Sync tab when initialTab changes
  useEffect(() => {
    if (initialTab) setActiveTab(initialTab)
    else setActiveTab(context === 'server' ? 'folder-upload' : 'folder-upload')
  }, [initialTab, context])

  // Sync serverName
  useEffect(() => {
    setNameInput(serverName || '')
  }, [serverName])

  // Load members when in server context and tab is active
  useEffect(() => {
    if (context !== 'server' || !serverID || !isOpen) return
    setLoadingMembers(true)
    serverApi.listMembers(serverID)
      .then(data => setMembers(Array.isArray(data) ? data : []))
      .catch(() => setMembers([]))
      .finally(() => setLoadingMembers(false))
  }, [context, serverID, isOpen])

  // Load DM conversation participants when in DM context
  useEffect(() => {
    if (context !== 'dm' || !isOpen) return
    setLoadingDm(true)
    channelApi.listConversations()
      .then(async convs => {
        const activeConv = selectedTarget?.type === 'dm'
          ? convs.find(c => c._id === selectedTarget.id)
          : convs[0]
        if (!activeConv || !activeConv.participantEmails) {
          setDmParticipants([])
          return
        }
        const profiles = await Promise.all(
          activeConv.participantEmails.map(async email => {
            try {
              const p = await userApi.getProfile(email)
              return { email, ...p }
            } catch {
              return { email, fullName: email }
            }
          })
        )
        setDmParticipants(profiles)
      })
      .catch(() => setDmParticipants([]))
      .finally(() => setLoadingDm(false))
  }, [context, isOpen, selectedTarget])

  // Clean preview URLs when folderFiles changes or on unmount
  useEffect(() => () => {
    folderFiles.forEach(f => {
      if (f.previewUrl) URL.revokeObjectURL(f.previewUrl)
    })
  }, [folderFiles])

  if (!isOpen) return null

  // ─── Server Name Handlers ──────────────────────────────────────────
  async function handleSaveServerName(e) {
    e?.preventDefault()
    const trimmed = nameInput.trim()
    if (!trimmed) {
      setServerNameError('Server name cannot be empty.')
      return
    }
    setSavingServerName(true)
    setServerNameError('')
    setServerNameSuccess('')
    try {
      await serverApi.update(serverID, { serverName: trimmed })
      setServerNameSuccess('Server name updated successfully!')
      if (onServerNameUpdated) onServerNameUpdated(trimmed)
    } catch (err) {
      setServerNameError(err.message || 'Failed to update server name.')
    } finally {
      setSavingServerName(false)
    }
  }

  // ─── Members & Nicknames Handlers ──────────────────────────────────
  async function handleSaveMemberNickname(targetEmail) {
    const trimmed = memberNickInput.trim()
    if (!trimmed) {
      setNickFeedback({ email: targetEmail, error: 'Nickname cannot be empty.', success: '' })
      return
    }
    setSavingNick(true)
    setNickFeedback({ email: targetEmail, error: '', success: '' })
    try {
      await serverApi.updateMemberNickname(serverID, targetEmail, trimmed)
      setMembers(prev => prev.map(m => m.email === targetEmail ? { ...m, nickName: trimmed } : m))
      setNickFeedback({ email: targetEmail, error: '', success: 'Nickname updated!' })
      setEditingEmail(null)
    } catch (err) {
      setNickFeedback({ email: targetEmail, error: err.message || 'Failed to update nickname.', success: '' })
    } finally {
      setSavingNick(false)
    }
  }

  // ─── Folder Upload Handlers ─────────────────────────────────────────
  async function handleFolderSelection(fileList) {
    const rawFiles = Array.from(fileList || [])
    if (!rawFiles.length) return
    setFolderError('')
    setFolderSuccess('')

    // Detect folder root name from webkitRelativePath
    const samplePath = rawFiles[0].webkitRelativePath || ''
    const detectedFolder = samplePath ? samplePath.split('/')[0] : 'Uploaded Files'
    setFolderName(detectedFolder)

    if (rawFiles.length > MAX_ATTACHMENTS) {
      setFolderError(`A maximum of ${MAX_ATTACHMENTS} files can be staged per bundle. You selected ${rawFiles.length} files. Please select a smaller folder or remove unwanted files.`)
    }

    setProcessingFolder(true)
    const prepared = []
    try {
      for (const file of rawFiles) {
        if (file.size > MAX_FILE_BYTES) {
          throw new Error(`${file.name} exceeds the 25 MB per-file limit.`)
        }
        prepared.push(await prepareAttachment(file))
      }
      const totalBytes = prepared.reduce((total, f) => total + f.size, 0)
      if (totalBytes > MAX_ATTACHMENT_BYTES) {
        throw new Error(`Total folder size (${formatFileSize(totalBytes)}) exceeds the 8 MB upload limit after compression.`)
      }
      setFolderFiles(prepared)
    } catch (err) {
      prepared.forEach(f => {
        if (f.previewUrl) URL.revokeObjectURL(f.previewUrl)
      })
      setFolderError(err.message || 'Failed to process folder.')
    } finally {
      setProcessingFolder(false)
    }
  }

  function handleRemoveFile(id) {
    setFolderFiles(current => {
      const removed = current.find(f => f.id === id)
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl)
      return current.filter(f => f.id !== id)
    })
  }

  function handleClearFolder() {
    folderFiles.forEach(f => {
      if (f.previewUrl) URL.revokeObjectURL(f.previewUrl)
    })
    setFolderFiles([])
    setFolderName('')
    setFolderError('')
    setFolderSuccess('')
  }

  function handleStageToMessage() {
    if (!folderFiles.length) return
    if (onStageAttachments) {
      onStageAttachments(folderFiles)
    }
    onClose()
  }

  async function handleSendFolderNow() {
    if (!folderFiles.length || !selectedTarget || selectedTarget.type === 'voice') {
      setFolderError('Select a valid text channel or direct message to send this folder.')
      return
    }
    setSendingFolder(true)
    setFolderError('')
    setFolderSuccess('')
    try {
      const uploadAttachments = folderFiles.map(({ name, type, size, data, path }) => ({
        name, type, size, data, path,
      }))
      const content = folderMessage.trim() || `📁 Uploaded folder: **${folderName || 'bundle'}** (${folderFiles.length} files)`
      if (selectedTarget.type === 'channel') {
        await channelApi.sendMessage(selectedTarget.id, content, uploadAttachments)
      } else {
        await channelApi.sendDMMessage(selectedTarget.id, content, uploadAttachments)
      }
      setFolderSuccess(`Folder "${folderName}" sent successfully!`)
      handleClearFolder()
      setFolderMessage('')
      setTimeout(() => {
        onClose()
      }, 1200)
    } catch (err) {
      setFolderError(err.message || 'Failed to send folder.')
    } finally {
      setSendingFolder(false)
    }
  }

  // ─── DM Nickname Handlers ──────────────────────────────────────────
  function handleSaveDmNickname(targetEmail) {
    const trimmed = dmNickInput.trim()
    if (!trimmed) {
      setDmFeedback({ error: 'Nickname cannot be empty.', success: '' })
      return
    }
    if (onUpdateDmName) {
      onUpdateDmName(targetEmail, trimmed)
    }
    setDmFeedback({ error: '', success: `Nickname updated for ${targetEmail}!` })
    setEditingDmEmail(null)
  }

  const totalFolderBytes = folderFiles.reduce((sum, f) => sum + f.size, 0)
  const filteredFiles = fileFilter
    ? folderFiles.filter(f => (f.path || f.name).toLowerCase().includes(fileFilter.toLowerCase()))
    : folderFiles

  return (
    <div className="settings-console-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="settings-console-modal" role="dialog" aria-modal="true">
        {/* Sidebar / Sector Navigation */}
        <div className="settings-console-sidebar">
          <div className="settings-console-brand">
            <Settings size={20} className="settings-brand-icon" />
            <span>{context === 'server' ? 'Server Console' : 'DM Console'}</span>
          </div>

          <div className="settings-console-nav">
            <div className="settings-nav-section-label">Management Sectors</div>

            <button
              type="button"
              className={`settings-nav-item ${activeTab === 'folder-upload' ? 'active' : ''}`}
              onClick={() => setActiveTab('folder-upload')}
            >
              <FolderUp size={18} />
              <span>Folders Uploading</span>
            </button>

            {context === 'server' && (
              <>
                <button
                  type="button"
                  className={`settings-nav-item ${activeTab === 'server-name' ? 'active' : ''}`}
                  onClick={() => setActiveTab('server-name')}
                >
                  <Settings size={18} />
                  <span>Server Name</span>
                </button>

                <button
                  type="button"
                  className={`settings-nav-item ${activeTab === 'members-nickname' ? 'active' : ''}`}
                  onClick={() => setActiveTab('members-nickname')}
                >
                  <Users size={18} />
                  <span>Members & Nicknames</span>
                </button>
              </>
            )}

            {context === 'dm' && (
              <button
                type="button"
                className={`settings-nav-item ${activeTab === 'dm-nickname' ? 'active' : ''}`}
                onClick={() => setActiveTab('dm-nickname')}
              >
                <UserCog size={18} />
                <span>Contact Nicknames</span>
              </button>
            )}
          </div>

          <div className="settings-console-footer">
            <span className="settings-user-info">Logged in as {user?.email}</span>
          </div>
        </div>

        {/* Content Sector Area */}
        <div className="settings-console-content">
          <div className="settings-console-header">
            <div className="settings-header-titles">
              <h2>
                {activeTab === 'folder-upload' && 'Folders Upload Management'}
                {activeTab === 'server-name' && "Adjust Server's Name"}
                {activeTab === 'members-nickname' && "Members' Nicknames"}
                {activeTab === 'dm-nickname' && 'Direct Message Contact Nicknames'}
              </h2>
              <p className="settings-header-subtitle">
                {activeTab === 'folder-upload' && 'Upload and inspect entire folder hierarchies with path retention and compression before sending.'}
                {activeTab === 'server-name' && 'Change the public server display name and review server metadata.'}
                {activeTab === 'members-nickname' && 'Manage server-specific nicknames for all community members.'}
                {activeTab === 'dm-nickname' && 'Adjust custom contact nicknames and review participant profiles.'}
              </p>
            </div>
            <button
              type="button"
              className="settings-close-btn"
              onClick={onClose}
              title="Close Console"
              aria-label="Close Console"
            >
              <X size={20} />
            </button>
          </div>

          <div className="settings-sector-body">
            {/* ══════════════ SECTOR: FOLDER UPLOADING ══════════════ */}
            {activeTab === 'folder-upload' && (
              <div className="sector-folder-upload">
                <input
                  ref={folderInputRef}
                  type="file"
                  webkitdirectory=""
                  directory=""
                  multiple
                  style={{ display: 'none' }}
                  onChange={e => {
                    handleFolderSelection(e.target.files)
                    e.target.value = ''
                  }}
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  style={{ display: 'none' }}
                  onChange={e => {
                    handleFolderSelection(e.target.files)
                    e.target.value = ''
                  }}
                />

                {folderError && <div className="settings-alert alert-error">{folderError}</div>}
                {folderSuccess && <div className="settings-alert alert-success">{folderSuccess}</div>}

                {/* Upload Action / Dropzone */}
                {folderFiles.length === 0 ? (
                  <div
                    className="folder-upload-dropzone"
                    onDragOver={e => e.preventDefault()}
                    onDrop={e => {
                      e.preventDefault()
                      if (e.dataTransfer?.files) handleFolderSelection(e.dataTransfer.files)
                    }}
                  >
                    <div className="folder-dropzone-icon">
                      <FolderUp size={56} />
                    </div>
                    <h3>Upload Folder Preserving Structure</h3>
                    <p>Select a folder from your disk. All subfolders and relative paths are preserved.</p>
                    <div className="folder-dropzone-actions">
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => folderInputRef.current?.click()}
                        disabled={processingFolder}
                      >
                        <FolderUp size={16} /> Choose Folder
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={processingFolder}
                      >
                        <Upload size={16} /> Choose Multiple Files
                      </button>
                    </div>
                    {processingFolder && (
                      <div className="folder-processing-indicator">
                        <Loader2 size={18} className="spin-icon" />
                        <span>Scanning folder & optimizing assets…</span>
                      </div>
                    )}
                  </div>
                ) : (
                  /* Staged Folder Management View */
                  <div className="folder-staged-container">
                    <div className="folder-summary-bar">
                      <div className="folder-summary-info">
                        <span className="folder-root-title">📁 {folderName}</span>
                        <span className="folder-stats-pill">
                          {folderFiles.length} file{folderFiles.length !== 1 ? 's' : ''} · {formatFileSize(totalFolderBytes)}
                        </span>
                        {totalFolderBytes <= MAX_ATTACHMENT_BYTES ? (
                          <span className="folder-status-pill ok">Size OK</span>
                        ) : (
                          <span className="folder-status-pill error">Over 8 MB limit</span>
                        )}
                      </div>
                      <div className="folder-summary-actions">
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() => folderInputRef.current?.click()}
                          title="Select a different folder"
                        >
                          <FolderUp size={15} /> Change Folder
                        </button>
                        <button
                          type="button"
                          className="btn-danger-outline"
                          onClick={handleClearFolder}
                          title="Clear all staged files"
                        >
                          <Trash2 size={15} /> Clear
                        </button>
                      </div>
                    </div>

                    <div className="folder-filter-bar">
                      <Search size={16} className="filter-search-icon" />
                      <input
                        type="text"
                        placeholder="Search files in folder…"
                        value={fileFilter}
                        onChange={e => setFileFilter(e.target.value)}
                      />
                      {fileFilter && (
                        <button type="button" className="filter-clear-btn" onClick={() => setFileFilter('')}>
                          <X size={14} />
                        </button>
                      )}
                    </div>

                    <div className="folder-file-tree">
                      {filteredFiles.map(file => (
                        <div key={file.id} className="folder-tree-item">
                          <div className="folder-item-leading">
                            {file.isImage ? (
                              file.previewUrl ? (
                                <img src={file.previewUrl} alt={file.name} className="folder-item-thumb" />
                              ) : (
                                <ImageIcon size={20} className="folder-file-icon image" />
                              )
                            ) : (
                              <FileText size={20} className="folder-file-icon doc" />
                            )}
                          </div>
                          <div className="folder-item-details">
                            <span className="folder-item-path" title={file.path || file.name}>
                              {file.path || file.name}
                            </span>
                            <span className="folder-item-meta">
                              {formatFileSize(file.size)}
                              {file.optimized && ' · compressed webp'}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="folder-item-remove-btn"
                            title="Exclude file"
                            aria-label={`Remove ${file.name}`}
                            onClick={() => handleRemoveFile(file.id)}
                          >
                            <X size={15} />
                          </button>
                        </div>
                      ))}
                      {filteredFiles.length === 0 && (
                        <div className="folder-tree-empty">No files match your search.</div>
                      )}
                    </div>

                    {/* Dispatch options */}
                    <div className="folder-dispatch-section">
                      <label className="folder-dispatch-label">
                        Destination: <strong>{selectedTarget ? `${selectedTarget.type === 'channel' ? '#' : ''}${selectedTarget.name}` : 'None selected'}</strong>
                      </label>
                      <input
                        type="text"
                        className="folder-caption-input"
                        placeholder="Optional comment to accompany this folder…"
                        value={folderMessage}
                        onChange={e => setFolderMessage(e.target.value)}
                      />
                      <div className="folder-dispatch-actions">
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={handleStageToMessage}
                          title="Attach files to message composer in the main panel"
                        >
                          <Paperclip size={16} /> Stage into Message Composer
                        </button>
                        <button
                          type="button"
                          className="btn-confirm"
                          onClick={handleSendFolderNow}
                          disabled={sendingFolder || !selectedTarget || selectedTarget.type === 'voice' || totalFolderBytes > MAX_ATTACHMENT_BYTES}
                          title="Directly send this folder"
                        >
                          {sendingFolder ? <Loader2 size={16} className="spin-icon" /> : <Send size={16} />}
                          {sendingFolder ? 'Sending…' : 'Send Folder Now'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ══════════════ SECTOR: SERVER NAME ══════════════ */}
            {activeTab === 'server-name' && context === 'server' && (
              <div className="sector-server-name">
                <form onSubmit={handleSaveServerName} className="settings-form">
                  {serverNameError && <div className="settings-alert alert-error">{serverNameError}</div>}
                  {serverNameSuccess && <div className="settings-alert alert-success">{serverNameSuccess}</div>}

                  <div className="settings-field-group">
                    <label htmlFor="server-name-input">Server Name</label>
                    <input
                      id="server-name-input"
                      type="text"
                      className="settings-text-input"
                      value={nameInput}
                      onChange={e => setNameInput(e.target.value)}
                      disabled={!isCreator || savingServerName}
                      placeholder="Enter server name"
                    />
                    <span className="field-hint">
                      {isCreator
                        ? 'Changing the server name will update it for all members in real-time.'
                        : 'Only the server owner has permission to rename this server.'}
                    </span>
                  </div>

                  <div className="settings-meta-box">
                    <div className="meta-row">
                      <span className="meta-label">Server ID</span>
                      <span className="meta-value monospace">{serverID}</span>
                    </div>
                    <div className="meta-row">
                      <span className="meta-label">Your Ownership</span>
                      <span className="meta-value">{isCreator ? '👑 Server Owner' : 'Member'}</span>
                    </div>
                  </div>

                  {isCreator && (
                    <div className="settings-form-actions">
                      <button
                        type="submit"
                        className="btn-confirm"
                        disabled={savingServerName || !nameInput.trim() || nameInput.trim() === serverName}
                      >
                        {savingServerName ? 'Saving Changes…' : 'Save Changes'}
                      </button>
                    </div>
                  )}
                </form>
              </div>
            )}

            {/* ══════════════ SECTOR: MEMBERS & NICKNAMES ══════════════ */}
            {activeTab === 'members-nickname' && context === 'server' && (
              <div className="sector-members-nickname">
                <div className="members-search-wrapper">
                  <Search size={16} className="filter-search-icon" />
                  <input
                    type="text"
                    placeholder="Filter members by nickname or email…"
                    value={memberSearch}
                    onChange={e => setMemberSearch(e.target.value)}
                  />
                  {memberSearch && (
                    <button type="button" className="filter-clear-btn" onClick={() => setMemberSearch('')}>
                      <X size={14} />
                    </button>
                  )}
                </div>

                {nickFeedback.error && <div className="settings-alert alert-error">{nickFeedback.error}</div>}
                {nickFeedback.success && <div className="settings-alert alert-success">{nickFeedback.success}</div>}

                {loadingMembers ? (
                  <div className="settings-loading-state">
                    <Loader2 size={24} className="spin-icon" />
                    <span>Loading server members…</span>
                  </div>
                ) : (
                  <div className="members-settings-list">
                    {members
                      .filter(m =>
                        (m.nickName || '').toLowerCase().includes(memberSearch.toLowerCase()) ||
                        (m.email || '').toLowerCase().includes(memberSearch.toLowerCase())
                      )
                      .map(m => {
                        const isMe = m.email === user?.email
                        const isEditing = editingEmail === m.email
                        return (
                          <div key={m.email} className={`member-setting-row ${isMe ? 'is-me' : ''}`}>
                            <div className="member-row-avatar">
                              <Avatar
                                name={m.nickName || m.email}
                                size={36}
                                status={presence[m.email] ?? 'offline'}
                              />
                            </div>
                            <div className="member-row-info">
                              <div className="member-row-name-line">
                                <span className="member-display-name">{m.nickName || m.email}</span>
                                {m.isCreator && <span className="member-role-badge">Owner</span>}
                                {isMe && <span className="member-self-badge">You</span>}
                              </div>
                              <span className="member-email-sub">{m.email}</span>
                            </div>

                            <div className="member-row-action">
                              {isEditing ? (
                                <div className="member-inline-edit-box">
                                  <input
                                    type="text"
                                    value={memberNickInput}
                                    onChange={e => setMemberNickInput(e.target.value)}
                                    placeholder="Enter new nickname"
                                    autoFocus
                                    onKeyDown={e => {
                                      if (e.key === 'Enter') handleSaveMemberNickname(m.email)
                                      if (e.key === 'Escape') setEditingEmail(null)
                                    }}
                                  />
                                  <button
                                    type="button"
                                    className="btn-icon-save"
                                    onClick={() => handleSaveMemberNickname(m.email)}
                                    disabled={savingNick}
                                    title="Save Nickname"
                                  >
                                    <Check size={16} />
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-icon-cancel"
                                    onClick={() => setEditingEmail(null)}
                                    title="Cancel"
                                  >
                                    <X size={16} />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  className="btn-ghost-edit"
                                  onClick={() => {
                                    setEditingEmail(m.email)
                                    setMemberNickInput(m.nickName || '')
                                    setNickFeedback({ email: null, error: '', success: '' })
                                  }}
                                  title={`Adjust nickname for ${m.email}`}
                                >
                                  <Pencil size={14} /> Adjust Nickname
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                  </div>
                )}
              </div>
            )}

            {/* ══════════════ SECTOR: DM NICKNAMES & CONTACTS ══════════════ */}
            {activeTab === 'dm-nickname' && context === 'dm' && (
              <div className="sector-dm-nickname">
                {dmFeedback.error && <div className="settings-alert alert-error">{dmFeedback.error}</div>}
                {dmFeedback.success && <div className="settings-alert alert-success">{dmFeedback.success}</div>}

                <div className="dm-participants-list">
                  {loadingDm ? (
                    <div className="settings-loading-state">
                      <Loader2 size={24} className="spin-icon" />
                      <span>Loading conversation participants…</span>
                    </div>
                  ) : (
                    dmParticipants.map(participant => {
                      const isMe = participant.email === user?.email
                      const currentNick = dmNames[participant.email] || participant.discordName || participant.fullName || participant.email
                      const isEditing = editingDmEmail === participant.email

                      return (
                        <div key={participant.email} className={`dm-participant-card ${isMe ? 'is-me' : ''}`}>
                          <div className="dm-card-header">
                            <Avatar
                              name={participant.email}
                              size={44}
                              status={presence[participant.email] ?? 'offline'}
                            />
                            <div className="dm-card-titles">
                              <span className="dm-card-main-name">{currentNick}</span>
                              <span className="dm-card-email">{participant.email}</span>
                            </div>
                            {isMe && <span className="member-self-badge">You</span>}
                          </div>

                          <div className="dm-card-body">
                            {isEditing ? (
                              <div className="dm-nick-edit-field">
                                <label>Adjust Contact Nickname</label>
                                <div className="dm-nick-edit-row">
                                  <input
                                    type="text"
                                    value={dmNickInput}
                                    onChange={e => setDmNickInput(e.target.value)}
                                    placeholder="Enter custom contact nickname"
                                    autoFocus
                                    onKeyDown={e => {
                                      if (e.key === 'Enter') handleSaveDmNickname(participant.email)
                                      if (e.key === 'Escape') setEditingDmEmail(null)
                                    }}
                                  />
                                  <button
                                    type="button"
                                    className="btn-confirm"
                                    onClick={() => handleSaveDmNickname(participant.email)}
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-ghost"
                                    onClick={() => setEditingDmEmail(null)}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="dm-card-actions">
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() => {
                                    setEditingDmEmail(participant.email)
                                    setDmNickInput(currentNick)
                                    setDmFeedback({ error: '', success: '' })
                                  }}
                                >
                                  <Pencil size={14} /> Adjust Contact Nickname
                                </button>
                              </div>
                            )}

                            {/* Profile details */}
                            <div className="dm-profile-details">
                              {participant.discordName && (
                                <div className="dm-profile-item">
                                  <span className="label">Discord Tag:</span>
                                  <span className="val">{participant.discordName}#{participant.idTag || '0000'}</span>
                                </div>
                              )}
                              {participant.fullName && (
                                <div className="dm-profile-item">
                                  <span className="label">Full Name:</span>
                                  <span className="val">{participant.fullName}</span>
                                </div>
                              )}
                              {participant.country && (
                                <div className="dm-profile-item">
                                  <span className="label">Country:</span>
                                  <span className="val">{participant.country}</span>
                                </div>
                              )}
                              {participant.userDescription && (
                                <div className="dm-profile-item">
                                  <span className="label">About:</span>
                                  <span className="val">{participant.userDescription}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })
                  )}
                  {dmParticipants.length === 0 && !loadingDm && (
                    <div className="folder-tree-empty">No conversation participants found.</div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
