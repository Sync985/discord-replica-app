import { initials, avatarColor } from '../utils.js'

export default function Avatar({ name = '', size = 36, style, status }) {
  const bg = avatarColor(name)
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
