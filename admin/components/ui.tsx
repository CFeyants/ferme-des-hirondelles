'use client'

import { ReactNode, useEffect, useRef } from 'react'
import { RefreshCw } from 'lucide-react'

export function PageHeader({ title, subtitle, loading, onReload, children }: {
  title: string
  subtitle?: string
  loading: boolean
  onReload: () => void
  children?: ReactNode
}) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="text-muted-foreground">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-outline" onClick={onReload} disabled={loading}>
          <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} aria-hidden /> Actualiser
        </button>
        {children}
      </div>
    </div>
  )
}

export const Skeleton = () => (
  <div className="space-y-4" role="status" aria-label="Chargement">
    {[0, 1, 2].map((i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-muted" />)}
  </div>
)

export const Notice = ({ children }: { children: ReactNode }) => (
  <div className="panel space-y-4 px-4 py-12 text-center text-muted-foreground">{children}</div>
)

export const LoadError = ({ onRetry }: { onRetry: () => void }) => (
  <Notice>
    <p role="alert">Les données n’ont pas pu être chargées. Vérifiez votre connexion internet.</p>
    <button type="button" className="btn btn-outline" onClick={onRetry}>Réessayer</button>
  </Notice>
)

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => { event.preventDefault(); onClose() }}
      className="m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-xl border bg-card p-4 text-foreground shadow-md sm:p-6"
    >
      <h2 className="mb-4 text-xl font-semibold">{title}</h2>
      {children}
    </dialog>
  )
}

export function ConfirmModal({ title, text, confirmLabel, busy, onConfirm, onClose }: {
  title: string
  text: string
  confirmLabel: string
  busy: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <p className="mb-6 text-muted-foreground">{text}</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className="btn btn-outline" onClick={onClose}>Retour</button>
        <button type="button" className="btn btn-danger" onClick={onConfirm} disabled={busy}>{confirmLabel}</button>
      </div>
    </Modal>
  )
}
