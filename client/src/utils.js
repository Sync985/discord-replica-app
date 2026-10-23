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
export function formatDateTime(dateStr) {
  const d = new Date(dateStr)
  const today = new Date()
  const isToday = d.toDateString() === today.toDateString()
  if (isToday) return `Today at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) +
    ' at ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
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
