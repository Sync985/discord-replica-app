import { useState } from 'react'

export default function Modal({ title, desc, onClose, children }) {
  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        {title && <h2>{title}</h2>}
        {desc  && <p className="modal-desc">{desc}</p>}
        {children}
      </div>
    </div>
  )
}
