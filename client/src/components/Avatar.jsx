import { initials, avatarColor } from '../utils.js'

export default function Avatar({ name = '', size = 36, style }) {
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
    fontWeight: 700,
    fontSize: Math.round(size * 0.38),
    color: '#fff',
    userSelect: 'none',
    ...style,
  }
  return <div style={s}>{initials(name)}</div>
}
