import React, { useEffect, useState } from 'react'
import { getPhotoUrl } from '../data/store.js'
import { resizeImage } from '../logic/util.js'

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' modal-wide' : '')}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}

export function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  )
}

export function Segmented({ options, value, onChange }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={value === o.value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Chip({ children, tone = 'default', onClick, on }) {
  return (
    <button type="button" className={`chip chip-${tone}${on ? ' chip-on' : ''}`} onClick={onClick} disabled={!onClick}>
      {children}
    </button>
  )
}

export function StatusDot({ status }) {
  return <span className={`status-dot status-${status || 'fine'}`} title={status} />
}

export function PhotoImg({ photoId, className, alt = '' }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    let live = true
    if (photoId) getPhotoUrl(photoId).then((u) => live && setUrl(u))
    else setUrl(null)
    return () => { live = false }
  }, [photoId])
  if (!photoId || !url) return <div className={`photo-fallback ${className || ''}`}>🪴</div>
  return <img src={url} className={className} alt={alt} loading="lazy" />
}

// Photo picker: capture or choose, auto-resized to JPEG blobs.
export function PhotoInput({ onPhotos, label = 'Add photo', multiple = true, capture }) {
  return (
    <label className="photo-input">
      <input
        type="file"
        accept="image/*"
        multiple={multiple}
        capture={capture}
        onChange={async (e) => {
          const files = [...e.target.files]
          e.target.value = ''
          if (!files.length) return
          const blobs = []
          for (const f of files) blobs.push(await resizeImage(f))
          onPhotos(blobs)
        }}
      />
      <span>📷 {label}</span>
    </label>
  )
}

export function BlobThumb({ blob, onRemove }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return (
    <div className="blob-thumb">
      {url && <img src={url} alt="" />}
      {onRemove && <button className="blob-x" onClick={onRemove}>✕</button>}
    </div>
  )
}

export function Empty({ icon = '🌿', title, children }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      <div className="empty-body">{children}</div>
    </div>
  )
}

export function Spinner({ label }) {
  return (
    <div className="spinner-row">
      <span className="spinner" />
      {label && <span>{label}</span>}
    </div>
  )
}

export function ConfidenceBar({ value }) {
  const pct = Math.round((value || 0) * 100)
  return (
    <div className="conf-bar" title={`${pct}%`}>
      <div className="conf-fill" style={{ width: pct + '%' }} />
      <span className="conf-num">{pct}%</span>
    </div>
  )
}
