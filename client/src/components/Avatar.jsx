import { initials } from '../utils.js'

const AVATAR_COLORS = [
  '#5865f2', '#eb459e', '#ed4245', '#3498db',
  '#1abc9c', '#57f287', '#ff9800', '#9c27b0',
]
function hashColor(name) {
  let h = 0
  for (let i = 0; i < (name || '').length; i++) h = name.charCodeAt(i) + ((h << 5) - h)
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length]
}

export default function Avatar({ name = '', size = 36, style, status }) {
  const bg = hashColor(name)
  const s = {
    width: size,
    height: size,
    minWidth: size,
    borderRadius: '50%',
    background: bg,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    fontWeight: 700,
    fontSize: Math.round(size * 0.38),
    color: '#fff',
    userSelect: 'none',
    ...style,
  }
  return (
    <div style={s}>
      {initials(name)}
      {status && (
        <span
          title={status}
          aria-label={status}
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: Math.max(9, Math.round(size * 0.28)),
            height: Math.max(9, Math.round(size * 0.28)),
            borderRadius: '50%',
            background: status === 'online' ? '#3ba55c' : '#747f8d',
            border: '2px solid var(--bg-secondary)',
          }}
        />
      )}
    </div>
  )
}
