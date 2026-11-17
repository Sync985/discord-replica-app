/**
 * Auto-resize a textarea element based on its scrollHeight.
 */
export function autoResize(el) {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = el.scrollHeight + 'px'
}

/**
 * Return initials from a name or email string.
 */
export function initials(str = '') {
  if (!str) return '?'
  const parts = str.trim().split(/\s+/)
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase()
  return str[0].toUpperCase()
}

/**
 * Format a date to a friendly time string.
 */
export function formatTime(dateStr) {
  const d = new Date(dateStr)
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/**
 * Format a date to date+time for message groups.
 */
export function formatDateTime(iso) {
  if (!iso) return ''
  const date = new Date(iso)
  const now = new Date()
  const diffSec = (now - date) / 1000

  if (diffSec < 60) return 'Just now'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`

  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const isToday = date.toDateString() === now.toDateString()
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const isYesterday = date.toDateString() === yesterday.toDateString()

  if (isToday) return `Today at ${time}`
  if (isYesterday) return `Yesterday at ${time}`
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${time}`
}

/**
 * Deterministic pastel color from a string (for avatars).
 */
const AVATAR_COLORS = [
  '#5865f2', '#3ba55d', '#eb459e', '#faa81a', '#ed4245',
  '#9b59b6', '#e67e22', '#1abc9c', '#e91e63', '#00bcd4',
]
export function avatarColor(str = '') {
  let hash = 0
  for (let i = 0; i < str.length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash)
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length]
}

export const MAX_ATTACHMENTS = 10
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024
export const MAX_FILE_BYTES = 25 * 1024 * 1024
export const MAX_IMAGE_DIMENSION = 1920

export function formatFileSize(bytes) {
  if (!bytes || bytes < 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
    reader.readAsDataURL(file)
  })
}

export async function prepareAttachment(file) {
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

  const relativePath = file.webkitRelativePath || file.name || ''

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    name: preparedFile.name,
    type: preparedFile.type || 'application/octet-stream',
    size: preparedFile.size,
    data: await readAsDataURL(preparedFile),
    path: relativePath,
    isImage: preparedFile.type.startsWith('image/'),
    optimized,
    previewUrl: preparedFile.type.startsWith('image/')
      ? URL.createObjectURL(preparedFile)
      : '',
  }
}

